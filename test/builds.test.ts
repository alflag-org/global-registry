import { env } from 'cloudflare:workers';
import { it, expect } from 'vitest';
import type { Build, Change } from '../src/api/builds';
import { api, create, get, network } from './helpers';
async function request(site: number, family: string) {
  const pool = await network(`10.14.${site}.0/24`);
  const scope = 'site' + site,
    node = 'pve';
  await create('devices', {
    location_id: pool.location_id,
    name: node,
    role: 'hypervisor',
    source: 'proxmox',
    source_scope: scope,
    source_id: 'node:' + node,
  });
  return {
    request_id: crypto.randomUUID(),
    family,
    scope,
    node,
    kind: 'qemu',
    vmid: 110,
    mac: `02:11:22:33:44:${site.toString(16).padStart(2, '0')}`,
    prefix_id: pool.id,
    minimum_serial: 0,
    pool_start: `10.14.${site}.10`,
    pool_end: `10.14.${site}.20`,
    spec: {
      image: 'fedora-45',
      zone: 'infra',
      cores: 2,
      memory_mib: 2048,
      disk_gib: 30,
      digest: '0'.repeat(64),
    },
  };
}

async function reserve(req: unknown) {
  const res = await api('builds', 'POST', req);
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(201);
  return body as Build;
}
async function change(build: Build, state: Build['state'], fields: Partial<Change> = {}) {
  const res = await api('builds/' + build.id, 'PATCH', {
    version: build.version,
    state,
    ...fields,
  });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(200);
  return body as Build;
}

it('reserves once, binds the exact VM and NIC, and releases active items without reusing names', async () => {
  const req = await request(1, 'app');
  const first = await reserve(req);
  expect(first).toMatchObject({
    version: 1,
    name: 'app01',
    address: req.pool_start,
    state: 'RESERVED',
  });
  expect(await reserve(req)).toEqual(first);
  const mismatch = await api('builds', 'POST', { ...req, vmid: 119 });
  expect(mismatch.status).toBe(409);
  expect(await mismatch.json()).toMatchObject({ code: 'conflict' });
  expect(await get('ip-addresses/' + first.ip_id)).toMatchObject({
    dns_name: 'app01',
    status: 'reserved',
    interface_id: null,
  });
  const identity = 'site1/pve/110/' + crypto.randomUUID();
  const created = await change(first, 'CREATING');
  const disks = [{ slot: 'scsi0', volume: 'thin:vm-110-disk-0', retain: false }];
  const blob = 'AAAAC3NzaC1lZDI1NTE5AAAAI' + 'A'.repeat(43);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(atob(blob), (c) => c.charCodeAt(0)),
  );
  const ssh_fingerprint =
    'SHA256:' + btoa(String.fromCharCode(...new Uint8Array(digest))).slice(0, 43);
  const ssh_public_key = 'ssh-ed25519 ' + blob;
  expect(
    (
      await api('builds/' + created.id, 'PATCH', {
        state: 'CREATING',
        version: created.version,
        ssh_public_key,
        ssh_fingerprint: 'SHA256:' + 'B'.repeat(43),
      })
    ).status,
  ).toBe(400);
  const config = await change(created, 'CONFIGURING', {
    identity,
    disks,
    ssh_fingerprint,
    ssh_public_key,
  });
  expect(
    (
      await api('builds/' + first.id, 'PATCH', {
        version: config.version,
        state: 'VERIFYING',
        disks: [],
      })
    ).status,
  ).toBe(409);
  expect(await get('virtual-machines/' + config.vm_id)).toMatchObject({
    name: first.name,
    source_id: 'qemu:110',
    disk_mb: 30720,
    host_device_id: first.host_device_id,
  });
  expect(await get('interfaces/' + config.interface_id)).toMatchObject({
    name: 'net0',
    mac_address: req.mac,
    virtual_machine_id: config.vm_id,
  });
  expect(await get('ip-addresses/' + first.ip_id)).toMatchObject({
    interface_id: config.interface_id,
    status: 'assigned',
    description: 'daedalus build ' + first.id,
  });
  const ready = await change(await change(config, 'VERIFYING'), 'READY');
  const retired = await change(await change(ready, 'DELETING'), 'DELETED');
  expect(await reserve(req)).toEqual(retired);
  expect(await get('builds?request_id=' + req.request_id)).toMatchObject({
    items: [retired],
    total: 1,
  });
  expect(await get('builds?family=app')).toMatchObject({ items: [], total: 0 });
  expect(await get('builds?family=app&include_deleted=1')).toMatchObject({
    items: [retired],
    total: 1,
  });
  for (const path of [
    'ip-addresses/' + first.ip_id,
    'interfaces/' + config.interface_id,
    'virtual-machines/' + config.vm_id,
  ])
    expect((await api(path)).status).toBe(404);
  expect(await get('audit-log?entity_type=builds&entity_id=' + first.id)).toMatchObject({
    total: 7,
  });
  expect(await get('audit-log?entity_type=ip_addresses&entity_id=' + first.ip_id)).toMatchObject({
    total: 3,
  });
  expect(await reserve({ ...req, request_id: crypto.randomUUID() })).toMatchObject({
    name: 'app02',
    address: first.address,
  });
});

it('does not issue a second number for simultaneous requests and fences stale writers', async () => {
  const req = await request(2, 'batch');
  const lease_id = crypto.randomUUID();
  const responses = await Promise.all(
    [req, { ...req, request_id: crypto.randomUUID(), vmid: 111, mac: '02:11:22:33:44:56' }].map(
      (data) => api('builds', 'POST', { ...data, lease_id }),
    ),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  const held = (await responses.find((r) => r.ok)!.json()) as Build;
  expect(held.name).toBe('batch01');
  expect(await get('ip-addresses?prefix_id=' + req.prefix_id)).toMatchObject({ total: 1 });
  const path = 'builds/' + held.id;
  expect(
    (await api(path, 'PATCH', { version: 1, state: 'CREATING', lease_id: crypto.randomUUID() }))
      .status,
  ).toBe(409);
  const concurrent = await Promise.all(
    ['CREATING', 'FAILED'].map((state) => api(path, 'PATCH', { version: 1, state, lease_id })),
  );
  expect(concurrent.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await get(path)).toMatchObject({ version: 2 });
  expect(await get('audit-log?entity_type=builds&entity_id=' + held.id)).toMatchObject({
    total: 2,
  });
  await expect(
    env.DB.prepare('UPDATE builds SET version=2 WHERE id=?').bind(held.id).run(),
  ).rejects.toThrow(/stale build/);
});

it('respects legacy names, pool exclusions, cross-kind slots and protected records', async () => {
  const req = await request(3, 'work');
  await create('virtual-machines', { name: 'Work99' });
  const pool = await get('prefixes/' + req.prefix_id);
  await create('prefixes', { location_id: pool.location_id, cidr: '10.14.3.8/30' });
  const b = await reserve({ ...req, kind: 'lxc', minimum_serial: 10 });
  expect(b).toMatchObject({ name: 'work100', address: '10.14.3.12' });
  const sameSlot = {
    ...req,
    request_id: crypto.randomUUID(),
    family: 'dns',
    mac: '02:11:22:33:44:57',
  };
  const rejected = await api('builds', 'POST', sameSlot);
  expect(rejected.status).toBe(409);
  expect(await rejected.json()).toMatchObject({ code: 'reservation_conflict' });
  expect((await api('builds', 'POST', { ...sameSlot, mac: req.mac, vmid: 112 })).status).toBe(409);
  const config = await change(await change(b, 'CREATING'), 'CONFIGURING', {
    identity: 'site3/pve/110/lxc:' + b.mac,
  });
  for (const [url, method, data] of [
    [
      'virtual-machines',
      'POST',
      { name: 'x', source: 'proxmox', source_scope: 'site3', source_id: 'qemu:110' },
    ],
    ['virtual-machines', 'POST', { name: 'WORK100' }],
    ['virtual-machines/' + config.vm_id, 'DELETE', undefined],
    ['devices/' + config.host_device_id, 'DELETE', undefined],
    ['interfaces', 'POST', { name: 'eth0', mac_address: b.mac, device_id: b.host_device_id }],
    ['interfaces', 'POST', { name: 'net1', virtual_machine_id: config.vm_id }],
    ['interfaces/' + config.interface_id, 'PATCH', { name: 'eth0' }],
    ['ip-addresses/' + b.ip_id, 'DELETE', undefined],
    ['ip-addresses/' + b.ip_id, 'PATCH', { status: 'reserved' }],
    ['prefixes/' + req.prefix_id + '/allocate', 'POST', { interface_id: config.interface_id }],
  ] as const) {
    expect((await api(url, method, data)).status, url).toBe(409);
  }
  const verifying = await change(config, 'VERIFYING');
  expect(
    (await api('builds/' + verifying.id, 'PATCH', { version: verifying.version, state: 'READY' }))
      .status,
  ).toBe(409);
  expect(await get('ip-addresses?prefix_id=' + req.prefix_id)).toMatchObject({ total: 1 });
  expect(
    await get('audit-log?entity_type=interfaces&entity_id=' + config.interface_id),
  ).toMatchObject({ total: 1 });
});

it('requires known scope and reviewed pool, rejects extra fields and rolls back on audit failure', async () => {
  const req = await request(4, 'rollback');
  expect(
    (await api('builds', 'POST', { ...req, spec: { ...req.spec, token: 'redacted' } })).status,
  ).toBe(400);
  expect((await api('builds', 'POST', { ...req, pool_start: '10.14.4.21' })).status).toBe(400);
  expect((await api('builds', 'POST', { ...req, scope: 'elsewhere' })).status).toBe(409);
  const count = (await get('audit-log?entity_type=ip_addresses')).total;
  await env.DB.prepare(
    "CREATE TRIGGER fail_build_audit BEFORE INSERT ON audit_log WHEN NEW.entity_type='builds' BEGIN SELECT RAISE(ABORT, 'relationship: audit unavailable'); END",
  ).run();
  expect((await api('builds', 'POST', req)).status).toBe(409);
  expect(await get('builds?family=' + req.family)).toMatchObject({ total: 0 });
  expect(await get('ip-addresses?prefix_id=' + req.prefix_id)).toMatchObject({ total: 0 });
  expect(await get('audit-log?entity_type=ip_addresses')).toMatchObject({ total: count });
  await env.DB.prepare('DROP TRIGGER fail_build_audit').run();
});

it('keeps the explicit serial floor and fences volume ownership during resumable configuration', async () => {
  const req = await request(5, 'node');
  const first = await reserve({ ...req, minimum_serial: 45 });
  expect(first.name).toBe('node46');
  const disks = [{ slot: 'scsi0', volume: 'local:vm-110-0', retain: false }];
  const active = await change(first, 'CREATING', { disks });
  const other = await change(
    await reserve({
      ...req,
      family: 'cache',
      request_id: crypto.randomUUID(),
      vmid: 111,
      mac: '02:11:22:33:44:19',
    }),
    'CREATING',
  );
  expect(
    (await api('builds/' + other.id, 'PATCH', { version: other.version, state: 'CREATING', disks }))
      .status,
  ).toBe(409);
  expect(await get('builds/' + other.id)).toMatchObject({ version: other.version, disks: [] });
  expect(
    (
      await api('builds/' + active.id, 'PATCH', {
        version: active.version,
        state: 'CREATING',
        disks: [...disks, { slot: 'scsi1', volume: 'bulk:other', retain: true }],
      })
    ).status,
  ).toBe(409);
});

async function cancel(row: Build) {
  return change(await change(row, 'DELETING'), 'DELETED');
}

it('stores fixed names without allocating serials and keeps retired names reserved', async () => {
  const req = { ...(await request(6, 'router')), name_template: 'gateway' };
  const fixed = await reserve(req);
  expect(fixed).toMatchObject({ family: 'router', name: 'gateway', serial: null });
  expect(await get('builds?name=gateway')).toMatchObject({ items: [fixed] });
  expect(await get('builds?name=gate')).toMatchObject({ total: 0 });
  const created = await change(fixed, 'CREATING');
  const binding = await change(created, 'CONFIGURING', {
    identity: created.scope + '/pve/110/' + crypto.randomUUID(),
  });
  expect(await get('virtual-machines/' + binding.vm_id)).toMatchObject({ name: 'gateway' });
  const retired = await cancel(binding);
  expect(await get('builds?name=gateway')).toMatchObject({ total: 0 });
  expect(await get('builds?name=gateway&include_deleted=1')).toMatchObject({ items: [retired] });
  expect(await reserve(req)).toEqual(retired);
  const next = { ...req, request_id: crypto.randomUUID() };
  expect((await api('builds', 'POST', next)).status).toBe(409);
  expect(await reserve({ ...next, name_template: '{family}{serial:03d}' })).toMatchObject({
    name: 'router001',
    serial: 1,
  });
});

it('respects the location and provider domains and never renames earlier guests', async () => {
  const req = await request(7, 'api');
  const another = await request(8, 'api');
  const prefix = await get('prefixes/' + req.prefix_id);
  const location = String((await get('locations/' + prefix.location_id)).slug);
  const policy = { serial_scope: 'location', name_template: '{location}-{family}{serial}' };
  const a = await reserve({ ...req, ...policy, location });
  expect(a).toMatchObject({ location, name: location + '-api1', serial: 1 });
  await cancel(a);
  const b = await reserve({ ...another, ...policy });
  expect(b.serial).toBe(1);
  expect(b.name).not.toBe(a.name);
  await cancel(b);
  await create('devices', {
    location_id: prefix.location_id,
    name: 'other-pve',
    role: 'hypervisor',
    source: 'proxmox',
    source_scope: 'other',
    source_id: 'node:other-pve',
  });
  const second = { ...req, scope: 'other', node: 'other-pve' };
  const template = '{provider}-{platform}-{zone}-{serial:04d}-{serial}';
  const c = await reserve({
    ...second,
    request_id: crypto.randomUUID(),
    name_template: template,
    serial_scope: 'provider',
  });
  expect(c).toMatchObject({ serial: 1, name: 'other-vm-infra-0001-1' });
  await cancel(c);
  const d = await reserve({ ...second, ...policy, request_id: crypto.randomUUID() });
  expect(d).toMatchObject({ serial: 2, name: location + '-api2' });
  await cancel(d);
  const e = await reserve({
    ...another,
    request_id: crypto.randomUUID(),
    kind: 'lxc',
    name_template: 'new-{platform}{serial:02d}',
  });
  expect(e).toMatchObject({ serial: 3, name: 'new-lxc03' });
  expect(await get('builds/' + a.id)).toMatchObject({
    name: a.name,
    name_template: policy.name_template,
  });
});

it('checks the template before writing and preserves a generated name across retries', async () => {
  const req = await request(9, 'web');
  for (const template of [
    'a{unknown}',
    'a{serial:001d}',
    '{random:0}',
    '{random:64}',
    '{serial}',
    'bad-',
    'a{serial:063d}',
    '{family!s}',
    '{provider.upper}',
    'x%',
    'broken{',
  ]) {
    const result = await api('builds', 'POST', { ...req, name_template: template });
    expect(result.status, template).toBe(400);
  }
  expect((await api('builds', 'POST', { ...req, location: 'unrelated' })).status).toBe(400);
  expect(await get('ip-addresses?prefix_id=' + req.prefix_id)).toMatchObject({ total: 0 });
  const excluded_names = [...'abcdefghijklmnopqrstuvwxyz'];
  const exhausted = await api('builds', 'POST', {
    ...req,
    name_template: '{random:1}',
    excluded_names,
  });
  expect(exhausted.status).toBe(409);
  expect(await get('builds?request_id=' + req.request_id)).toMatchObject({ total: 0 });
  const dynamic = { ...req, name_template: '{random:6}-{timestamp}-{random:2}' };
  const row = await reserve(dynamic);
  expect(row.serial).toBeNull();
  expect(row.name).toMatch(/^[a-z][a-z0-9]{5}-\d{14}-[a-z0-9]{2}$/);
  expect(row.name.split('-')[1]).toBe(row.created_at.replace(/\D/g, '').slice(0, 14));
  expect(await reserve({ ...dynamic, excluded_names: [row.name] })).toEqual(row);
  expect((await api('builds', 'POST', { ...dynamic, name_template: 'new' })).status).toBe(409);
});

it('skips names in other families, legacy inventory and current provider exclusions', async () => {
  const req = await request(10, 'worker');
  await create('virtual-machines', { name: 'ALIAS-001' });
  await create('ip-addresses', {
    prefix_id: req.prefix_id,
    address: '10.14.10.22',
    status: 'reserved',
    dns_name: 'alias-002',
  });
  const spec = { ...req, name_template: 'alias-{serial:03d}', excluded_names: ['alias-003'] };
  const first = await reserve(spec);
  expect(first).toMatchObject({ name: 'alias-004', serial: 4 });
  await cancel(first);
  const other = await reserve({ ...spec, request_id: crypto.randomUUID(), family: 'new' });
  expect(other).toMatchObject({ name: 'alias-005', serial: 5 });
});

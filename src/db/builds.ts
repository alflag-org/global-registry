import { build, type Build, type Change, type Reservation } from '../api/builds';
import { conflict, databaseError, invalid, GlobalRegistryError } from '../api/errors';
import type { Query } from '../api/schemas';
import { address } from '../ipam/address';
import { nextAddress } from '../ipam/allocate';
import { ipColumns, interfaceColumns, vmColumns } from './columns';
import { hostFormat } from './hostnames';
import { list } from './lists';
import { auditStatement, assertChanged, batch, required, snapshot } from './mutations';
import type { Row } from './types';

const columns = Object.keys(build.shape);
const read = (row: Row) =>
  build.parse({ ...row, spec: JSON.parse(String(row.spec)), disks: JSON.parse(String(row.disks)) });
export async function getBuild(db: D1Database, id: string) {
  return read(await required(db, 'SELECT * FROM builds WHERE id=?', id));
}
export async function listBuilds(db: D1Database, query: Query) {
  const rows = await list(
    db,
    query.request_id || query.include_deleted ? 'builds' : 'active_builds',
    '*',
    query,
    [],
    {
      family: 'family',
      name: 'name',
      request_id: 'request_id',
    },
  );
  return { items: rows.items.map(read), total: rows.total };
}
function lease(leaseId?: string) {
  return {
    lease_id: leaseId ?? null,
    lease_until: leaseId ? new Date(Date.now() + 30 * 60 * 1000).toISOString() : null,
  };
}

async function replay(db: D1Database, input: Reservation) {
  const row = await db
    .prepare('SELECT * FROM builds WHERE request_id=?')
    .bind(input.request_id)
    .first<Row>();
  if (!row) return;
  const saved = read(row);
  const expected = {
    ...input,
    pool_start: input.pool_start ?? null,
    pool_end: input.pool_end ?? null,
  };
  for (const key of Object.keys(expected) as (keyof Reservation)[]) {
    // Lease and excluded names describe the attempt. The original name stays pinned.
    if (key === 'lease_id' || key === 'excluded_names') continue;
    if (JSON.stringify(expected[key]) !== JSON.stringify(saved[key]))
      throw conflict('The request ID already belongs to a different allocation.');
  }
  return saved;
}

// Generate and claim the first free candidate in the same write. Only the
// number of validated serial fields affects the SQL, all text is bound.
function reserveSql(serials: number) {
  return `
WITH RECURSIVE request(family,floor,domain,provider,site,numbered,format) AS (VALUES(?,?,?,?,?,?,?)),
inventory(name,site,provider) AS (
 SELECT lower(v.name),l.slug,v.source_scope FROM virtual_machines v
 LEFT JOIN devices d ON d.id=v.host_device_id LEFT JOIN locations l ON l.id=d.location_id
 UNION ALL
 SELECT lower(d.name),l.slug,d.source_scope FROM devices d JOIN locations l ON l.id=d.location_id
 UNION ALL
 SELECT lower(i.dns_name),l.slug,coalesce(v.source_scope,d.source_scope)
 FROM ip_addresses i JOIN prefixes p ON p.id=i.prefix_id JOIN locations l ON l.id=p.location_id
 LEFT JOIN interfaces n ON n.id=i.interface_id LEFT JOIN virtual_machines v ON v.id=n.virtual_machine_id
 LEFT JOIN devices d ON d.id=n.device_id WHERE i.dns_name IS NOT NULL
),
history(n,site,provider) AS (
 SELECT serial,location,scope FROM builds JOIN request USING(family)
 UNION ALL
 SELECT CAST(substr(i.name,length(family)+1) AS INTEGER),i.site,i.provider FROM inventory i,request
 WHERE i.name GLOB family||'[0-9]*' AND substr(i.name,length(family)+1) NOT GLOB '*[^0-9]*'
 AND NOT EXISTS (SELECT 1 FROM builds WHERE name=i.name)
),
numbers(n) AS (
 SELECT floor FROM request
 UNION ALL SELECT h.n FROM history h,request r
 WHERE r.domain='global' OR (r.domain='location' AND h.site=r.site)
 OR (r.domain='provider' AND h.provider=r.provider)
),
taken(name) AS (
 SELECT name FROM inventory UNION ALL SELECT name FROM builds UNION ALL SELECT value FROM json_each(?)
),
candidates(n) AS (
 SELECT CASE WHEN (SELECT numbered FROM request) THEN MAX(n)+1 END FROM numbers
 UNION ALL SELECT n+1 FROM candidates WHERE n<999999999 LIMIT 10001
),
rendered(n,hostname) AS (
 SELECT n,printf(format${',n'.repeat(serials)}) FROM candidates,request
),
available(n,hostname) AS (
 SELECT n,hostname FROM rendered WHERE (n IS NULL OR n<=999999999)
 AND length(hostname)<=63 AND hostname NOT IN (SELECT name FROM taken)
 LIMIT 1
)
INSERT INTO builds (id,request_id,family,minimum_serial,serial,name,location,serial_scope,name_template,scope,node,host_device_id,kind,
 vmid,mac,prefix_id,pool_start,pool_end,spec,ip_id,address,lease_id,lease_until,created_at,updated_at)
SELECT ?,?,request.family,floor,n,hostname,site,domain,?,provider,?,d.id,?,?,?,?,?,?,?,?,?,?,?,?,?
FROM request,available,devices d JOIN prefixes p ON d.location_id=p.location_id
WHERE d.source='proxmox' AND d.source_scope=provider AND d.source_id='node:'||? AND d.name=?
 AND p.id=? AND p.cidr=?
 AND NOT EXISTS (SELECT 1 FROM prefixes child WHERE child.family=p.family
   AND child.prefix_length>p.prefix_length AND child.range_start>=p.range_start
   AND child.range_end<=p.range_end AND ? BETWEEN child.range_start AND child.range_end)
RETURNING *`;
}

export async function reserve(db: D1Database, actor: string, input: Reservation) {
  const saved = await replay(db, input);
  if (saved) return saved;
  const site = await required(
    db,
    'SELECT l.slug FROM prefixes p JOIN locations l ON l.id=p.location_id WHERE p.id=?',
    input.prefix_id,
  );
  const location = String(site.slug);
  if (input.location !== undefined && input.location !== location)
    throw invalid('The requested location must match the Prefix.');
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = crypto.randomUUID(),
      ipId = crypto.randomUUID();
    try {
      const { p, candidate } = await nextAddress(
        db,
        input.prefix_id,
        input.pool_start,
        input.pool_end,
      );
      if (p.family !== 4) throw invalid('Builds require an IPv4 Prefix.');
      const key = address(candidate).key;
      const now = new Date().toISOString();
      const { format, serials, random } = hostFormat(input, location, now);
      const { lease_id, lease_until } = lease(input.lease_id);
      const [result] = await db.batch<Row>([
        db
          .prepare(reserveSql(serials))
          .bind(
            input.family,
            input.minimum_serial,
            input.serial_scope,
            input.scope,
            location,
            serials,
            format,
            JSON.stringify(input.excluded_names ?? []),
            id,
            input.request_id,
            input.name_template,
            input.node,
            input.kind,
            input.vmid,
            input.mac,
            input.prefix_id,
            input.pool_start ?? null,
            input.pool_end ?? null,
            JSON.stringify(input.spec),
            ipId,
            candidate,
            lease_id,
            lease_until,
            now,
            now,
            input.node,
            input.node,
            input.prefix_id,
            p.cidr,
            key,
          ),
        db
          .prepare(
            `INSERT INTO ip_addresses(id,prefix_id,address,status,dns_name,description,created_at,updated_at,family,address_key)
       SELECT ip_id,prefix_id,address,'reserved',name,'daedalus build '||id,created_at,updated_at,4,? FROM builds WHERE id=?`,
          )
          .bind(key, id),
        auditStatement(
          db,
          actor,
          'allocate',
          'ip_addresses',
          ipColumns,
          'id=?',
          [ipId],
          snapshot(ipColumns),
        ),
        auditStatement(db, actor, 'create', 'builds', columns, 'id=?', [id], snapshot(columns)),
      ]);
      if (!result!.meta.changes && random) continue;
      assertChanged(result!.meta.changes);
      return read(result!.results[0]!);
    } catch (error) {
      // A concurrent attempt can win even before this attempt discovers a free IP.
      const receipt = await replay(db, input);
      if (receipt) return receipt;
      if (/UNIQUE constraint failed: ip_addresses\.(address|family)/.test(String(error))) continue;
      try {
        databaseError(error);
      } catch (rejected) {
        if (rejected instanceof GlobalRegistryError && rejected.status === 409)
          throw new GlobalRegistryError(409, 'reservation_conflict', rejected.message);
        throw rejected;
      }
    }
  }
  throw new GlobalRegistryError(
    409,
    'reservation_conflict',
    'Concurrent reservations exhausted the retry limit.',
  );
}

type State = Build['state'];
const transitions: Record<State, State[]> = {
  RESERVED: ['CREATING', 'FAILED', 'DELETING'],
  CREATING: ['CONFIGURING', 'FAILED', 'DELETING'],
  CONFIGURING: ['VERIFYING', 'FAILED', 'DELETING'],
  VERIFYING: ['CONFIGURING', 'READY', 'FAILED', 'DELETING'],
  READY: ['DELETING'],
  FAILED: ['CREATING', 'CONFIGURING', 'DELETING'],
  DELETING: ['DELETED'],
  DELETED: [],
};
async function validateChange(prev: Build, input: Change) {
  if (
    prev.version !== input.version ||
    prev.state === 'DELETED' ||
    (input.state !== prev.state && !transitions[prev.state].includes(input.state))
  )
    throw conflict('Stale version or invalid build transition.');
  if (
    prev.lease_until &&
    Date.parse(prev.lease_until) > Date.now() &&
    input.lease_id !== prev.lease_id
  )
    throw conflict('Another execution owns the build.');
  if (input.identity !== undefined) {
    const slot = `${prev.scope}/${prev.node}/${prev.vmid}/`;
    const suffix = input.identity.slice(slot.length);
    if (
      !input.identity.startsWith(slot) ||
      (prev.kind === 'lxc'
        ? suffix !== 'lxc:' + prev.mac
        : !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(suffix) || /^0[-0]+$/.test(suffix))
    )
      throw invalid('The machine identity must match the reserved slot.');
    if (
      prev.identity
        ? input.identity !== prev.identity
        : !['CREATING', 'CONFIGURING'].includes(input.state)
    )
      throw conflict('Cannot replace the bound machine.');
  }
  if (
    ['CONFIGURING', 'VERIFYING', 'READY'].includes(input.state) &&
    !(prev.identity || input.identity)
  )
    throw conflict('Bind the machine before configuration.');
  if (
    input.ssh_fingerprint &&
    prev.ssh_fingerprint &&
    input.ssh_fingerprint !== prev.ssh_fingerprint
  )
    throw conflict('Cannot replace the SSH fingerprint.');
  if (input.ssh_public_key) {
    if (prev.ssh_public_key && input.ssh_public_key !== prev.ssh_public_key)
      throw conflict('Cannot replace the SSH host key.');
    const wire = Uint8Array.from(atob(input.ssh_public_key.slice(12)), (c) => c.charCodeAt(0));
    const digest = await crypto.subtle.digest('SHA-256', wire);
    const fingerprint =
      'SHA256:' + btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/=+$/, '');
    if (fingerprint !== (input.ssh_fingerprint ?? prev.ssh_fingerprint))
      throw invalid('The supplied public key must match its SSH fingerprint.');
  }
  if (input.state === 'READY') {
    const boot = prev.kind === 'qemu' ? 'scsi0' : 'rootfs';
    if (
      !(input.ssh_fingerprint ?? prev.ssh_fingerprint) ||
      !(input.disks ?? prev.disks).some((d) => d.slot === boot)
    )
      throw conflict('Record the boot disk and SSH host fingerprint before completion.');
  }
  if (input.disks) {
    if (
      new Set(input.disks.map((d) => d.slot)).size !== input.disks.length ||
      new Set(input.disks.map((d) => d.volume)).size !== input.disks.length ||
      input.disks.some((d) => d.slot.startsWith('scsi') !== (prev.kind === 'qemu'))
    )
      throw invalid('Use distinct, platform-specific disk slots and volumes.');
    if (prev.disks.length && prev.disks.length !== input.disks.length)
      throw conflict('Cannot change the allocated disk set.');
    for (const disk of prev.disks) {
      const next = input.disks.find((d) => d.slot === disk.slot);
      if (
        !next ||
        next.volume !== disk.volume ||
        next.retain !== disk.retain ||
        (disk.serial && disk.serial !== next.serial) ||
        (disk.uuid && disk.uuid !== next.uuid)
      )
        throw conflict('Cannot replace an allocated disk.');
    }
  }
}

function bindMachine(db: D1Database, actor: string, b: Build) {
  const marker = 'daedalus build ' + b.id;
  return [
    db
      .prepare(
        `INSERT INTO virtual_machines (id,name,host_device_id,vcpu,memory_mb,disk_mb,description,source,source_scope,source_id,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,'proxmox',?,?,?,?)`,
      )
      .bind(
        b.vm_id,
        b.name,
        b.host_device_id,
        b.spec.cores,
        b.spec.memory_mib,
        b.spec.disk_gib * 1024,
        marker,
        b.scope,
        b.kind + ':' + b.vmid,
        b.updated_at,
        b.updated_at,
      ),
    auditStatement(
      db,
      actor,
      'create',
      'virtual_machines',
      vmColumns,
      'id=?',
      [b.vm_id],
      snapshot(vmColumns),
    ),
    db
      .prepare(
        `INSERT INTO interfaces(id,virtual_machine_id,name,mac_address,description,created_at,updated_at)
     VALUES(?,?,'net0',?,?,?,?)`,
      )
      .bind(b.interface_id, b.vm_id, b.mac, marker, b.updated_at, b.updated_at),
    auditStatement(
      db,
      actor,
      'create',
      'interfaces',
      interfaceColumns,
      'id=?',
      [b.interface_id],
      snapshot(interfaceColumns),
    ),
    auditStatement(
      db,
      actor,
      'update',
      'ip_addresses',
      ipColumns,
      'id=?',
      [b.ip_id],
      snapshot(ipColumns, { status: "'assigned'", interface_id: '?', updated_at: '?' }),
      undefined,
      [b.interface_id, b.updated_at],
    ),
    db
      .prepare("UPDATE ip_addresses SET status='assigned',interface_id=?,updated_at=? WHERE id=?")
      .bind(b.interface_id, b.updated_at, b.ip_id),
  ];
}

function release(db: D1Database, actor: string, b: Build) {
  const statements: D1PreparedStatement[] = [];
  for (const [table, fields, id] of [
    ['ip_addresses', ipColumns, b.ip_id],
    ['interfaces', interfaceColumns, b.interface_id],
    ['virtual_machines', vmColumns, b.vm_id],
  ] as const) {
    if (id)
      statements.push(
        auditStatement(
          db,
          actor,
          table === 'ip_addresses' ? 'release' : 'delete',
          table,
          fields,
          'id=?',
          [id],
          'NULL',
        ),
        db.prepare(`DELETE FROM ${table} WHERE id=?`).bind(id),
      );
  }
  return statements;
}

export async function changeBuild(db: D1Database, actor: string, id: string, input: Change) {
  const prev = await getBuild(db, id);
  await validateChange(prev, input);
  const bind = Boolean(input.identity && !prev.identity);
  const now = new Date().toISOString();
  const next: Build = {
    ...prev,
    state: input.state,
    version: input.version + 1,
    updated_at: now,
    identity: input.identity ?? prev.identity,
    ssh_fingerprint: input.ssh_fingerprint ?? prev.ssh_fingerprint,
    ssh_public_key: input.ssh_public_key ?? prev.ssh_public_key,
    disks: input.disks ?? prev.disks,
    step: input.step ?? prev.step,
    ...lease(['READY', 'FAILED', 'DELETED'].includes(input.state) ? undefined : input.lease_id),
    ...(bind ? { vm_id: crypto.randomUUID(), interface_id: crypto.randomUUID() } : {}),
  };
  const fields = {
    state: next.state,
    version: next.version,
    identity: next.identity,
    ssh_fingerprint: next.ssh_fingerprint,
    ssh_public_key: next.ssh_public_key,
    disks: JSON.stringify(next.disks),
    vm_id: next.vm_id,
    interface_id: next.interface_id,
    step: next.step,
    lease_id: next.lease_id,
    lease_until: next.lease_until,
    updated_at: now,
  };
  const updates = Object.keys(fields);
  await batch(db, [
    auditStatement(
      db,
      actor,
      'update',
      'builds',
      columns,
      'id=?',
      [id],
      snapshot(columns, Object.fromEntries(updates.map((k) => [k, '?']))),
      undefined,
      columns.filter((k) => updates.includes(k)).map((k) => fields[k as keyof typeof fields]),
    ),
    db
      .prepare(`UPDATE builds SET ${updates.map((k) => k + '=?').join(',')} WHERE id=?`)
      .bind(...Object.values(fields), id),
    ...(bind ? bindMachine(db, actor, next) : []),
    ...(next.state === 'DELETED' ? release(db, actor, next) : []),
  ]);
  return next;
}

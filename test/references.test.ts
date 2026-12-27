import { expect, it } from 'vitest';
import { api, create, get, location } from './helpers';

it('returns compact labels for inventory links and choices, including both interface owners', async () => {
  const site = await location();
  const host = await create('devices', { name: 'host', role: 'server', location_id: site.id });
  const vm = await create('virtual-machines', { name: 'guest', host_device_id: host.id });
  const physical = await create('interfaces', { name: 'net0', device_id: host.id });
  const virtual = await create('interfaces', { name: 'net0', virtual_machine_id: vm.id });
  const vlan = await create('vlans', { name: 'Lab', vid: 10, location_id: site.id });
  const named = await create('prefixes', {
    name: 'Office',
    cidr: '192.0.2.0/24',
    vlan_id: vlan.id,
    location_id: site.id,
  });
  const unnamed = await create('prefixes', { cidr: '2001:db8::/64', location_id: site.id });
  for (const [type, id, label, context] of [
    ['locations', site.id, site.name, site.slug],
    ['devices', host.id, 'host', site.slug],
    ['virtual-machines', vm.id, 'guest', 'host'],
    ['interfaces', physical.id, 'host / net0', null],
    ['interfaces', virtual.id, 'guest / net0', null],
    ['vlans', vlan.id, 'Lab (10)', site.slug],
    ['prefixes', named.id, 'Office (192.0.2.0/24)', null],
    ['prefixes', unnamed.id, '2001:db8::/64', null],
  ] as const) {
    expect(await get('references/' + type + '?ids=' + id)).toEqual({
      items: [{ id, label, context }],
      has_more: false,
    });
  }
  await api('devices/' + host.id, 'PATCH', { name: 'renamed' });
  expect(await get('references/interfaces?ids=' + physical.id)).toMatchObject({
    items: [{ id: physical.id, label: 'renamed / net0' }],
  });
});

it('pages choices and resolves a bounded set of distinct, existing IDs', async () => {
  const a = await location();
  const b = await location();
  const page = async (query: string) => {
    const response = await api('references/locations?' + query);
    expect(response.status).toBe(200);
    return response.json() as Promise<{ items: { id: string }[]; has_more: boolean }>;
  };
  expect((await page('limit=1')).has_more).toBe(true);
  const selected = 'ids=' + [a.id, b.id].join(',') + '&limit=1';
  const first = await page(selected);
  const second = await page(selected + '&offset=1');
  expect(first.has_more).toBe(true);
  expect(second.has_more).toBe(false);
  expect([...first.items, ...second.items].map((item) => item.id).sort()).toEqual(
    [a.id, b.id].sort(),
  );
  const ids = [a.id, a.id, ...Array.from({ length: 198 }, () => crypto.randomUUID())];
  expect(await page('ids=' + ids.join(','))).toEqual({
    items: [{ id: a.id, label: a.name, context: a.slug }],
    has_more: false,
  });
  for (const path of [
    'audit-log',
    'locations?ids=bad',
    'locations?ids=' + [...ids, b.id].join(','),
    'locations?limit=201',
  ])
    expect((await api('references/' + path)).status).toBe(400);
});

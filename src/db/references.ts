import type { ReferenceQuery, ReferenceType } from '../api/schemas';

// Only the display fields are needed for choices and links. Context distinguishes
// otherwise identical labels in a selector without showing UUID fragments.
const projections: Record<ReferenceType, string> = {
  locations: 'SELECT r.id, r.name AS label, r.slug AS context FROM locations r',
  devices: `SELECT r.id, r.name AS label, l.slug AS context
    FROM devices r JOIN locations l ON l.id=r.location_id`,
  'virtual-machines': `SELECT r.id, r.name AS label, d.name AS context
    FROM virtual_machines r LEFT JOIN devices d ON d.id=r.host_device_id`,
  interfaces: `SELECT r.id, coalesce(d.name, v.name) || ' / ' || r.name AS label,
      r.mac_address AS context
    FROM interfaces r LEFT JOIN devices d ON d.id=r.device_id
    LEFT JOIN virtual_machines v ON v.id=r.virtual_machine_id`,
  vlans: `SELECT r.id, r.name || ' (' || r.vid || ')' AS label, l.slug AS context
    FROM vlans r JOIN locations l ON l.id=r.location_id`,
  prefixes: `SELECT r.id, coalesce(r.name || ' (' || r.cidr || ')', r.cidr) AS label,
      NULL AS context FROM prefixes r`,
};

export async function listReferences(
  db: D1Database,
  type: ReferenceType,
  { ids, limit, offset }: ReferenceQuery,
) {
  const where = ids ? ' WHERE r.id IN (SELECT value FROM json_each(?))' : '';
  const { results } = await db
    .prepare(`${projections[type]}${where} ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?`)
    .bind(...(ids ? [JSON.stringify(ids)] : []), limit + 1, offset)
    .all<{ id: string; label: string; context: string | null }>();
  return { items: results.slice(0, limit), has_more: results.length > limit };
}

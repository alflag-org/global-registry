import type { z } from '@hono/zod-openapi';
import type { allocationInput } from '../api/schemas';
import { invalid, conflict, databaseError } from '../api/errors';
import { entities, getEntity } from '../db/queries';
import { auditStatement, snapshot, assertChanged } from '../db/mutations';
import type { Row } from '../db/types';
import { reference } from '../db/relationships';
import { address, firstAvailable, prefix } from './address';
const exclusionLimit = 1000;
export async function nextAddress(
  db: D1Database,
  prefixId: string,
  poolStart?: string,
  poolEnd?: string,
) {
  const parent = await getEntity(entities.prefixes, db, prefixId);
  const p = prefix(String(parent.cidr));
  const [used, children] = await db.batch<Record<string, string>>([
    db
      .prepare(
        'SELECT address_key FROM ip_addresses WHERE family=? AND address_key BETWEEN ? AND ? ORDER BY address_key LIMIT ?',
      )
      .bind(p.family, p.range_start, p.range_end, exclusionLimit + 1),
    db
      .prepare(
        'SELECT range_start,range_end FROM prefixes WHERE family=? AND range_start>=? AND range_end<=? AND prefix_length>? ORDER BY range_start,range_end DESC LIMIT ?',
      )
      .bind(p.family, p.range_start, p.range_end, p.length, exclusionLimit + 1),
  ]);
  const ranges = [
    ...used!.results.slice(0, exclusionLimit).map((r) => ({
      start: BigInt(`0x${r.address_key}`),
      end: BigInt(`0x${r.address_key}`),
    })),
    ...children!.results.slice(0, exclusionLimit).map((r) => ({
      start: BigInt(`0x${r.range_start}`),
      end: BigInt(`0x${r.range_end}`),
    })),
  ];
  if (poolStart !== undefined && poolEnd !== undefined) {
    const first = address(poolStart),
      last = address(poolEnd);
    if (
      p.family !== 4 ||
      first.family !== 4 ||
      last.family !== 4 ||
      first.value > last.value ||
      first.value < p.start ||
      last.value > p.end
    )
      throw invalid('The build pool must be an ordered IPv4 range within its Prefix.');
    ranges.push({ start: p.start, end: first.value - 1n }, { start: last.value + 1n, end: p.end });
  }
  const candidate = firstAvailable(p, ranges);
  // Sorted lookahead bounds all unseen exclusions. Only an earlier gap is proven free.
  const frontier = [
    used!.results[exclusionLimit]?.address_key,
    children!.results[exclusionLimit]?.range_start,
  ].filter((value): value is string => value !== undefined);
  if (frontier.length && (!candidate || frontier.some((start) => address(candidate).key >= start)))
    throw conflict(
      'Allocation work limit reached. Use a more-specific Prefix or register an explicit address.',
    );
  if (!candidate) throw conflict('This Prefix has no available addresses.');
  return { p, candidate };
}
export async function allocate(
  db: D1Database,
  actor: string,
  prefixId: string,
  input: z.infer<typeof allocationInput>,
) {
  if (input.interface_id) await reference(db, 'interfaces', input.interface_id);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { p, candidate } = await nextAddress(db, prefixId);
    const a = address(candidate);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    try {
      // Recheck the parent and exclusions inside the write transaction; UNIQUE is the final allocation boundary.
      const results = await db.batch([
        db
          .prepare(
            `INSERT INTO ip_addresses (id,prefix_id,interface_id,address,status,dns_name,description,created_at,updated_at,family,address_key)
     SELECT ?,?,?,?,'assigned',?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM prefixes WHERE id=? AND cidr=?)
     AND NOT EXISTS (SELECT 1 FROM prefixes WHERE family=? AND prefix_length>? AND range_start>=? AND range_end<=? AND ? BETWEEN range_start AND range_end)
     RETURNING ${entities.ip_addresses.columns.join(',')}`,
          )
          .bind(
            id,
            prefixId,
            input.interface_id ?? null,
            candidate,
            input.dns_name ?? null,
            input.description ?? null,
            now,
            now,
            a.family,
            a.key,
            prefixId,
            p.cidr,
            p.family,
            p.length,
            p.range_start,
            p.range_end,
            a.key,
          ),
        auditStatement(
          db,
          actor,
          'allocate',
          'ip_addresses',
          entities.ip_addresses.columns,
          'id=?',
          [id],
          snapshot(entities.ip_addresses.columns),
        ),
      ]);
      assertChanged(results[0]!.meta.changes);
      return results[0]!.results[0] as Row;
    } catch (error) {
      if (/UNIQUE constraint failed: ip_addresses\.(address|family)/.test(String(error))) continue;
      databaseError(error);
    }
  }
  throw conflict('Concurrent allocations exhausted the retry limit. Retry the request.');
}

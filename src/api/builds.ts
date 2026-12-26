import { z } from '@hono/zod-openapi';
import { locationInput, pagination } from './schemas';

const family = z
  .string()
  .max(61)
  .regex(/^[a-z](?:[a-z0-9-]*[a-z])?$/);
const label = z
  .string()
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
const spec = z.strictObject({
  image: label,
  zone: label,
  cores: z.int().positive(),
  memory_mib: z.int().positive(),
  disk_gib: z.int().positive().max(1_000_000_000),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const hostName = z.string().regex(/^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
const naming = {
  name_template: z
    .string()
    .min(1)
    .max(512)
    .regex(/^[a-z0-9{}:-]+$/)
    .default('{family}{serial:02d}'),
  serial_scope: z.enum(['global', 'location', 'provider']).default('global'),
};
const placement = {
  request_id: z.uuid(),
  family,
  scope: label,
  node: label,
  kind: z.enum(['qemu', 'lxc']),
  vmid: z.int().min(100).max(999999999),
  mac: z.string().regex(/^[0-9a-f][26ae](?::[0-9a-f]{2}){5}$/),
  prefix_id: z.uuid(),
  minimum_serial: z.int().min(0).max(999999998),
  spec,
};
export const reserveInput = z
  .strictObject({
    ...placement,
    ...naming,
    location: locationInput.shape.slug.optional(),
    excluded_names: z
      .array(z.string().regex(/^[a-z][a-z0-9-]{0,62}$/))
      .max(10000)
      .optional(),
    pool_start: z.ipv4().optional(),
    pool_end: z.ipv4().optional(),
    lease_id: z.uuid().optional(),
  })
  .refine(
    (b) => (b.pool_start === undefined) === (b.pool_end === undefined),
    'Specify both pool endpoints.',
  );

const state = z.enum([
  'RESERVED',
  'CREATING',
  'CONFIGURING',
  'VERIFYING',
  'READY',
  'FAILED',
  'DELETING',
  'DELETED',
]);
const sshFingerprint = z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/);
const sshKey = z
  .string()
  .length(80)
  .regex(/^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-P][A-Za-z0-9+/]{42}$/);
const disks = z
  .array(
    z.strictObject({
      slot: z.string().regex(/^(scsi[0-9]+|rootfs|mp[0-9]+)$/),
      volume: z
        .string()
        .max(255)
        .regex(/^[A-Za-z0-9._-]+:[A-Za-z0-9._/-]+$/)
        .refine((value) => !value.includes('..'), 'Invalid volume ID.'),
      serial: label.optional(),
      uuid: z.uuid().optional(),
      retain: z.boolean(),
    }),
  )
  .max(64);
const identity = z.string().max(400);
export const updateInput = z.strictObject({
  version: z.int().positive(),
  state,
  identity: identity.optional(),
  disks: disks.optional(),
  ssh_fingerprint: sshFingerprint.optional(),
  ssh_public_key: sshKey.optional(),
  step: label.optional(),
  lease_id: z.uuid().optional(),
});
export const build = z
  .object({
    ...placement,
    id: z.uuid(),
    ...naming,
    location: z.string(),
    name: hostName,
    serial: z.int().positive().nullable(),
    host_device_id: z.uuid(),
    ip_id: z.uuid(),
    address: z.ipv4(),
    pool_start: z.ipv4().nullable(),
    pool_end: z.ipv4().nullable(),
    vm_id: z.uuid().nullable(),
    interface_id: z.uuid().nullable(),
    version: z.int().positive(),
    state,
    identity: identity.nullable(),
    ssh_fingerprint: sshFingerprint.nullable(),
    ssh_public_key: sshKey.nullable(),
    disks,
    step: label.nullable(),
    lease_id: z.uuid().nullable(),
    lease_until: z.iso.datetime().nullable(),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
  })
  .openapi('Build');
export const buildQuery = z
  .strictObject({
    limit: pagination.limit,
    offset: pagination.offset,
    family: family.optional(),
    name: hostName.optional(),
    request_id: z.uuid().optional(),
    include_deleted: z.literal('1').optional(),
  })
  .refine(
    (q) => !q.include_deleted || !!q.family || !!q.name,
    'A family or exact hostname is required to include retired builds.',
  );
export type Build = z.infer<typeof build>;
export type Reservation = z.infer<typeof reserveInput>;
export type Change = z.infer<typeof updateInput>;

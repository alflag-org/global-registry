-- Rebuild the table to remove the old (family, serial) uniqueness constraint.
-- Generic inventory guards reference these names and remain in place throughout.
-- A retired build's original prefix may already have been removed.
CREATE TABLE builds_0003 AS
SELECT b.*, coalesce(l.slug, '') AS location
FROM builds b
LEFT JOIN prefixes p ON p.id=b.prefix_id
LEFT JOIN locations l ON l.id=p.location_id;
DROP VIEW active_builds;
DROP TABLE builds;

CREATE TABLE builds (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  family TEXT NOT NULL,
  minimum_serial INTEGER NOT NULL CHECK(minimum_serial>=0),
  serial INTEGER CHECK(serial>minimum_serial),
  name TEXT NOT NULL UNIQUE CHECK(length(name)<=63),
  scope TEXT NOT NULL,
  node TEXT NOT NULL,
  host_device_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('qemu','lxc')),
  vmid INTEGER NOT NULL,
  mac TEXT NOT NULL,
  prefix_id TEXT NOT NULL,
  pool_start TEXT,
  pool_end TEXT,
  spec TEXT NOT NULL CHECK(json_valid(spec)),
  ip_id TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL,
  vm_id TEXT UNIQUE,
  interface_id TEXT UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'RESERVED' CHECK(state IN
    ('RESERVED','CREATING','CONFIGURING','VERIFYING','READY','FAILED','DELETING','DELETED')),
  identity TEXT,
  ssh_fingerprint TEXT,
  ssh_public_key TEXT,
  disks TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(disks)),
  step TEXT,
  lease_id TEXT,
  lease_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  location TEXT NOT NULL,
  name_template TEXT NOT NULL DEFAULT '{family}{serial:02d}',
  serial_scope TEXT NOT NULL DEFAULT 'global' CHECK(serial_scope IN ('global','location','provider')),
  CHECK((identity IS NULL)=(vm_id IS NULL) AND (identity IS NULL)=(interface_id IS NULL)),
  CHECK((lease_id IS NULL)=(lease_until IS NULL))
) STRICT;
INSERT INTO builds
SELECT previous.*, '{family}{serial:02d}', 'global' FROM builds_0003 previous;
DROP TABLE builds_0003;

CREATE UNIQUE INDEX builds_number ON builds(
  family, serial_scope,
  CASE serial_scope WHEN 'location' THEN location WHEN 'provider' THEN scope ELSE '' END,
  serial
);
CREATE UNIQUE INDEX builds_pending ON builds(family) WHERE state NOT IN ('READY','DELETED');
CREATE UNIQUE INDEX builds_slot ON builds(scope,vmid) WHERE state!='DELETED';
CREATE UNIQUE INDEX builds_mac ON builds(mac) WHERE state!='DELETED';
CREATE VIEW active_builds AS SELECT * FROM builds WHERE state!='DELETED';

-- CAS failures must roll back the entire D1 batch, including any dependent audits.
CREATE TRIGGER builds_version BEFORE UPDATE ON builds
WHEN NEW.version!=OLD.version+1 OR OLD.state='DELETED'
BEGIN SELECT RAISE(ABORT, 'relationship: stale build'); END;

CREATE TRIGGER builds_inventory BEFORE INSERT ON builds
WHEN NOT EXISTS (
  SELECT 1 FROM devices d JOIN prefixes p ON p.location_id=d.location_id
  JOIN locations l ON l.id=p.location_id AND l.slug=NEW.location
  WHERE d.id=NEW.host_device_id AND p.id=NEW.prefix_id AND d.source='proxmox'
    AND d.source_scope=NEW.scope AND d.source_id='node:'||NEW.node AND d.name=NEW.node
) OR EXISTS (
  SELECT 1 FROM virtual_machines WHERE source='proxmox' AND source_scope=NEW.scope
    AND source_id IN ('qemu:'||NEW.vmid, 'lxc:'||NEW.vmid)
) OR EXISTS (SELECT 1 FROM interfaces WHERE lower(mac_address)=NEW.mac)
OR EXISTS (
  SELECT 1 FROM ip_addresses WHERE description GLOB 'daedalus * '||NEW.scope||'/*/'||NEW.vmid
    OR description GLOB 'daedalus * '||NEW.scope||'/*/'||NEW.vmid||'/*'
    OR description GLOB 'daedalus * */lxc:'||NEW.mac
)
BEGIN SELECT RAISE(ABORT, 'relationship: conflicting build placement'); END;

CREATE TRIGGER builds_name BEFORE INSERT ON builds
WHEN EXISTS (SELECT 1 FROM devices WHERE lower(name)=NEW.name)
  OR EXISTS (SELECT 1 FROM virtual_machines WHERE lower(name)=NEW.name)
  OR EXISTS (SELECT 1 FROM ip_addresses WHERE lower(dns_name)=NEW.name)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved name'); END;

-- Two guests in one provider cannot claim the same physical allocation.
CREATE TRIGGER builds_disk_conflict BEFORE UPDATE OF disks ON builds
WHEN OLD.disks!=NEW.disks AND EXISTS (
  SELECT 1 FROM active_builds b, json_each(b.disks) existing, json_each(NEW.disks) proposed
  WHERE b.scope=NEW.scope AND b.id!=NEW.id
    AND json_extract(existing.value,'$.volume')=json_extract(proposed.value,'$.volume')
)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved volume'); END;

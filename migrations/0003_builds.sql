-- Deleted reservations remain as the family serial high-water mark and replay receipt.
-- Inventory IDs are retained after release, so these are intentionally not cascading FKs.
CREATE TABLE builds (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  family TEXT NOT NULL,
  minimum_serial INTEGER NOT NULL CHECK(minimum_serial>=0),
  serial INTEGER NOT NULL CHECK(serial>minimum_serial),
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
  UNIQUE(family,serial),
  CHECK((identity IS NULL)=(vm_id IS NULL) AND (identity IS NULL)=(interface_id IS NULL)),
  CHECK((lease_id IS NULL)=(lease_until IS NULL))
) STRICT;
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

-- Enforce reservation ownership even through the existing generic CRUD, allocate and
-- cascading delete paths. Only the bind batch inserts the preassigned VM and NIC IDs.
CREATE TRIGGER builds_device_insert BEFORE INSERT ON devices
WHEN EXISTS (SELECT 1 FROM builds WHERE name=lower(NEW.name))
BEGIN SELECT RAISE(ABORT, 'relationship: reserved name'); END;
CREATE TRIGGER builds_device_update BEFORE UPDATE ON devices
WHEN EXISTS (SELECT 1 FROM builds WHERE name=lower(NEW.name))
 OR (EXISTS (SELECT 1 FROM active_builds WHERE host_device_id=OLD.id)
 AND (NEW.source IS NOT OLD.source OR NEW.source_scope IS NOT OLD.source_scope
   OR NEW.source_id IS NOT OLD.source_id OR NEW.location_id!=OLD.location_id OR NEW.name!=OLD.name))
BEGIN SELECT RAISE(ABORT, 'relationship: reserved device'); END;
CREATE TRIGGER builds_device_delete BEFORE DELETE ON devices
WHEN EXISTS (SELECT 1 FROM active_builds WHERE host_device_id=OLD.id)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved hypervisor'); END;
CREATE TRIGGER builds_prefix_update BEFORE UPDATE ON prefixes
WHEN (NEW.location_id!=OLD.location_id OR NEW.cidr!=OLD.cidr OR NEW.vlan_id IS NOT OLD.vlan_id)
 AND EXISTS (SELECT 1 FROM active_builds WHERE prefix_id=OLD.id)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved prefix'); END;

CREATE TRIGGER builds_vm_insert BEFORE INSERT ON virtual_machines
WHEN EXISTS (
 SELECT 1 FROM builds WHERE NEW.id IS NOT vm_id AND (name=lower(NEW.name) OR
   (state!='DELETED' AND NEW.source='proxmox' AND scope=NEW.source_scope
   AND NEW.source_id IN ('qemu:'||vmid,'lxc:'||vmid))))
BEGIN SELECT RAISE(ABORT, 'relationship: reserved virtual machine'); END;
CREATE TRIGGER builds_vm_update BEFORE UPDATE ON virtual_machines
WHEN EXISTS (
 SELECT 1 FROM builds WHERE name=lower(NEW.name) OR (state!='DELETED' AND
 (vm_id=OLD.id OR (NEW.source='proxmox' AND scope=NEW.source_scope
   AND NEW.source_id IN ('qemu:'||vmid,'lxc:'||vmid)))))
BEGIN SELECT RAISE(ABORT, 'relationship: reserved virtual machine'); END;
CREATE TRIGGER builds_vm_delete BEFORE DELETE ON virtual_machines
WHEN EXISTS (SELECT 1 FROM active_builds WHERE vm_id=OLD.id)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved virtual machine'); END;

CREATE TRIGGER builds_nic_insert BEFORE INSERT ON interfaces
WHEN EXISTS (SELECT 1 FROM active_builds WHERE NEW.id IS NOT interface_id AND
 (mac=lower(NEW.mac_address) OR vm_id=NEW.virtual_machine_id))
BEGIN SELECT RAISE(ABORT, 'relationship: reserved interface'); END;
CREATE TRIGGER builds_nic_update BEFORE UPDATE ON interfaces
WHEN EXISTS (SELECT 1 FROM active_builds WHERE interface_id=OLD.id OR
 mac=lower(NEW.mac_address) OR vm_id=NEW.virtual_machine_id)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved interface'); END;
CREATE TRIGGER builds_nic_delete BEFORE DELETE ON interfaces
WHEN EXISTS (SELECT 1 FROM active_builds WHERE interface_id=OLD.id)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved interface'); END;

CREATE TRIGGER builds_ip_insert BEFORE INSERT ON ip_addresses
WHEN EXISTS (SELECT 1 FROM builds WHERE ip_id!=NEW.id AND
 (name=lower(NEW.dns_name) OR (state!='DELETED' AND (
 interface_id=NEW.interface_id OR NEW.description GLOB 'daedalus * '||scope||'/*/'||vmid
 OR NEW.description GLOB 'daedalus * '||scope||'/*/'||vmid||'/*'
 OR NEW.description GLOB 'daedalus * */lxc:'||mac))))
BEGIN SELECT RAISE(ABORT, 'relationship: reserved address'); END;
CREATE TRIGGER builds_ip_update BEFORE UPDATE ON ip_addresses
WHEN EXISTS (SELECT 1 FROM builds WHERE
 (name=lower(NEW.dns_name) OR (state!='DELETED' AND (ip_id=OLD.id OR interface_id=NEW.interface_id
 OR NEW.description GLOB 'daedalus * '||scope||'/*/'||vmid
 OR NEW.description GLOB 'daedalus * '||scope||'/*/'||vmid||'/*'
 OR NEW.description GLOB 'daedalus * */lxc:'||mac)))
 AND NOT (ip_id=OLD.id AND OLD.status='reserved' AND NEW.status='assigned'
 AND interface_id IS NOT NULL AND NEW.interface_id IS interface_id
 AND OLD.address=NEW.address AND OLD.prefix_id=NEW.prefix_id
 AND OLD.dns_name IS NEW.dns_name AND OLD.description IS NEW.description))
BEGIN SELECT RAISE(ABORT, 'relationship: reserved address'); END;
CREATE TRIGGER builds_ip_delete BEFORE DELETE ON ip_addresses
WHEN EXISTS (SELECT 1 FROM active_builds WHERE ip_id=OLD.id)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved address'); END;

-- Two guests in one provider cannot claim the same physical allocation.
CREATE TRIGGER builds_disk_conflict BEFORE UPDATE OF disks ON builds
WHEN OLD.disks!=NEW.disks AND EXISTS (
  SELECT 1 FROM active_builds b, json_each(b.disks) existing, json_each(NEW.disks) proposed
  WHERE b.scope=NEW.scope AND b.id!=NEW.id
    AND json_extract(existing.value,'$.volume')=json_extract(proposed.value,'$.volume')
)
BEGIN SELECT RAISE(ABORT, 'relationship: reserved volume'); END;

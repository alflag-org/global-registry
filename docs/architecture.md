# Architecture

Cloudflare Access authenticates requests before they reach the Worker. The Worker serves the web UI and REST API; D1 stores inventory and audit history. The UI uses the same API as external clients.

## UI language

The UI uses the browser language unless `localStorage.registry-lang` contains `en` or `ja`. Invalid preferences and unavailable browser storage fall back to the browser language. Initial shell labels and the language selector remain hidden until the client applies that language, preserving their layout. The localized shell becomes visible before API data loads.

## Inventory labels

Links and form choices show names while URLs, filters and writes use UUIDs. Interface labels include the owner, VLAN labels include the VLAN number, and prefixes show their CIDR with the name when present. Audit entries use the name recorded in the after or before snapshot so that renaming or deleting a record preserves its history.

`GET /api/v1/references/{type}` returns compact labels and optional context for duplicate names. Lists reuse the paged choices loaded for filters. Detail pages reuse embedded records and request missing labels by type with up to 200 comma-separated UUIDs in `ids`. Unset relationships display a dash and missing targets display a localized unknown label.

## Data model

- Locations group Devices, VLANs, and Prefixes.
- A Virtual Machine may have a host Device. Its location comes from that host.
- Each Interface belongs to one Device or Virtual Machine.
- Each IP address belongs to a Prefix and may be attached to an Interface. Registered addresses are assigned or reserved; unregistered addresses are free.
- A Prefix and its associated VLAN must belong to the same Location.

IP addresses are globally unique and must remain inside their Prefix. Addresses and prefixes are normalized before storage. Allocation finds the lowest available address while excluding occupied addresses and more-specific prefixes, without enumerating the subnet.

Device, VM, and Prefix detail responses page each related collection with `related_limit` (default 50, maximum 200) and `related_offset` (default 0, maximum 1,000,000). Existing array fields contain the requested page; `related_page` reports the effective limit, offset, and per-collection `has_more` flags. The same offset applies independently to every related collection. The UI provides previous/next related-record pages; API clients must page to retrieve complete collections. Each SQL query retrieves at most one extra row to determine whether another page exists, without counting all related rows.

Each allocation attempt retrieves at most 1,001 ordered occupied addresses and 1,001 ordered descendant Prefix intervals, then processes at most 1,000 of each. The extra rows bound unseen exclusions: an earlier gap can still be allocated even in a large sparse inventory. If the lowest available address cannot be proved within this budget, allocation returns HTTP 409 without writing an address or audit record. Use a more-specific Prefix or register an explicit address in that case. The existing five-attempt concurrency limit and transactional exclusion/uniqueness checks remain in force. These bounds limit Worker result transfer and in-memory processing, not D1 query execution time.

## Data integrity and audit

D1 constraints and triggers enforce relationships and uniqueness. Inventory changes and their audit records commit in the same database batch; a failure rolls back both. Updates reject concurrent overwrites.

Deleting a Device or Virtual Machine removes its Interfaces but retains IP addresses, clearing their interface references. Deleting a Device also clears its VMs’ host references. These dependent changes are audited. A Location, VLAN, or Prefix with references that prevent deletion must have those references removed first.

Normal writes go through the API. Direct database changes bypass application validation and audit. Audit records cannot be edited through the application; a database administrator can still alter the schema or restore data.

## Guest build reservations

`POST /api/v1/builds` allocates a hostname, an optional family serial, a cluster-wide Proxmox slot shared by QEMU and LXC, a MAC and an IPv4 address in one audited D1 batch. The controller supplies a candidate slot and MAC after inspecting Proxmox. The host Device must already match the Proxmox source scope, node identifier and Prefix location. Family names cannot end in a digit. One unfinished reservation per family is allowed.

The [hostname format](../src/db/hostnames.ts) and serial scope are fixed at reservation. The stored family selects the recipe independently of the generated hostname. Changes to either naming setting apply only to new requests. The default template `{family}{serial:02d}` and global numbering preserve earlier allocations. A template without a serial stores a null serial and consumes no number.

The [reservation query](../src/db/builds.ts) generates and claims the first available name in one write. Its serial exceeds the supplied floor, legacy family-number suffixes and prior serials within the requested scope, including retired builds. Global numbering considers every site. Location and provider numbering use the location slug and Proxmox source scope respectively. Names remain unique across all families, locations and providers. Registry skips occupied numbered names, retries random collisions and rejects a conflicting fixed name. Retiring a guest keeps its name reserved.

The IP starts reserved. Supplying the verified identity on a conditional update creates the VM and its `net0` interface and assigns the IP in the same batch. D1 triggers protect the slot, name, MAC and dependent inventory from generic changes. Binding records ownership. Provisioning clients must filter by build state before admitting a host to normal rollout.

`PATCH /api/v1/builds/{id}` requires the last observed version. A database trigger rejects stale writers and rolls back their dependent changes and audits. An optional execution lease lasts 30 minutes and renews on matching writes. Entering READY, FAILED or DELETED releases the lease. Lease IDs coordinate controllers within the existing Access trust boundary. Expiry never releases resources. The controller verifies the provider, service, monitoring and log delivery. Registry requires the machine identity, SSH fingerprint and boot volume for READY and checks any supplied public key against the fingerprint.

A DELETED transition releases only the reservation's inventory records. The receipt remains for request replay and serial allocation. Registry does not interact with the hypervisor or delete storage.

## Authentication

Every request requires the Worker runtime's `ctx.access`. Global Registry uses the identity returned by `getIdentity()` to record the Access user ID or Service Token Client ID. All admitted identities can read and edit inventory.

For Service Token authentication, `getIdentity()` can return `undefined`. In that case the Worker verifies the [application JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/) from Access against the [configured team](deployment.md#machine-access) and the application audience supplied by `ctx.access.aud`. The signed `common_name` identifies the client. An invalid identity or a failed identity lookup stops the request.

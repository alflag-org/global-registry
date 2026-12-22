# Architecture

Cloudflare Access authenticates requests before they reach the Worker. The Worker serves the web UI and REST API; D1 stores inventory and audit history. The UI uses the same API as external clients.

## UI language

The UI uses the browser language unless `localStorage.registry-lang` contains `en` or `ja`. Invalid preferences and unavailable browser storage fall back to the browser language. Initial shell labels and the language selector remain hidden until the client applies that language, preserving their layout. The localized shell becomes visible before API data loads.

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

## Authentication

Every request requires the Worker runtime's `ctx.access`. Global Registry uses the identity returned by `getIdentity()` to record the Access user ID or Service Token Client ID. All admitted identities can read and edit inventory.

For Service Token authentication, `getIdentity()` can return `undefined`. In that case the Worker verifies the [application JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/) from Access against the [configured team](deployment.md#machine-access) and the application audience supplied by `ctx.access.aud`. The signed `common_name` identifies the client. An invalid identity or a failed identity lookup stops the request.

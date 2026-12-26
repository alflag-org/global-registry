# Operations

Manage deployments, Access policies, and the Registry’s D1 database in your Cloudflare account. Workers Builds runs application updates; D1 provides native export and recovery mechanisms. Schedule and retain backups according to your operational requirements.

## Deployments and updates

Follow [Deployment](deployment.md) for installation and updates. A long-term installation receives upstream changes through GitHub **Sync fork → Update branch**; an independent Deploy Button copy requires manual upstream integration. Both trigger Workers Builds on production-branch pushes and use `pnpm deploy` to apply migrations before publishing the Worker.

In build logs, confirm that pending migrations succeeded, the Worker has its D1 binding, and the deploy command completed. If migration fails, deployment stops. A successful migration remains applied even if the later Worker deployment fails; inspect the failure and retry the deployment after correcting it. Redeploying an older Worker version does not undo database migrations, so verify schema compatibility before rolling back code.

For a fork, keep the production branch at `master`, the project name at `global-registry`, and preview builds disabled for the documented production setup. No build variables or separately prepared API token are required for the normal import flow. If migrations fail due to permissions, use the [D1 permission troubleshooting steps](deployment.md#troubleshoot-d1-permission-errors).

After deployment, use the [verification steps](deployment.md#verify-deployment) to check Access, the UI, API documentation, and an audited mutation. Build success confirms publishing; it does not verify Access policies or application behavior.

## Provision a guest through the API

Before enabling a family, reconcile current and retired names, registered node identities and network reservations. Supply the highest previously issued number for the selected scope as `minimum_serial`. Use zero for a fresh namespace or a template without numbering. Limit allocation to the reviewed inclusive `pool_start` and `pool_end` inside an IPv4 Prefix. Omit both only for a dedicated allocation Prefix. Inventory must account for static addresses, gateways and DHCP use. The API explorer at `/docs` describes the non-secret placement and verification fields.

Choose `name_template` and `serial_scope` at reservation. For example, `{location}-web-{serial:03d}` with scope `location` starts at `lab-web-001` in a new location named `lab`. Other scopes are `global` (default) and `provider`. A fixed name such as `gateway` can be issued only once, even after retirement.

Use lowercase letters, digits and hyphens. The [supported fields](../src/db/hostnames.ts) include `{family}`, `{location}`, `{provider}`, `{zone}`, `{platform}` (`vm` or `lxc`), `{serial}`, `{timestamp}` (UTC `YYYYMMDDHHMMSS`) and `{random:6}` (six lowercase letters or digits). Serial padding sets a minimum width. The result must start with a letter, end with a letter or digit and fit in 63 characters. Supply `location` to verify the Prefix location slug. Pass any names occupied outside inventory in `excluded_names`.

Keep a stable `request_id` for each create request. After an interrupted call, query `GET /api/v1/builds?request_id=UUID` or replay the original body. Both return the same receipt, including a completed deletion. A POST conflict with code `reservation_conflict` indicates allocation was rejected. Other conflicts require inspecting the current record. List active reservations with `GET /api/v1/builds?family=FAMILY`. Use `GET /api/v1/builds?name=HOST` to find an exact hostname. Append `&include_deleted=1` to either query for retired builds.

Resume only after checking the provider task and guest identity, particularly after lease expiry. Preserve the reservation while investigating a failed build. To retire the guest, first mark it DELETING. Confirm external cleanup, dedicated disk removal and preservation of retained data before submitting DELETED. Neither state transition runs provider operations.

## Backups

Treat exports as sensitive inventory, including audit identities. Keep them outside the source repository, restrict access, and use your organization's backup retention policy. Follow Cloudflare's [D1 export/import documentation](https://developers.cloudflare.com/d1/best-practices/import-export-data/) for the selected database. Periodically validate backups in an isolated database before relying on them.

A full schema-and-data export already contains the schema: do not apply the initial migration before importing it. Check table counts, foreign keys, representative relationships, IP allocations, audit snapshots, and migration state. For a new installation, use a fresh database. For recovery, restore a Global Registry backup and verify that its schema and migration ledger match the Worker version you intend to run. Unrelated application schemas are not supported.

## Time Travel

Use D1's [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) controls for the deployed database. Recovery availability and retention depend on Cloudflare's current plan and database limits.

Stop client writes and preserve current data before restoring. Verify inventory relationships, allocations, audit history, and client behavior before resuming writes. Restoring changes both inventory and audit state; it is an operator recovery action rather than an API mutation. Direct database writes bypass application validation and audit and are not a normal inventory workflow.

After restoring, verify Worker/schema compatibility before triggering another production build. The build applies any migrations not recorded in the restored migration ledger. Keep Access protection in place throughout recovery.

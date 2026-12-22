# Security policy

Report suspected vulnerabilities privately through the repository's GitHub security reporting channel. Include the affected revision, reproduction steps, impact, and any relevant request/response evidence without secrets or real inventory data.

## Trust boundaries

Cloudflare Access authenticates requests before Worker invocation. All routes, including the UI, API, documentation, and assets, require the runtime-provided `ctx.access`. HTTP headers alone never authenticate a request.

All identities admitted by Access can read and mutate inventory. Configure Access policies to match that authority; the application has no separate accounts or RBAC. Worker-level Access should protect all traffic.

Audit identity uses `access:<user_uuid>` for people and `service:<client_id>` for machine clients. Only when `ctx.access.getIdentity()` returns `undefined` can a [verified service assertion](docs/architecture.md#authentication) establish the client ID. The configured team domain determines the trusted issuer and signing key endpoint. Never store the Client Secret or the signed assertion in Registry data.

Local development uses Wrangler's `access.dev` simulation and the same authentication code path as production. There is no application-managed local authentication or secret. Keep the simulated development server on loopback and do not expose it through a tunnel or proxy. Wrangler's development identity does not configure production Access.

## Deployment credentials and resources

Both installation methods use Worker-level Access with **All traffic**. The production setup disables preview builds; protecting production traffic does not establish a tested preview environment. Wrangler’s `preview_urls` setting and the Workers Builds preview switch control different features.

Workers Builds API tokens authorize migrations and deployment; they are separate from the Access Service Tokens used by machine clients. Store build credentials in Cloudflare’s build configuration and client credentials in the client’s secret storage. Production resource IDs and Access configuration do not belong in the fork’s source tree. See [Deployment](docs/deployment.md) for setup and permission troubleshooting.

D1 exports contain inventory and audit identities. Restrict access to exports and keep them outside the repository. Follow [Operations](docs/operations.md) when recovering data or assessing Worker/schema compatibility.

## Integrity

D1 enforces foreign keys, unique identities, Interface ownership, VLAN location consistency, and IP membership through constraints and triggers. Application parsing canonicalizes network values. Database access is a privileged operational boundary; normal mutations use the API so validation and audit cannot be omitted.

Data mutations and audit records commit together. The API offers no audit mutation endpoints, and database triggers reject audit edits. Audit logs are not a tamper-proof boundary against a D1 administrator who can alter the schema or restore the database.

The browser UI uses same-origin requests, escapes data with DOM text APIs, and rejects cross-origin mutations. Scripts and styles are served locally under a restrictive content security policy. Do not introduce credential storage, provider integrations, or unaudited write paths into this application.

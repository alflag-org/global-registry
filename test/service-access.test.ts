import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { app } from '../src/api/app';
import { authenticateAccessPrincipal } from '../src/auth/access';

const team = 'registry-test.cloudflareaccess.com';
const issuer = `https://${team}`;
const access = { aud: 'registry-test', getIdentity: async () => undefined };
let key: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  const jwk = await exportJWK(pair.publicKey);
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url) !== `${issuer}/cdn-cgi/access/certs`) throw new Error('Unexpected key URL');
    return Response.json({ keys: [{ ...jwk, kid: 'test' }] });
  });
});
afterAll(() => vi.unstubAllGlobals());

function assertion(overrides: JWTPayload = {}, signer = key) {
  return new SignJWT({
    iss: issuer,
    aud: [access.aud],
    type: 'app',
    sub: '',
    common_name: 'automation.access',
    exp: Math.floor(Date.now() / 1000) + 60,
    ...overrides,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuedAt()
    .sign(signer);
}

it('audits the signed service client ID when Access provides no user identity', async () => {
  const response = await app.fetch(
    new Request('https://registry.example/api/v1/locations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cf-Access-Jwt-Assertion': await assertion(),
        'CF-Access-Client-Id': 'untrusted.access',
      },
      body: JSON.stringify({ name: 'Service audit', slug: 'service-audit' }),
    }),
    { DB: env.DB, ACCESS_TEAM_DOMAIN: team },
    Object.assign(createExecutionContext(), { access }),
  );
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  const actor = await env.DB.prepare('SELECT actor FROM audit_log WHERE entity_id = ?')
    .bind(id)
    .first('actor');
  expect(actor).toBe('service:automation.access');
});

const denied = { status: 403, code: 'access_required' };

it.each([
  { iss: 'https://other.cloudflareaccess.com' },
  { aud: 'another-application' },
  { exp: 1 },
  { type: 'org' },
  { sub: 'user' },
  { common_name: 'certificate.example' },
])('rejects a signed assertion with incompatible claims %j', async (claims) => {
  await expect(
    authenticateAccessPrincipal(access, await assertion(claims), team),
  ).rejects.toMatchObject(denied);
});

it('rejects an assertion signed by another key', async () => {
  const other = await generateKeyPair('RS256');
  const token = await assertion({}, other.privateKey);
  await expect(authenticateAccessPrincipal(access, token, team)).rejects.toMatchObject(denied);
});

it('requires runtime Access, its audience, an assertion and a configured team', async () => {
  const token = await assertion();
  await expect(authenticateAccessPrincipal(undefined, token, team)).rejects.toMatchObject(denied);
  await expect(
    authenticateAccessPrincipal({ ...access, aud: '' }, token, team),
  ).rejects.toMatchObject(denied);
  await expect(authenticateAccessPrincipal(access, undefined, team)).rejects.toMatchObject(denied);
  await expect(authenticateAccessPrincipal(access, token)).rejects.toMatchObject(denied);
});

it('does not use an assertion to override a malformed or unavailable identity', async () => {
  const token = await assertion();
  const malformed = { ...access, getIdentity: async () => ({ user_uuid: '' }) };
  await expect(authenticateAccessPrincipal(malformed, token, team)).rejects.toMatchObject(denied);
  const unavailable = {
    ...access,
    getIdentity: async () => {
      throw new Error('offline');
    },
  };
  await expect(authenticateAccessPrincipal(unavailable, token, team)).rejects.toMatchObject(denied);
});

import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AuthorizationError } from '../api/errors';
import { canonicalActorIdentitySchema, type PrincipalType } from './identity';

export interface AccessPrincipal {
  identity: string;
  type: PrincipalType;
}

// Hono's execution context omits Access; use the Workers runtime's generated type.
declare module 'hono' {
  interface ExecutionContext {
    readonly access?: CloudflareAccessContext;
  }
}

let signingKeys: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;

async function serviceClientId(audience: string, assertion?: string, teamDomain?: string) {
  if (
    !audience ||
    !assertion ||
    !teamDomain ||
    !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain)
  ) {
    throw new AuthorizationError(
      'access_required',
      'Cloudflare Access service identity is unavailable.',
    );
  }

  // The configured team determines both the issuer and the key source. Neither comes from the JWT.
  const issuer = `https://${teamDomain}`;
  if (signingKeys?.issuer !== issuer) {
    signingKeys = { issuer, keys: createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)) };
  }
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(assertion, signingKeys.keys, {
      algorithms: ['RS256'],
      issuer,
      audience,
      subject: '',
      requiredClaims: ['exp', 'iat'],
    }));
  } catch {
    throw new AuthorizationError(
      'access_required',
      'Cloudflare Access assertion could not be verified.',
    );
  }
  if (
    claims.type !== 'app' ||
    typeof claims.common_name !== 'string' ||
    !/^[a-zA-Z0-9_-]+\.access$/.test(claims.common_name)
  ) {
    throw new AuthorizationError(
      'access_required',
      'Cloudflare Access service identity is invalid.',
    );
  }
  return claims.common_name;
}

export async function authenticateAccessPrincipal(
  access: ExecutionContext['access'],
  assertion?: string,
  teamDomain?: string,
): Promise<AccessPrincipal> {
  if (!access) {
    throw new AuthorizationError('access_required', 'Cloudflare Access is required.');
  }
  let identity;
  try {
    identity = await access.getIdentity();
  } catch {
    throw new AuthorizationError('access_required', 'Cloudflare Access identity is unavailable.');
  }
  // Access can authenticate a service token without providing a user identity.
  if (identity === undefined) {
    return principal('service', await serviceClientId(access.aud, assertion, teamDomain));
  }
  const service = identity?.service_token_status;
  if (service !== undefined && typeof service !== 'boolean') {
    throw new AuthorizationError('access_required', 'Cloudflare Access identity is invalid.');
  }
  return service === true
    ? principal('service', identity?.service_token_id)
    : principal('human', identity?.user_uuid);
}

function principal(type: PrincipalType, subject: unknown): AccessPrincipal {
  const result = canonicalActorIdentitySchema.safeParse(
    typeof subject === 'string' ? `${type === 'service' ? 'service' : 'access'}:${subject}` : null,
  );
  if (!result.success) {
    throw new AuthorizationError('access_required', 'Cloudflare Access identity is invalid.');
  }
  return { identity: result.data, type };
}

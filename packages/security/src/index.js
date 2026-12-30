import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { hash as argon2Hash, verify as argon2Verify, Algorithm } from '@node-rs/argon2';
import { SignJWT, jwtVerify } from 'jose';

const encoder = new TextEncoder();

/**
 * Hash a password using Argon2id.
 * @param {string} password
 * @param {{ memoryCost?: number, timeCost?: number, parallelism?: number }} [opts]
 * @returns {Promise<string>}
 */
export async function hashPassword(password, opts = {}) {
  return argon2Hash(password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: opts.memoryCost ?? 19456,
    timeCost: opts.timeCost ?? 2,
    parallelism: opts.parallelism ?? 1,
  });
}

/**
 * Verify a password against an Argon2id hash.
 * @param {string} passwordHash
 * @param {string} password
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(passwordHash, password) {
  if (!passwordHash || !password) return false;
  try {
    return await argon2Verify(passwordHash, password);
  } catch {
    return false;
  }
}

/**
 * Compute SHA-256 hex digest for storing opaque tokens (refresh tokens, API keys, invitations).
 * @param {string} value
 * @returns {string}
 */
export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

/**
 * Constant-time string comparison.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Generate a cryptographically strong opaque token (base64url).
 * @param {number} [bytes=32]
 * @returns {string}
 */
export function generateOpaqueToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Generate a prefixed tenant API key and its SHA-256 hash.
 * Raw key is returned once and must never be logged or persisted.
 * @param {string} [prefix='axm_live_']
 * @returns {{ rawKey: string, keyHash: string }}
 */
export function generateApiKey(prefix = 'axm_live_') {
  const rawKey = `${prefix}${generateOpaqueToken(32)}`;
  return {
    rawKey,
    keyHash: sha256Hex(rawKey),
  };
}

/**
 * Create a short fingerprint of a password hash so password-reset action tokens
 * self-invalidate the moment the password changes (without inventing extra tables).
 * @param {string | null | undefined} passwordHash
 * @returns {string}
 */
export function passwordFingerprint(passwordHash) {
  return sha256Hex(passwordHash || 'no-password').slice(0, 16);
}

/**
 * Sign a JWT access token.
 * @param {{ sub: string, email: string, sid: string, secret: string, issuer: string, audience: string, ttlSeconds: number }} params
 */
export async function signAccessToken({ sub, email, sid, secret, issuer, audience, ttlSeconds }) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email, sid, typ: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(encoder.encode(secret));
}

/**
 * Verify a JWT access token with strict algorithm, issuer, audience, and type checks.
 * @param {string} token
 * @param {{ secret: string, issuer: string, audience: string }} options
 */
export async function verifyAccessToken(token, { secret, issuer, audience }) {
  const { payload } = await jwtVerify(token, encoder.encode(secret), {
    algorithms: ['HS256'],
    issuer,
    audience,
  });
  if (payload.typ !== 'access' || typeof payload.sub !== 'string') {
    throw new Error('Invalid access token claims');
  }
  return payload;
}

/**
 * Sign a JWT refresh token bound to a session ID and rotation nonce.
 * @param {{ sub: string, sid: string, jti: string, secret: string, issuer: string, audience: string, ttlSeconds: number }} params
 */
export async function signRefreshToken({ sub, sid, jti, secret, issuer, audience, ttlSeconds }) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid, typ: 'refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setJti(jti)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(encoder.encode(secret));
}

/**
 * Verify a JWT refresh token.
 * @param {string} token
 * @param {{ secret: string, issuer: string, audience: string }} options
 */
export async function verifyRefreshToken(token, { secret, issuer, audience }) {
  const { payload } = await jwtVerify(token, encoder.encode(secret), {
    algorithms: ['HS256'],
    issuer,
    audience,
  });
  if (
    payload.typ !== 'refresh' ||
    typeof payload.sub !== 'string' ||
    typeof payload.sid !== 'string'
  ) {
    throw new Error('Invalid refresh token claims');
  }
  return payload;
}

/**
 * Sign a short-lived purpose-bound action token (email verification / password reset).
 * @param {{ sub: string, email: string, purpose: 'email_verify' | 'password_reset', fingerprint?: string, secret: string, issuer: string, audience: string, ttlSeconds: number }} params
 */
export async function signActionToken({
  sub,
  email,
  purpose,
  fingerprint,
  secret,
  issuer,
  audience,
  ttlSeconds,
}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { email, purpose, typ: 'action' };
  if (fingerprint) claims.fp = fingerprint;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(encoder.encode(secret));
}

/**
 * Verify a purpose-bound action token.
 * @param {string} token
 * @param {{ secret: string, issuer: string, audience: string, purpose: 'email_verify' | 'password_reset' }} options
 */
export async function verifyActionToken(token, { secret, issuer, audience, purpose }) {
  const { payload } = await jwtVerify(token, encoder.encode(secret), {
    algorithms: ['HS256'],
    issuer,
    audience,
  });
  if (
    payload.typ !== 'action' ||
    payload.purpose !== purpose ||
    typeof payload.sub !== 'string' ||
    typeof payload.email !== 'string'
  ) {
    throw new Error('Invalid action token claims');
  }
  return payload;
}

/**
 * Check whether a user ID is in the configured platform-admin allowlist.
 * @param {string} userId
 * @param {string[]} allowlist
 * @returns {boolean}
 */
export function isPlatformAdminUser(userId, allowlist) {
  if (!userId || !Array.isArray(allowlist) || allowlist.length === 0) return false;
  return allowlist.some((id) => safeEqual(id, userId));
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateApiKey,
  hashPassword,
  isPlatformAdminUser,
  passwordFingerprint,
  safeEqual,
  sha256Hex,
  signAccessToken,
  signActionToken,
  signRefreshToken,
  verifyAccessToken,
  verifyActionToken,
  verifyPassword,
  verifyRefreshToken,
} from '../src/index.js';

const SECRET = 'unit-test-secret-0123456789abcdef0123456789';

test('Argon2id hashes and verifies passwords correctly', async () => {
  const hash = await hashPassword('StrongPass123', {
    memoryCost: 4096,
    timeCost: 1,
    parallelism: 1,
  });
  assert.ok(hash.startsWith('$argon2id$'));
  assert.equal(await verifyPassword(hash, 'StrongPass123'), true);
  assert.equal(await verifyPassword(hash, 'WrongPass123'), false);
});

test('Access JWT rejects wrong audience, issuer, or tampered secret', async () => {
  const token = await signAccessToken({
    sub: '11111111-1111-4111-8111-111111111111',
    email: 'a@example.com',
    sid: '22222222-2222-4222-8222-222222222222',
    secret: SECRET,
    issuer: 'axiom-os',
    audience: 'axiom-os-api',
    ttlSeconds: 60,
  });

  const ok = await verifyAccessToken(token, {
    secret: SECRET,
    issuer: 'axiom-os',
    audience: 'axiom-os-api',
  });
  assert.equal(ok.sub, '11111111-1111-4111-8111-111111111111');

  await assert.rejects(() =>
    verifyAccessToken(token, { secret: SECRET, issuer: 'wrong', audience: 'axiom-os-api' }),
  );
  await assert.rejects(() =>
    verifyAccessToken(token, { secret: SECRET, issuer: 'axiom-os', audience: 'wrong' }),
  );
  await assert.rejects(() =>
    verifyAccessToken(token, {
      secret: `${SECRET}-tampered`,
      issuer: 'axiom-os',
      audience: 'axiom-os-api',
    }),
  );
});

test('Refresh JWT cannot be used as access JWT and vice versa', async () => {
  const refresh = await signRefreshToken({
    sub: '11111111-1111-4111-8111-111111111111',
    sid: '22222222-2222-4222-8222-222222222222',
    jti: '33333333-3333-4333-8333-333333333333',
    secret: SECRET,
    issuer: 'axiom-os',
    audience: 'axiom-os-api',
    ttlSeconds: 60,
  });
  await assert.rejects(() =>
    verifyAccessToken(refresh, { secret: SECRET, issuer: 'axiom-os', audience: 'axiom-os-api' }),
  );
  const ok = await verifyRefreshToken(refresh, {
    secret: SECRET,
    issuer: 'axiom-os',
    audience: 'axiom-os-api',
  });
  assert.equal(ok.sid, '22222222-2222-4222-8222-222222222222');
});

test('Action tokens enforce purpose isolation and password fingerprints', async () => {
  const fp = passwordFingerprint('hash-v1');
  const token = await signActionToken({
    sub: '11111111-1111-4111-8111-111111111111',
    email: 'user@example.com',
    purpose: 'password_reset',
    fingerprint: fp,
    secret: SECRET,
    issuer: 'axiom-os',
    audience: 'axiom-os-api',
    ttlSeconds: 60,
  });

  await assert.rejects(() =>
    verifyActionToken(token, {
      secret: SECRET,
      issuer: 'axiom-os',
      audience: 'axiom-os-api',
      purpose: 'email_verify',
    }),
  );

  const ok = await verifyActionToken(token, {
    secret: SECRET,
    issuer: 'axiom-os',
    audience: 'axiom-os-api',
    purpose: 'password_reset',
  });
  assert.equal(ok.fp, fp);
  assert.notEqual(passwordFingerprint('hash-v2'), fp);
});

test('API key generation stores only SHA-256 hash and safeEqual works', () => {
  const { rawKey, keyHash } = generateApiKey('axm_test_');
  assert.ok(rawKey.startsWith('axm_test_'));
  assert.equal(keyHash, sha256Hex(rawKey));
  assert.equal(safeEqual(keyHash, sha256Hex(rawKey)), true);
  assert.equal(safeEqual(keyHash, 'deadbeef'), false);
  assert.equal(isPlatformAdminUser('u1', ['u1', 'u2']), true);
  assert.equal(isPlatformAdminUser('u3', ['u1', 'u2']), false);
  assert.equal(isPlatformAdminUser('u1', []), false);
});

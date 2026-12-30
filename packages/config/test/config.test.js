import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/index.js';
import { buildTestEnv } from '../../testing/src/index.js';

test('loadConfig parses valid test environment', () => {
  const cfg = loadConfig(buildTestEnv(), { loadDotenv: false });
  assert.equal(cfg.NODE_ENV, 'test');
  assert.equal(cfg.API_PORT, 3001);
  assert.equal(cfg.JWT_ISSUER, 'axiom-os-test');
  assert.equal(Object.isFrozen(cfg), true);
});

test('loadConfig rejects short JWT secrets', () => {
  assert.throws(
    () => loadConfig(buildTestEnv({ JWT_ACCESS_SECRET: 'too-short' }), { loadDotenv: false }),
    /JWT_ACCESS_SECRET/,
  );
});

test('loadConfig rejects placeholder secrets in production', () => {
  assert.throws(
    () =>
      loadConfig(
        buildTestEnv({
          NODE_ENV: 'production',
          JWT_ACCESS_SECRET: 'change-me-access-secret-minimum-32-characters-long',
        }),
        { loadDotenv: false },
      ),
    /placeholder JWT secrets/,
  );
});

test('loadConfig enforces distinct JWT secrets in production', () => {
  const same = 'prod-strong-secret-0123456789abcdef0123456789';
  assert.throws(
    () =>
      loadConfig(
        buildTestEnv({
          NODE_ENV: 'production',
          JWT_ACCESS_SECRET: same,
          JWT_REFRESH_SECRET: same,
        }),
        { loadDotenv: false },
      ),
    /must be distinct/,
  );
});

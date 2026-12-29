import test from 'node:test';
import assert from 'node:assert/strict';
import { secureUuid } from '../src/utils/secureUuid.ts';

test('uses native crypto.randomUUID when available', () => {
  const expected = '12345678-1234-4234-8234-123456789abc';
  assert.equal(secureUuid({ randomUUID: () => expected }), expected);
});

test('uses getRandomValues fallback and sets RFC 4122 v4 bits', () => {
  const uuid = secureUuid({ getRandomValues: (bytes) => { bytes.fill(0xff); return bytes; } });
  assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('fails closed without a cryptographic random source', () => {
  assert.throws(() => secureUuid({}), /cryptographically secure/);
});

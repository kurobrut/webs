'use strict';

process.env.SESSION_SECRET = 'test-only-session-secret-with-at-least-32-bytes';
const test = require('node:test');
const assert = require('node:assert/strict');
const u = require('../lib/util');

function request(overrides = {}) {
  return {
    method: 'POST',
    headers: {
      host: 'kalihouses.store',
      origin: 'https://kalihouses.store',
      'x-forwarded-proto': 'https',
      'content-type': 'application/json',
      ...overrides,
    },
    socket: {},
  };
}

test('same-origin JSON writes are accepted', () => {
  assert.doesNotThrow(() => u.enforceWriteHeaders(request()));
});

test('write requests without Origin are rejected', () => {
  const req = request({ origin: undefined });
  delete req.headers.origin;
  assert.throws(() => u.enforceWriteHeaders(req), (error) => error.status === 403);
});

test('cross-origin and cross-site writes are rejected', () => {
  assert.throws(() => u.enforceWriteHeaders(request({ origin: 'https://evil.example' })), (error) => error.status === 403);
  assert.throws(() => u.enforceWriteHeaders(request({ 'sec-fetch-site': 'cross-site' })), (error) => error.status === 403);
});

test('writes must use JSON and the exact request scheme and host', () => {
  assert.throws(() => u.enforceWriteHeaders(request({ 'content-type': 'text/plain' })), (error) => error.status === 415);
  assert.throws(() => u.enforceWriteHeaders(request({ origin: 'http://kalihouses.store' })), (error) => error.status === 403);
  assert.throws(() => u.enforceWriteHeaders(request({ host: 'www.kalihouses.store' })), (error) => error.status === 403);
});

test('read-only requests do not require a write Origin header', () => {
  assert.doesNotThrow(() => u.enforceWriteHeaders({ method: 'GET', headers: {} }));
});

test('signed sessions require a valid id, session version and future expiry', () => {
  const valid = u.sign({ id: 12, sv: 3, exp: Math.floor(Date.now() / 1000) + 60 });
  const decoded = u.verify(valid);\n  assert.equal(decoded.id, 12);\n  assert.equal(decoded.sv, 3);\n  assert.ok(decoded.exp > Math.floor(Date.now() / 1000));
  assert.equal(u.verify(valid + 'x'), null);
  assert.equal(u.verify('not-a-session'), null);
  assert.equal(u.verify(u.sign({ id: 0, sv: 0, exp: Math.floor(Date.now() / 1000) + 60 })), null);
  assert.equal(u.verify(u.sign({ id: 12, sv: -1, exp: Math.floor(Date.now() / 1000) + 60 })), null);
  assert.equal(u.verify(u.sign({ id: 12, sv: 3, exp: Math.floor(Date.now() / 1000) - 1 })), null);
});

test('session cookies are HttpOnly, SameSite=Lax and Secure on production', () => {
  const cookie = u.cookieString('signed-token', 600, {
    headers: { host: 'kalihouses.store', 'x-forwarded-proto': 'https' },
    socket: {},
  });
  const combined = Array.isArray(cookie) ? cookie.join(';') : cookie;
  assert.match(combined, /HttpOnly/);
  assert.match(combined, /SameSite=Lax/);
  assert.match(combined, /Secure/);
});

test('client IP fallback uses the last forwarded proxy address', () => {
  assert.equal(u.clientIp({ headers: { 'x-forwarded-for': '198.51.100.8, 203.0.113.4' }, socket: {} }), '203.0.113.4');
  assert.equal(u.clientIp({ headers: { 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.8' }, socket: {} }), '203.0.113.9');
});

test('password and JSON input validation enforce limits', () => {
  assert.equal(u.validPassword('long-password-123'), true);
  assert.equal(u.validPassword('short'), false);
  assert.deepEqual(u.parseJson('{"ok":true}', 20), { ok: true });
  assert.throws(() => u.parseJson('{bad json}', 20), (error) => error.status === 400);
  assert.throws(() => u.parseJson('{"long":"this is too long"}', 5), (error) => error.status === 413);
});

test('pre-parsed request bodies are still size-limited', async () => {
  await assert.rejects(
    u.readBody({ body: { message: 'x'.repeat(100) } }, 20),
    (error) => error.status === 413,
  );
});

test('API responses are explicitly non-cacheable', () => {
  const headers = {};
  const response = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; },
  };
  u.send(response, 200, { ok: true });
  assert.match(headers['cache-control'], /no-store/);
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['x-frame-options'], 'DENY');
});

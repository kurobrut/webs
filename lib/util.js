// Shared helpers: errors, responses, request bodies, validation, and signed session tokens.
const crypto = require('node:crypto');

const JSON_LIMIT_DEFAULT = 100 * 1024;
// Vercel caps request bodies at about 4.5 MB, so listing saves use the largest size that fits.
const JSON_LIMIT_LISTINGS = 4.3 * 1024 * 1024;
const MAX_IMAGE_CHARS = 7100000;
const TYPE_PATTERN = /^[\p{L}\p{N} '&-]{2,40}$/u;
const IMAGE_PATTERN = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TYPE_ERROR = 'Add a type of 2 to 40 letters, numbers, spaces, apostrophes, & or -.';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) {
  throw new HttpError(status, message);
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end(JSON.stringify(body));
}

function parseJson(raw, limit) {
  if (Buffer.byteLength(raw) > limit) fail(413, 'The request is too large.');
  if (raw.trim() === '') return {};
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    fail(400, 'The request body is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'The request body is not valid JSON.');
  return data;
}

// Vercel usually parses JSON into req.body already; read the raw stream only as a fallback.
async function readBody(req, limit) {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    let serialized;
    try { serialized = JSON.stringify(req.body); } catch { fail(400, 'The request body is not valid JSON.'); }
    if (typeof serialized !== 'string' || Buffer.byteLength(serialized) > limit) fail(413, 'The request is too large.');
    return req.body;
  }
  if (typeof req.body === 'string') return parseJson(req.body, limit);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413, 'The request is too large.');
    chunks.push(chunk);
  }
  return parseJson(Buffer.concat(chunks).toString('utf8'), limit);
}

// Writes must be JSON and must come from this site (same rule as the other backends).
function enforceWriteHeaders(req) {
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return;
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.toLowerCase().startsWith('application/json')) fail(415, 'Send changes as application/json.');

  // Cookie-authenticated writes must originate from this exact site origin.
  // Requiring Origin closes the previous gap where a missing Origin was accepted.
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin || origin === 'null') fail(403, 'Request origin rejected.');
  let parsed;
  try { parsed = new URL(origin); } catch { fail(403, 'Request origin rejected.'); }
  if (parsed.username || parsed.password || parsed.origin !== origin.replace(/\/$/, '')) fail(403, 'Request origin rejected.');

  const requestHost = String(req.headers.host || '').toLowerCase();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const requestProtocol = forwardedProto || (req.socket?.encrypted ? 'https' : 'http');
  if (!requestHost || parsed.host.toLowerCase() !== requestHost || parsed.protocol !== requestProtocol + ':') {
    fail(403, 'Request origin rejected.');
  }
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site') fail(403, 'Cross-site request rejected.');
}

function clientIp(req) {
  // Vercel supplies x-real-ip; if unavailable, use the last proxy-added
  // address rather than the client-controlled first X-Forwarded-For entry.
  const real = String(req.headers['x-real-ip'] || '').trim();
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
  const value = real || forwarded[forwarded.length - 1] || req.socket?.remoteAddress || 'unknown';
  return String(value).slice(0, 128);
}

// ---------- input helpers ----------
function text(value, max = 200) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, max).join('') : '';
}
function safeInt(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d{1,15}$/.test(value.trim())) return parseInt(value.trim(), 10);
  return null;
}
function validEmail(email) {
  return email.length <= 254 && EMAIL_PATTERN.test(email);
}
function validPassword(password) {
  if (typeof password !== 'string') return false;
  const chars = Array.from(password).length;
  return chars >= 12 && chars <= 200 && Buffer.byteLength(password, 'utf8') <= 72;
}
function validType(type) {
  return TYPE_PATTERN.test(type);
}
function parseImages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) fail(400, 'Add between 1 and 8 photos.');
  for (const image of value) {
    if (typeof image !== 'string' || image.length > MAX_IMAGE_CHARS || !IMAGE_PATTERN.test(image)) {
      fail(400, 'Each photo must be a PNG, JPEG, WebP or GIF image under 5 MB.');
    }
    const match = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(image);
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.toString('base64') !== match[2]) fail(400, 'Each photo must use valid base64 image data.');
    const declared = match[1] === 'jpg' ? 'jpeg' : match[1];
    const actual = bytes.length >= 12 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'png'
      : bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'jpeg'
      : bytes.length >= 6 && (bytes.toString('ascii',0,6) === 'GIF87a' || bytes.toString('ascii',0,6) === 'GIF89a') ? 'gif'
      : bytes.length >= 12 && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP' ? 'webp' : '';
    if (!actual || actual !== declared || bytes.length > 5 * 1024 * 1024) {
      fail(400, 'Each photo must match its PNG, JPEG, WebP or GIF content type and be no larger than 5 MB.');
    }
  }
  return value;
}

// ---------- cookies and signed sessions ----------
// The session cookie holds { id, sv, exp } signed with SESSION_SECRET. The server re-checks sv
// against the database on every request, so password changes sign out other devices.
function sessionSecret() {
  const secret = process.env.SESSION_SECRET || '';
  if (secret.length < 32) throw new Error('SESSION_SECRET must be set to at least 32 characters.');
  return secret;
}
function b64url(input) {
  return Buffer.from(input).toString('base64url');
}
function sign(payload) {
  const body = b64url(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', sessionSecret()).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function verify(token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, mac] = parts;
  const expected = crypto.createHmac('sha256', sessionSecret()).update(body).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); }
  catch { return null; }
  if (!payload || !Number.isSafeInteger(payload.id) || payload.id < 1 ||
      !Number.isSafeInteger(payload.sv) || payload.sv < 0 ||
      !Number.isSafeInteger(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) return null;
  return payload;
}
function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}
function cookieString(value, maxAge, req) {
  const host = String(req?.headers?.host || '').split(':')[0].toLowerCase();
  const sharedDomain = host === 'kalihouses.store' || host.endsWith('.kalihouses.store');
  const domainAttribute = sharedDomain ? '; Domain=.kalihouses.store' : '';
  const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const secure = forwardedProto === 'https' || host === 'kalihouses.store' || host.endsWith('.kalihouses.store') || Boolean(req?.socket?.encrypted);
  const age = Math.max(0, Number(maxAge) || 0);
  const expires = new Date(Date.now() + age * 1000).toUTCString();
  const secureAttribute = secure ? '; Secure' : '';
  const scopedCookie = `petal.sid=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}; Expires=${expires}${domainAttribute}${secureAttribute}`;
  if (!sharedDomain) return scopedCookie;
  // Remove any older host-only cookie before issuing the shared apex-domain session.
  const legacyCookie = `petal.sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=${new Date(0).toUTCString()}${secureAttribute}`;
  return [legacyCookie, scopedCookie];
}

module.exports = {
  HttpError, fail, send, readBody, enforceWriteHeaders, clientIp,
  JSON_LIMIT_DEFAULT, JSON_LIMIT_LISTINGS, TYPE_ERROR,
  text, safeInt, validEmail, validPassword, validType, parseImages,
  sign, verify, readCookie, cookieString, parseJson,
};

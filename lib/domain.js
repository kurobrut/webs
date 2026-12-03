// Business logic shared by the routes: users, listings, orders, messages, notifications, rate limits.
const crypto = require('node:crypto');
const { run, tx } = require('./db');
const { fail } = require('./util');

const REVEAL_STATUSES = new Set(['Accepted', 'Awaiting payment', 'Payment confirmed', 'Handoff scheduled', 'Delivered', 'Completed', 'Disputed', 'Refunded']);
const PAYMENT_METHODS = [
  'GCash — coordinate with seller',
  'Maya — coordinate with seller',
  'PayPal — coordinate with seller',
  'Bank transfer — coordinate with seller',
  'Other — discuss with seller',
];
const ORDER_STATUSES = new Set([
  'Pending seller response', 'Accepted', 'Awaiting payment', 'Payment confirmed',
  'Handoff scheduled', 'Delivered', 'Completed', 'Declined', 'Cancelled', 'Disputed', 'Refunded',
]);
// Sellers may only make these moves. Admins can override any status; overrides are audited.
const TRANSITIONS = {
  'Pending seller response': ['Accepted', 'Declined', 'Cancelled'],
  'Accepted': ['Awaiting payment', 'Cancelled'],
  'Awaiting payment': ['Payment confirmed', 'Cancelled', 'Disputed'],
  'Payment confirmed': ['Handoff scheduled', 'Disputed', 'Refunded'],
  'Handoff scheduled': ['Delivered', 'Disputed'],
  'Delivered': ['Completed', 'Disputed'],
  'Disputed': ['Delivered', 'Completed', 'Refunded'],
  'Completed': [], 'Declined': [], 'Cancelled': [], 'Refunded': [],
};

const iso = (value) => (value ? new Date(value).toISOString() : null);

// ---------- users ----------
async function findUser(id, client) {
  const rows = await run('SELECT * FROM users WHERE id = ?', [id], client);
  return rows[0] || null;
}
async function findUserByEmail(email) {
  const rows = await run('SELECT * FROM users WHERE email = ?', [email]);
  return rows[0] || null;
}
function publicUser(row) {
  return { id: Number(row.id), email: row.email, role: row.role, name: row.display_name, roblox: row.roblox_username, contact: row.contact, avatar: row.avatar_data || "" };
}
async function createUser(email, passwordHash, role, name) {
  try {
    const rows = await run(
      'INSERT INTO users (email, password_hash, role, display_name) VALUES (?,?,?,?) RETURNING id',
      [email, passwordHash, role, name],
    );
    return Number(rows[0].id);
  } catch (err) {
    if (err.code === '23505') fail(409, 'An account with that email already exists.');
    throw err;
  }
}

// ---------- listings ----------
function listingDto(row) {
  return {
    id: Number(row.id), sellerId: Number(row.seller_id), name: row.name, price: Number(row.price),
    type: row.type, theme: row.theme, desc: row.description, images: row.images || [], featured: Boolean(row.featured), availability: row.availability || 'Available', seller: row.seller_name ? { name: row.seller_name, online: Boolean(row.seller_online) && !!row.seller_last_seen_at && Date.now() - new Date(row.seller_last_seen_at).getTime() <= 120000, lastSeenAt: iso(row.seller_last_seen_at) } : null,
  };
}
async function findListing(id, client) {
  const rows = await run('SELECT * FROM listings WHERE id = ?', [id], client);
  return rows[0] || null;
}

// ---------- orders ----------
function makeOrderId() {
  return `PP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}
async function findOrder(id, client) {
  const rows = await run('SELECT * FROM orders WHERE id = ?', [id], client);
  return rows[0] || null;
}
async function orderDto(row, client) {
  const items = await run(
    'SELECT listing_id, house_name, house_type, house_theme, unit_price, quantity FROM order_items WHERE order_id = ? ORDER BY id',
    [row.id], client,
  );
  const history = await run('SELECT h.from_status, h.to_status, h.created_at, u.display_name AS actor_name FROM order_status_history h LEFT JOIN users u ON u.id=h.actor_id WHERE h.order_id=? ORDER BY h.id ASC', [row.id], client);
  let seller = null;
  if (REVEAL_STATUSES.has(row.status)) {
    const s = await findUser(row.seller_id, client);
    if (s) seller = { name: s.display_name, contact: s.contact };
  }
  return {
    id: row.id,
    sellerId: Number(row.seller_id),
    status: row.status,
    date: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    history: history.map((h) => ({ from: h.from_status, to: h.to_status, date: iso(h.created_at), actor: h.actor_name || 'Marketplace' })),
    total: Number(row.total),
    payment: row.payment_method,
    note: row.note,
    roblox: row.buyer_roblox,
    contact: row.buyer_contact,
    seller,
    items: items.map((i) => ({
      id: i.listing_id === null ? null : Number(i.listing_id),
      name: i.house_name, type: i.house_type, theme: i.house_theme, price: Number(i.unit_price), quantity: Number(i.quantity || 1),
    })),
  };
}

async function setOrderStatus(order, status, actorId) {
  await tx(async (client) => {
    await run('UPDATE orders SET status = ?, updated_at = now() WHERE id = ?', [status, order.id], client);
    await run(
      'INSERT INTO order_status_history (order_id, from_status, to_status, actor_id) VALUES (?,?,?,?)',
      [order.id, order.status, status, actorId], client,
    );
  });
  // Tell both parties about the change, except the person who made it.
  const buyerId = Number(order.buyer_id);
  const sellerId = Number(order.seller_id);
  if (buyerId !== actorId) await addNotification(buyerId, `Order ${order.id} is now "${status}".`, 'orders');
  if (sellerId !== actorId) await addNotification(sellerId, `Order ${order.id} is now "${status}".`, 'seller');
}

// ---------- notifications and audit ----------
async function addNotification(userId, body, link = '', client = null) {
  if (link.startsWith('messages:')) {
    // Repeated unread message alerts from the same person collapse into one.
    const existing = await run(
      'SELECT 1 FROM notifications WHERE user_id = ? AND link = ? AND read_at IS NULL LIMIT 1',
      [userId, link], client,
    );
    if (existing.length) return;
  }
  await run(
    'INSERT INTO notifications (user_id, body, link) VALUES (?,?,?)',
    [userId, Array.from(body).slice(0, 300).join(''), Array.from(link).slice(0, 100).join('')], client,
  );
}

async function audit(actorId, action, detail = '') {
  await run('INSERT INTO audit_log (actor_id, action, detail) VALUES (?,?,?)', [actorId, action, Array.from(detail).slice(0, 500).join('')]);
}

// Optional Discord webhook. Failures never block a request.
async function notifyWebhook(message) {
  const url = process.env.DISCORD_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: String(message).slice(0, 1900) }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (err) {
    console.error('Webhook failed:', err.message);
  }
}

// ---------- messaging ----------
async function canMessage(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a <= 0 || b <= 0 || a === b) return false;
  const userA = await findUser(a);
  const userB = await findUser(b);
  if (!userA || !userB) return false;
  if (userA.role === 'admin' || userB.role === 'admin') return true;
  const pair = `${userA.role}:${userB.role}`;
  if (pair !== 'buyer:seller' && pair !== 'seller:buyer') return false;
  const [buyer, seller] = userA.role === 'buyer' ? [a, b] : [b, a];
  const rows = await run('SELECT 1 FROM orders WHERE buyer_id = ? AND seller_id = ? LIMIT 1', [buyer, seller]);
  return rows.length > 0;
}

async function contactsFor(user) {
  const id = user.id;
  if (user.role === 'admin') {
    return run("SELECT id, display_name AS name, role, avatar_data AS avatar, last_seen_at, is_online FROM users WHERE id <> ? ORDER BY display_name LIMIT 500", [id]);
  }
  const linked = user.role === 'buyer'
    ? await run('SELECT DISTINCT u.id, u.display_name AS name, u.role, u.avatar_data AS avatar, u.last_seen_at, u.is_online FROM orders o JOIN users u ON u.id = o.seller_id WHERE o.buyer_id = ?', [id])
    : await run('SELECT DISTINCT u.id, u.display_name AS name, u.role, u.avatar_data AS avatar, u.last_seen_at, u.is_online FROM orders o JOIN users u ON u.id = o.buyer_id WHERE o.seller_id = ?', [id]);
  const admins = await run("SELECT id, display_name AS name, role, avatar_data AS avatar, last_seen_at, is_online FROM users WHERE role = 'admin' AND id <> ?", [id]);
  const seen = new Set(linked.map((r) => Number(r.id)));
  return [...linked, ...admins.filter((a) => !seen.has(Number(a.id)))];
}

// ---------- rate limiting (stored in Postgres, so it works across serverless instances) ----------
const nowSeconds = () => Math.floor(Date.now() / 1000);

async function rateCheck(bucket, limit, windowSeconds) {
  const rows = await run('SELECT window_start, hits FROM rate_limits WHERE bucket = ?', [bucket]);
  const row = rows[0];
  if (row && nowSeconds() - Number(row.window_start) < windowSeconds && Number(row.hits) >= limit) {
    fail(429, 'Too many attempts. Wait a few minutes and try again.');
  }
}

async function rateRecord(bucket, windowSeconds) {
  const now = nowSeconds();
  await run(
    `INSERT INTO rate_limits (bucket, window_start, hits) VALUES (?, ?, 1)
     ON CONFLICT (bucket) DO UPDATE SET
       hits = CASE WHEN ? - rate_limits.window_start >= ? THEN 1 ELSE rate_limits.hits + 1 END,
       window_start = CASE WHEN ? - rate_limits.window_start >= ? THEN ? ELSE rate_limits.window_start END`,
    [bucket, now, now, windowSeconds, now, windowSeconds, now],
  );
}

// Atomically records an attempt and rejects requests beyond the configured window.
// The single INSERT ... ON CONFLICT statement is safe across concurrent serverless instances.
async function rateLimit(bucket, limit, windowSeconds) {
  const now = nowSeconds();
  const rows = await run(
    `INSERT INTO rate_limits (bucket, window_start, hits) VALUES (?, ?, 1)
     ON CONFLICT (bucket) DO UPDATE SET
       hits = CASE WHEN ? - rate_limits.window_start >= ? THEN 1 ELSE rate_limits.hits + 1 END,
       window_start = CASE WHEN ? - rate_limits.window_start >= ? THEN ? ELSE rate_limits.window_start END
     RETURNING hits`,
    [bucket, now, now, windowSeconds, now, windowSeconds, now],
  );
  if (Number(rows[0]?.hits || 0) > limit) fail(429, 'Too many attempts. Wait a few minutes and try again.');
}

module.exports = {
  REVEAL_STATUSES, PAYMENT_METHODS, ORDER_STATUSES, TRANSITIONS,
  iso, findUser, findUserByEmail, publicUser, createUser,
  listingDto, findListing, makeOrderId, findOrder, orderDto, setOrderStatus,
  addNotification, audit, notifyWebhook, canMessage, contactsFor,
  rateCheck, rateRecord, rateLimit,
};

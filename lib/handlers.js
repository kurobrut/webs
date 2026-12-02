// Route handlers for the Kalista Houses API on Vercel. Each handler sends its own response.
const bcrypt = require('bcryptjs');
const { run, tx } = require('./db');
const d = require('./domain');
const u = require('./util');
const { fail, send, readBody } = u;

const SESSION_DAYS = 7;
const COOKIE = 'petal.sid';

// Dummy hash so unknown emails take as long to reject as wrong passwords.
let dummyHashPromise = null;
const dummyHash = () => (dummyHashPromise ||= bcrypt.hash('timing-placeholder-not-a-password', 12));

function setSession(res, row, req) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const token = u.sign({ id: Number(row.id), sv: Number(row.session_version), exp });
  res.setHeader('Set-Cookie', u.cookieString(token, SESSION_DAYS * 86400, req));
}
function clearSession(res, req) {
  res.setHeader('Set-Cookie', u.cookieString('', 0, req));
}

// Returns the signed-in user's public record, or null. Re-checks the database every time.
async function currentUser(req) {
  const payload = u.verify(u.readCookie(req, COOKIE));
  if (!payload) return null;
  const row = await d.findUser(payload.id);
  if (!row || Number(row.session_version) !== payload.sv) return null;
  return d.publicUser(row);
}
async function requireAuth(req) {
  const me = await currentUser(req);
  if (!me) fail(401, 'Sign in to continue.');
  return me;
}
function allow(me, roles) {
  if (!roles.includes(me.role)) fail(403, 'You do not have access to this action.');
}

// ---------- auth ----------
async function me(req, res) {
  send(res, 200, { user: await currentUser(req) });
}

async function register(req, res) {
  const ip = `register:${u.clientIp(req)}`;
  await d.rateLimit(ip, 12, 900);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const email = u.text(body.email, 254).toLowerCase();
  const name = u.text(body.name, 80);
  if (!u.validEmail(email)) fail(400, 'Enter a valid email address.');
  if (!u.validPassword(body.password)) fail(400, 'Use a password with at least 12 characters and no more than 72 UTF-8 bytes.');
  if (!name) fail(400, 'Enter your display name.');
  const id = await d.createUser(email, await bcrypt.hash(body.password, 12), 'buyer', name);
  const row = await d.findUser(id);
  setSession(res, row, req);
  send(res, 201, { user: d.publicUser(row) });
}

async function login(req, res) {
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const email = u.text(body.email, 254).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const passwordWithinBcryptLimit = Buffer.byteLength(password, 'utf8') <= 72 && Array.from(password).length <= 200;
  // Failed attempts count against both the IP and the account; successful logins don't count.
  const ipBucket = `login-ip:${u.clientIp(req)}`;
  const accountBucket = `login-account:${email}`;
  await d.rateCheck(ipBucket, 30, 900);
  await d.rateCheck(accountBucket, 10, 900);

  const row = await d.findUserByEmail(email);
  const matches = await bcrypt.compare(passwordWithinBcryptLimit ? password : '', row ? row.password_hash : await dummyHash());
  if (!row || !passwordWithinBcryptLimit || !matches) {
    await d.rateLimit(ipBucket, 30, 900);
    await d.rateLimit(accountBucket, 10, 900);
    fail(401, 'Email or password is incorrect.');
  }
  setSession(res, row, req);
  await d.audit(Number(row.id), 'auth.login', 'successful login');
  send(res, 200, { user: d.publicUser(row) });
}

async function logout(req, res) {
  const me = await requireAuth(req);
  await run('UPDATE users SET session_version = session_version + 1, is_online = false, last_seen_at = now() WHERE id = ?', [me.id]);
  await d.audit(me.id, 'auth.logout', 'session invalidated');
  clearSession(res, req);
  send(res, 200, { ok: true });
}

async function updateAccount(req, res) {
  const me = await requireAuth(req);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const name = u.text(body.name, 80);
  const email = u.text(body.email, 254).toLowerCase();
  if (!name) fail(400, 'Display name is required.');
  if (!u.validEmail(email)) fail(400, 'Enter a valid email address.');
  const before = await d.findUser(me.id);
  if (email !== me.email) {
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    if (!(await bcrypt.compare(currentPassword, before.password_hash))) fail(400, 'Enter your current password to change your email.');
    const duplicate = await d.findUserByEmail(email);
    if (duplicate && Number(duplicate.id) !== me.id) fail(409, 'That email address is already in use.');
  }
  const avatar = body.avatar === undefined ? before.avatar_data || "" : body.avatar;
  if (typeof avatar !== "string" || avatar.length > 70000 || (avatar && !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(avatar))) fail(400, "Profile photo must be a small JPEG image.");
  if (avatar) u.parseImages([avatar]);
  await run('UPDATE users SET email = ?, display_name = ?, roblox_username = ?, contact = ?, avatar_data = ? WHERE id = ?',
    [email, name, u.text(body.roblox, 40), u.text(body.contact, 120), avatar, me.id]);
  const row = await d.findUser(me.id);
  setSession(res, row, req);
  send(res, 200, { user: d.publicUser(row) });
}

async function changePassword(req, res) {
  const me = await requireAuth(req);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const row = await d.findUser(me.id);
  const current = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  if (!(await bcrypt.compare(current, row.password_hash))) fail(400, 'Current password is incorrect.');
  if (!u.validPassword(body.newPassword)) fail(400, 'Use a new password with at least 12 characters and no more than 72 UTF-8 bytes.');
  // Bumping session_version signs out every other device; this one gets a fresh cookie below.
  await run('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?',
    [await bcrypt.hash(body.newPassword, 12), me.id]);
  setSession(res, await d.findUser(me.id), req);
  await d.audit(me.id, 'auth.password_change', 'password changed; other sessions invalidated');
  send(res, 200, { ok: true });
}

// ---------- listings ----------
function listingInput(body) {
  const name = u.text(body.name, 100);
  const type = u.text(body.type, 60);
  const price = u.safeInt(body.price);
  if (!name || price === null || price < 1 || price > 2147483647) fail(400, 'Add a name and a positive whole-number price.');
  if (!u.validType(type)) fail(400, u.TYPE_ERROR);
  return {
    name, type, price,
    theme: u.text(body.theme, 80),
    desc: u.text(body.desc, 1200),
    images: u.parseImages(body.images),
    availability: ['Available','Reserved','Sold','On hold'].includes(body.availability) ? body.availability : 'Available',
  };
}

async function listListings(req, res) {
  const rows = await run(`SELECT l.*, u.display_name AS seller_name, u.is_online AS seller_online, u.last_seen_at AS seller_last_seen_at FROM listings l LEFT JOIN users u ON u.id=l.seller_id ORDER BY l.featured DESC, l.id DESC`);
  send(res, 200, { listings: rows.map(d.listingDto) });
}

async function createListing(req, res) {
  const me = await requireAuth(req);
  allow(me, ['seller', 'admin']);
  const input = listingInput(await readBody(req, u.JSON_LIMIT_LISTINGS));
  const rows = await run(
    'INSERT INTO listings (seller_id, name, price, type, theme, description, images, availability) VALUES (?,?,?,?,?,?,?::jsonb,?) RETURNING *',
    [me.id, input.name, input.price, input.type, input.theme, input.desc, JSON.stringify(input.images), input.availability],
  );
  await d.audit(me.id, 'listing.create', `listing:${rows[0].id}`);
  send(res, 201, { listing: d.listingDto(rows[0]) });
}

async function updateListing(req, res, id) {
  const me = await requireAuth(req);
  allow(me, ['seller', 'admin']);
  const row = await d.findListing(id);
  if (!row) fail(404, 'Listing not found.');
  const isOwner = Number(row.seller_id) === me.id;
  if (me.role !== 'admin' && !isOwner) fail(403, 'You can only edit your own listings.');
  const input = listingInput(await readBody(req, u.JSON_LIMIT_LISTINGS));
  const rows = await run(
    'UPDATE listings SET name = ?, price = ?, type = ?, theme = ?, description = ?, images = ?::jsonb, availability = ? WHERE id = ? RETURNING *',
    [input.name, input.price, input.type, input.theme, input.desc, JSON.stringify(input.images), input.availability, id],
  );
  await d.audit(me.id, 'listing.edit', `listing:${id}`);
  send(res, 200, { listing: d.listingDto(rows[0]) });
}

async function deleteListing(req, res, id) {
  const me = await requireAuth(req);
  allow(me, ['seller', 'admin']);
  const row = await d.findListing(id);
  if (!row) fail(404, 'Listing not found.');
  const isOwner = Number(row.seller_id) === me.id;
  if (me.role !== 'admin' && !isOwner) fail(403, 'You can only remove your own listings.');
  // Existing orders keep their item snapshot after a listing is removed.
  await run('DELETE FROM listings WHERE id = ?', [id]);
  await d.audit(me.id, 'listing.delete', `listing:${id}`);
  send(res, 200, { ok: true });
}

// ---------- orders ----------
async function listOrders(req, res) {
  const me = await requireAuth(req);
  let rows;
  if (me.role === 'admin') rows = await run('SELECT * FROM orders ORDER BY created_at DESC');
  else if (me.role === 'seller') rows = await run('SELECT * FROM orders WHERE seller_id = ? ORDER BY created_at DESC', [me.id]);
  else rows = await run('SELECT * FROM orders WHERE buyer_id = ? ORDER BY created_at DESC', [me.id]);
  send(res, 200, { orders: await Promise.all(rows.map((r) => d.orderDto(r))) });
}

async function createOrder(req, res) {
  const me = await requireAuth(req);
  allow(me, ['buyer']);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const requestedItems = Array.isArray(body.items)
    ? body.items.map((item) => ({ id: u.safeInt(item?.listingId) ?? -1, quantity: u.safeInt(item?.quantity) ?? 1 }))
    : (Array.isArray(body.listingIds) ? body.listingIds.map((id) => ({ id: u.safeInt(id) ?? -1, quantity: 1 })) : []);
  const ids = [...new Set(requestedItems.map((item) => item.id))];
  const quantities = new Map(requestedItems.map((item) => [item.id, item.quantity]));
  const roblox = u.text(body.roblox, 40);
  const contact = u.text(body.contact, 120);
  const note = u.text(body.note, 1000);
  const payment = u.text(body.payment, 100);
  const idemKey = String(req.headers['idempotency-key'] || '');

  if (ids.length < 1 || ids.length > 20 || ids.some((id) => id < 1)) fail(400, 'Choose at least one house.');
  if (requestedItems.length !== ids.length || requestedItems.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99)) fail(400, 'Each house quantity must be between 1 and 99.');
  if (!roblox) fail(400, 'Roblox username is required.');
  if (!d.PAYMENT_METHODS.includes(payment)) fail(400, 'Choose one of the listed payment methods.');
  if (idemKey) {
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(idemKey)) fail(400, 'The Idempotency-Key header is not valid.');
    // A retried submission returns the original result instead of creating duplicate orders.
    const prior = await run('SELECT response FROM idempotency_keys WHERE user_id = ? AND idem_key = ?', [me.id, idemKey]);
    if (prior.length) return send(res, 200, prior[0].response);
  }

  const shopRows = await run('SELECT status FROM shop_settings WHERE id = 1');
  if (shopRows[0]?.status === 'closed') fail(409, 'The shop is currently closed and is not accepting new orders. Please check back later.');

  const listings = await run('SELECT * FROM listings WHERE id = ANY(?::bigint[])', [ids]);
  if (listings.length !== ids.length) fail(409, 'A selected listing changed. Refresh the shop and try again.');
  const unavailable = listings.find((listing) => (listing.availability || 'Available') !== 'Available');
  if (unavailable) fail(409, `“${unavailable.name}” is ${unavailable.availability.toLowerCase()} and cannot be ordered right now.`);

  // Each seller receives a separate order.
  const groups = new Map();
  for (const listing of listings) {
    const key = Number(listing.seller_id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ listing, quantity: quantities.get(Number(listing.id)) || 1 });
  }

  const result = await tx(async (client) => {
    const orderIds = [];
    for (const [sellerId, items] of groups) {
      const id = d.makeOrderId();
      const total = items.reduce((sum, entry) => sum + Number(entry.listing.price) * entry.quantity, 0);
      await run(
        'INSERT INTO orders (id, buyer_id, seller_id, status, payment_method, note, total, buyer_roblox, buyer_contact) VALUES (?,?,?,?,?,?,?,?,?)',
        [id, me.id, sellerId, 'Pending seller response', payment, note, total, roblox, contact], client,
      );
      await run(
        'INSERT INTO order_status_history (order_id, from_status, to_status, actor_id) VALUES (?,?,?,?)',
        [id, '', 'Pending seller response', me.id], client,
      );
      for (const entry of items) {
        const item = entry.listing;
        await run(
          'INSERT INTO order_items (order_id, listing_id, house_name, house_type, house_theme, unit_price, quantity) VALUES (?,?,?,?,?,?,?)',
          [id, item.id, item.name, item.type, item.theme, item.price, entry.quantity], client,
        );
      }
      await d.addNotification(sellerId, `New order request ${id} from ${me.name}.`, 'seller', client);
      orderIds.push(id);
    }
    const orders = [];
    for (const id of orderIds) orders.push(await d.orderDto(await d.findOrder(id, client), client));
    const body = { orders };
    if (idemKey) {
      await run('INSERT INTO idempotency_keys (user_id, idem_key, response) VALUES (?,?,?::jsonb)', [me.id, idemKey, JSON.stringify(body)], client);
    }
    return body;
  });

  await d.notifyWebhook(`New order request${result.orders.length > 1 ? 's' : ''}: ${result.orders.map((o) => o.id).join(', ')}`);
  send(res, 201, result);
}

async function cancelOrder(req, res, id) {
  const me = await requireAuth(req);
  allow(me, ['buyer']);
  const order = await d.findOrder(id);
  if (!order || Number(order.buyer_id) !== me.id) fail(404, 'Order not found.');
  if (order.status !== 'Pending seller response') fail(409, 'Only requests still waiting for the seller can be cancelled.');
  await d.setOrderStatus(order, 'Cancelled', me.id);
  send(res, 200, { order: await d.orderDto(await d.findOrder(id)) });
}

async function updateOrderStatus(req, res, id) {
  const me = await requireAuth(req);
  allow(me, ['seller', 'admin']);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const status = u.text(body.status, 40);
  const order = await d.findOrder(id);
  if (!order) fail(404, 'Order not found.');
  if (me.role === 'seller' && Number(order.seller_id) !== me.id) fail(403, 'This order belongs to another seller.');
  if (!d.ORDER_STATUSES.has(status)) fail(400, 'That order status is not supported.');
  if (status !== order.status) {
    const allowed = d.TRANSITIONS[order.status] || [];
    if (me.role !== 'admin' && !allowed.includes(status)) {
      fail(409, `A "${order.status}" order cannot move to "${status}".`);
    }
    await d.setOrderStatus(order, status, me.id);
    if (me.role === 'admin') await d.audit(me.id, 'order.status', `${order.id}: ${order.status} -> ${status}`);
  }
  send(res, 200, { order: await d.orderDto(await d.findOrder(id)) });
}

// ---------- admin ----------
async function createSeller(req, res) {
  const me = await requireAuth(req);
  allow(me, ['admin']);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const email = u.text(body.email, 254).toLowerCase();
  const name = u.text(body.name, 80);
  if (!u.validEmail(email) || !u.validPassword(body.password) || !name) {
    fail(400, 'Provide a valid email, display name, and password of at least 12 characters (maximum 72 UTF-8 bytes).');
  }
  const id = await d.createUser(email, await bcrypt.hash(body.password, 12), 'seller', name);
  await d.audit(me.id, 'seller.create', `user:${id}`);
  send(res, 201, { user: d.publicUser(await d.findUser(id)) });
}

async function createAdmin(req, res) {
  const me = await requireAuth(req);
  allow(me, ['admin']);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const email = u.text(body.email, 254).toLowerCase();
  const name = u.text(body.name, 80);
  if (!u.validEmail(email) || !u.validPassword(body.password) || !name) {
    fail(400, 'Provide a valid email, display name, and password of at least 12 characters (maximum 72 UTF-8 bytes).');
  }
  const id = await d.createUser(email, await bcrypt.hash(body.password, 12), 'admin', name);
  await d.audit(me.id, 'admin.create', `user:${id}`);
  send(res, 201, { user: d.publicUser(await d.findUser(id)) });
}

async function resetPassword(req, res, id) {
  const me = await requireAuth(req);
  allow(me, ['admin']);
  if (!(await d.findUser(id))) fail(404, 'Account not found.');
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  if (!u.validPassword(body.password)) fail(400, 'Use a password with at least 12 characters and no more than 72 UTF-8 bytes.');
  await run('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?',
    [await bcrypt.hash(body.password, 12), id]);
  await d.audit(me.id, 'user.password_reset', `user:${id}`);
  send(res, 200, { ok: true });
}

// ---------- notifications ----------
async function listNotifications(req, res) {
  const me = await requireAuth(req);
  const rows = await run('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', [me.id]);
  const unread = await run('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL', [me.id]);
  send(res, 200, {
    unread: Number(unread[0].c),
    items: rows.map((n) => ({ id: Number(n.id), body: n.body, link: n.link, read: n.read_at !== null, date: d.iso(n.created_at) })),
  });
}

async function clearNotifications(req, res) {
  const me = await requireAuth(req);
  await run('DELETE FROM notifications WHERE user_id = ?', [me.id]);
  send(res, 200, { ok: true });
}

async function readAllNotifications(req, res) {
  const me = await requireAuth(req);
  await run('UPDATE notifications SET read_at = now() WHERE user_id = ? AND read_at IS NULL', [me.id]);
  send(res, 200, { ok: true });
}

// ---------- messages ----------
async function messageThreads(req, res) {
  const me = await requireAuth(req);
  const rows = await run(
    `SELECT CASE WHEN sender_id = ? THEN recipient_id ELSE sender_id END AS partner,
            MAX(id) AS last_id,
            SUM(CASE WHEN recipient_id = ? AND read_at IS NULL THEN 1 ELSE 0 END) AS unread
     FROM messages WHERE sender_id = ? OR recipient_id = ?
     GROUP BY partner ORDER BY last_id DESC LIMIT 50`,
    [me.id, me.id, me.id, me.id],
  );
  const threads = [];
  for (const row of rows) {
    const partner = await d.findUser(row.partner);
    const last = await run('SELECT body FROM messages WHERE id = ?', [row.last_id]);
    threads.push({
      userId: Number(row.partner),
      name: partner ? partner.display_name : 'Account',
      role: partner ? partner.role : '',
      avatar: partner ? (partner.avatar_data || '') : '',
      lastSeenAt: partner ? d.iso(partner.last_seen_at) : null,
      online: Boolean(partner?.is_online && partner.last_seen_at && Date.now() - new Date(partner.last_seen_at).getTime() < 120000),
      lastBody: last.length ? Array.from(last[0].body).slice(0, 80).join('') : '',
      unread: Number(row.unread),
    });
  }
  const contacts = (await d.contactsFor(me)).map((c) => ({ id: Number(c.id), name: c.name, role: c.role, avatar: c.avatar || '', lastSeenAt: d.iso(c.last_seen_at), online: Boolean(c.is_online && c.last_seen_at && Date.now() - new Date(c.last_seen_at).getTime() < 120000) }));
  send(res, 200, { threads, contacts });
}

async function messageThread(req, res, other) {
  const me = await requireAuth(req);
  if (!(await d.canMessage(me.id, other))) fail(404, 'Conversation not found.');
  const partner = await d.findUser(other);
  const rows = (await run(
    'SELECT * FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?) ORDER BY id DESC LIMIT 100',
    [me.id, other, other, me.id],
  )).reverse();
  await run('UPDATE messages SET read_at = now() WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL', [me.id, other]);
  // Keep the message notification badge in sync with the conversation's read state.
  await run('UPDATE notifications SET read_at = now() WHERE user_id = ? AND link = ? AND read_at IS NULL', [me.id, `messages:${other}`]);
  send(res, 200, {
    partner: { id: other, name: partner.display_name, role: partner.role, avatar: partner.avatar_data || '', lastSeenAt: d.iso(partner.last_seen_at), online: Boolean(partner.is_online && partner.last_seen_at && Date.now() - new Date(partner.last_seen_at).getTime() < 120000) },
    messages: rows.map((r) => { const mine = Number(r.sender_id) === me.id; return { id: Number(r.id), body: r.body, date: d.iso(r.created_at), mine, avatar: mine ? (me.avatar || '') : (partner.avatar_data || '') }; }),
  });
}

async function sendMessage(req, res) {
  const me = await requireAuth(req);
  // Limit: 30 messages per minute per person.
  const bucket = `messages:${me.id}`;
  await d.rateLimit(bucket, 30, 60);
  const body = await readBody(req, 200 * 1024);
  const recipient = u.safeInt(body.recipientId) ?? 0;
  const text = u.text(body.body, 130000);
  if (!(await d.canMessage(me.id, recipient))) fail(403, 'You can message sellers you have ordered from, and admins.');
  if (!text) fail(400, 'Write a message before sending.');
  if (text.startsWith('KH_IMAGE:')) {
    const imageData = text.slice('KH_IMAGE:'.length).split('\n', 1)[0];
    u.parseImages([imageData]);
  }
  const rows = await run('INSERT INTO messages (sender_id, recipient_id, body) VALUES (?,?,?) RETURNING id', [me.id, recipient, text]);
  await d.addNotification(recipient, `New message from ${me.name}.`, `messages:${me.id}`);
  send(res, 201, { message: { id: Number(rows[0].id) } });
}

module.exports = {
  me, register, login, logout, updateAccount, changePassword,
  listListings, createListing, updateListing, deleteListing,
  listOrders, createOrder, cancelOrder, updateOrderStatus,
  createSeller, createAdmin, resetPassword,
  listNotifications, readAllNotifications, clearNotifications,
  messageThreads, messageThread, sendMessage,
};

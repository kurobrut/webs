// Single serverless entry point for every /api/... request on Vercel.
const { ensureSchema } = require('../lib/db');
const { HttpError, send, enforceWriteHeaders } = require('../lib/util');
const h = require('../lib/handlers');

const routes = [
  ['GET', /^\/auth\/me$/, h.me],
  ['POST', /^\/auth\/register$/, h.register],
  ['POST', /^\/auth\/login$/, h.login],
  ['POST', /^\/auth\/logout$/, h.logout],
  ['PATCH', /^\/account\/me$/, h.updateAccount],
  ['PATCH', /^\/account\/password$/, h.changePassword],
  ['GET', /^\/listings$/, h.listListings],
  ['POST', /^\/listings$/, h.createListing],
  ['PATCH', /^\/listings\/(\d{1,10})$/, (req, res, m) => h.updateListing(req, res, Number(m[1]))],
  ['DELETE', /^\/listings\/(\d{1,10})$/, (req, res, m) => h.deleteListing(req, res, Number(m[1]))],
  ['GET', /^\/orders$/, h.listOrders],
  ['POST', /^\/orders$/, h.createOrder],
  ['POST', /^\/orders\/([A-Za-z0-9-]{1,40})\/cancel$/, (req, res, m) => h.cancelOrder(req, res, m[1])],
  ['PATCH', /^\/orders\/([A-Za-z0-9-]{1,40})\/status$/, (req, res, m) => h.updateOrderStatus(req, res, m[1])],
  ['POST', /^\/admin\/sellers$/, h.createSeller],
  ['POST', /^\/admin\/users\/(\d{1,10})\/password$/, (req, res, m) => h.resetPassword(req, res, Number(m[1]))],
  ['GET', /^\/notifications$/, h.listNotifications],
  ['POST', /^\/notifications\/read-all$/, h.readAllNotifications],
  ['GET', /^\/messages\/threads$/, h.messageThreads],
  ['GET', /^\/messages\/with\/(\d{1,10})$/, (req, res, m) => h.messageThread(req, res, Number(m[1]))],
  ['POST', /^\/messages$/, h.sendMessage],
];

module.exports = async function handler(req, res) {
  try {
    enforceWriteHeaders(req);
    await ensureSchema();
    const slug = req.query && req.query.slug;
    const parts = Array.isArray(slug) ? slug : slug ? [slug] : [];
    const route = `/${parts.join('/')}`;
    for (const [method, pattern, fn] of routes) {
      if (method !== req.method) continue;
      const match = pattern.exec(route);
      if (!match) continue;
      await fn(req, res, match);
      return;
    }
    send(res, 404, { error: 'Not found.' });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error('Petal API error:', err);
    send(res, 500, { error: 'The server could not complete that request.' });
  }
};

const { ensureSchema } = require('./db');
const { HttpError, send, enforceWriteHeaders } = require('./util');
const h = require('./handlers');
const f = require('./feature-handlers');
const routes = [
['GET', /^\/auth\/me$/, h.me], ['POST', /^\/auth\/register$/, h.register],
['POST', /^\/auth\/login$/, h.login], ['POST', /^\/auth\/logout$/, h.logout],
['PATCH', /^\/account\/me$/, h.updateAccount], ['PATCH', /^\/account\/password$/, h.changePassword],
['GET', /^\/listings$/, h.listListings], ['POST', /^\/listings$/, h.createListing],
['PATCH', /^\/listings\/(\d{1,10})$/, (q,s,m)=>h.updateListing(q,s,Number(m[1]))],
['DELETE', /^\/listings\/(\d{1,10})$/, (q,s,m)=>h.deleteListing(q,s,Number(m[1]))],
['GET', /^\/orders$/, h.listOrders], ['POST', /^\/orders$/, h.createOrder],
['POST', /^\/orders\/([A-Za-z0-9-]{1,40})\/cancel$/, (q,s,m)=>h.cancelOrder(q,s,m[1])],
['PATCH', /^\/orders\/([A-Za-z0-9-]{1,40})\/status$/, (q,s,m)=>h.updateOrderStatus(q,s,m[1])],
['POST', /^\/admin\/sellers$/, h.createSeller], ['POST', /^\/admin\/admins$/, h.createAdmin],
['POST', /^\/admin\/users\/(\d{1,10})\/password$/, (q,s,m)=>h.resetPassword(q,s,Number(m[1]))],
['GET', /^\/notifications$/, h.listNotifications], ['POST', /^\/notifications\/read-all$/, h.readAllNotifications], ['POST', /^\/notifications\/clear-all$/, h.clearNotifications],
['GET', /^\/messages\/threads$/, h.messageThreads],
['GET', /^\/messages\/with\/(\d{1,10})$/, (q,s,m)=>h.messageThread(q,s,Number(m[1]))],
['POST', /^\/messages$/, h.sendMessage],
['POST', /^\/presence\/heartbeat$/, f.heartbeat],
['GET', /^\/shop-status$/, f.shopStatus],
['PATCH', /^\/admin\/shop-status$/, f.updateShopStatus],
['GET', /^\/wishlist$/, f.wishlist], ['POST', /^\/wishlist$/, f.addWishlist],
['DELETE', /^\/wishlist\/(\d{1,10})$/, (q,s,m)=>f.removeWishlist(q,s,Number(m[1]))],
['GET', /^\/announcements$/, f.announcements],
['GET', /^\/admin\/announcements$/, f.adminAnnouncements],
['POST', /^\/admin\/announcements$/, f.createAnnouncement],
['PATCH', /^\/admin\/announcements\/(\d{1,10})$/, (q,s,m)=>f.updateAnnouncement(q,s,Number(m[1]))],
['DELETE', /^\/admin\/announcements\/(\d{1,10})$/, (q,s,m)=>f.deleteAnnouncement(q,s,Number(m[1]))],
['GET', /^\/reviews$/, f.reviews], ['POST', /^\/reviews$/, f.createReview],
['POST', /^\/custom-requests$/, f.createCustomRequest],
['GET', /^\/admin\/overview$/, f.adminOverview],
['PATCH', /^\/admin\/reviews\/(\d{1,10})$/, (q,s,m)=>f.moderateReview(q,s,Number(m[1]))],
['DELETE', /^\/admin\/reviews\/(\d{1,10})$/, (q,s,m)=>f.deleteReview(q,s,Number(m[1]))]
];
module.exports = async function handler(req,res) {
 try {
  const slug=req.query&&req.query.slug; const parts=Array.isArray(slug)?slug:slug?[slug]:[];
  const route='/'+parts.join('/');
  if (req.method === 'GET' && route === '/health') {
   return send(res,200,{
    ok:true,
    service:'kalista-houses-api',
    databaseConfigured:Boolean(process.env.DATABASE_URL),
    sessionConfigured:typeof process.env.SESSION_SECRET==='string'&&process.env.SESSION_SECRET.length>=32
   });
  }
  enforceWriteHeaders(req); await ensureSchema();
  for(const [method,pattern,fn] of routes){if(method!==req.method)continue;const match=pattern.exec(route);if(!match)continue;await fn(req,res,match);return;}
  send(res,404,{error:'Not found.'});
 } catch(err) {
  if(err instanceof HttpError)return send(res,err.status,{error:err.message});
  console.error('Kalista Houses API error:',err);send(res,500,{error:'The server could not complete that request.'});
 }
};

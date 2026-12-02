// Additive marketplace features. Existing account, listing and order records are untouched.
const { run } = require('./db');
const d = require('./domain');
const u = require('./util');
const { fail, send, readBody } = u;

async function user(req) {
  const payload = u.verify(u.readCookie(req, 'petal.sid'));
  if (!payload) fail(401, 'Sign in to continue.');
  const row = await d.findUser(payload.id);
  if (!row || Number(row.session_version) !== payload.sv) fail(401, 'Sign in to continue.');
  return d.publicUser(row);
}
function admin(me) { if (me.role !== 'admin') fail(403, 'Administrator access required.'); }
function buyer(me) { if (me.role !== 'buyer') fail(403, 'A customer account is required.'); }

async function heartbeat(req, res) {
  const me = await user(req);
  const rows = await run('UPDATE users SET last_seen_at = now(), is_online = true WHERE id = ? RETURNING last_seen_at', [me.id]);
  send(res, 200, { online: true, lastSeenAt: d.iso(rows[0]?.last_seen_at) });
}

async function shopStatus(req, res) {
  const rows = await run('SELECT status,message,updated_at FROM shop_settings WHERE id = 1');
  const row = rows[0] || { status: 'open', message: '', updated_at: null };
  send(res, 200, { shop: { status: row.status, message: row.message || '', updatedAt: d.iso(row.updated_at) } });
}

async function updateShopStatus(req, res) {
  const me = await user(req); admin(me);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const status = u.text(body.status, 12);
  const message = u.text(body.message, 240);
  if (!['open','busy','closed'].includes(status)) fail(400, 'Choose Open, Busy or Closed.');
  const rows = await run(
    `INSERT INTO shop_settings (id,status,message,updated_at) VALUES (1,?,?,now())
     ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,message=EXCLUDED.message,updated_at=now()
     RETURNING status,message,updated_at`,
    [status, message],
  );
  await d.audit(me.id, 'shop.status.update', status + (message ? ': ' + message : ''));
  const row = rows[0];
  send(res, 200, { shop: { status: row.status, message: row.message || '', updatedAt: d.iso(row.updated_at) } });
}

async function wishlist(req, res) {
  const me = await user(req); buyer(me);
  const rows = await run('SELECT listing_id FROM wishlists WHERE user_id = ? ORDER BY created_at DESC', [me.id]);
  send(res, 200, { listingIds: rows.map(r => Number(r.listing_id)) });
}
async function addWishlist(req, res) {
  const me = await user(req); buyer(me);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const id = u.safeInt(body.listingId);
  if (!id || id < 1 || !(await d.findListing(id))) fail(404, 'House listing not found.');
  await run('INSERT INTO wishlists (user_id, listing_id) VALUES (?,?) ON CONFLICT (user_id, listing_id) DO NOTHING', [me.id, id]);
  send(res, 201, { ok: true });
}
async function removeWishlist(req, res, id) {
  const me = await user(req); buyer(me);
  await run('DELETE FROM wishlists WHERE user_id = ? AND listing_id = ?', [me.id, id]);
  send(res, 200, { ok: true });
}
async function reviews(req, res) {
  const rows = await run("SELECT r.id, r.rating, r.body, r.created_at, u.display_name FROM reviews r JOIN users u ON u.id=r.buyer_id JOIN orders o ON o.id=r.order_id WHERE r.status<>'rejected' AND o.status='Completed' ORDER BY r.created_at DESC LIMIT 100");
  send(res, 200, { reviews: rows.map(r => ({ id:Number(r.id), rating:Number(r.rating), body:r.body, date:d.iso(r.created_at), name:r.display_name })) });
}
async function createReview(req, res) {
  const me = await user(req); buyer(me);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const orderId = u.text(body.orderId, 40);
  const listingId = u.safeInt(body.listingId);
  const rating = u.safeInt(body.rating) || 5;
  const reviewText = u.text(body.body, 1200);
  if (!orderId || !listingId || listingId < 1 || rating < 1 || rating > 5 || !reviewText) fail(400, 'Provide a completed order, house and vouch message.');
  const eligible = await run(
    "SELECT 1 FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=? AND o.buyer_id=? AND o.status='Completed' AND i.listing_id=? LIMIT 1",
    [orderId, me.id, listingId]);
  if (!eligible.length) fail(403, 'Vouches are available only after your order is marked Completed.');
  try {
    const rows = await run("INSERT INTO reviews (order_id,buyer_id,listing_id,rating,body,status,moderated_at) VALUES (?,?,?,?,?,'approved',now()) RETURNING id",
      [orderId, me.id, listingId, rating, reviewText]);
    send(res, 201, { id:Number(rows[0].id), status:'approved', published:true });
  } catch (err) {
    if (err.code === '23505') fail(409, 'A vouch has already been submitted for this order and house.');
    throw err;
  }
}
async function createCustomRequest(req, res) {
  const me = await user(req); buyer(me);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const type = u.text(body.type, 60), theme = u.text(body.theme, 100);
  const budget = u.safeInt(body.budget), description = u.text(body.description, 2000);
  const contactMethod = u.text(body.contactMethod, 80);
  if (!type || !theme || !budget || budget < 1 || budget > 100000000 || !description || !contactMethod) fail(400, 'Complete the house type, theme, PHP budget, description and contact preference.');
  const rows = await run(
    "INSERT INTO custom_house_requests (buyer_id,house_type,theme,budget,description,contact_method) VALUES (?,?,?,?,?,?) RETURNING id,created_at",
    [me.id,type,theme,budget,description,contactMethod]);
  await d.audit(me.id, 'custom_request.create', 'request:'+rows[0].id);
  await d.addNotification(me.id, 'Your custom house request has been received.', 'custom-requests');
  const admins = await run("SELECT id FROM users WHERE role='admin'");
  await Promise.all(admins.map(a => d.addNotification(Number(a.id), 'A new custom house request was submitted.', 'admin')));
  send(res, 201, { request:{ id:Number(rows[0].id), createdAt:d.iso(rows[0].created_at), status:'new' } });
}
async function adminOverview(req, res) {
  const me = await user(req); admin(me);
  const queries = [
    "SELECT COUNT(*)::int AS count FROM users",
    "SELECT COUNT(*)::int AS count FROM users WHERE role='seller'",
    "SELECT COUNT(*)::int AS count FROM listings",
    "SELECT COUNT(*)::int AS count FROM orders",
    "SELECT COUNT(*)::int AS count FROM orders WHERE status IN ('Pending seller response','Accepted','Awaiting payment','Payment confirmed','Handoff scheduled')",
    "SELECT COUNT(*)::int AS count FROM orders WHERE status IN ('Delivered','Completed')",
    "SELECT COUNT(*)::int AS count FROM wishlists",
    "SELECT COUNT(*)::int AS count FROM reviews r JOIN orders o ON o.id=r.order_id WHERE r.status='approved' AND o.status='Completed'",
    "SELECT COALESCE(SUM(total),0)::bigint AS revenue FROM orders WHERE status='Completed'",
    "SELECT i.house_name, SUM(i.quantity)::int AS sold FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status='Completed' GROUP BY i.house_name ORDER BY sold DESC LIMIT 1",
    "SELECT id,action,detail,created_at FROM audit_log ORDER BY id DESC LIMIT 30",
    "SELECT r.id,r.house_type,r.theme,r.budget,r.description,r.contact_method,r.created_at,u.id AS buyer_id,u.display_name,u.email FROM custom_house_requests r JOIN users u ON u.id=r.buyer_id ORDER BY r.id DESC LIMIT 50",
    "SELECT r.id,r.order_id,r.listing_id,r.rating,r.body,r.status,r.created_at FROM reviews r JOIN orders o ON o.id=r.order_id WHERE o.status='Completed' ORDER BY r.id DESC LIMIT 50"
  ];
  const rows = await Promise.all(queries.map(q=>run(q)));
  const counts = rows.slice(0,8).map(x=>Number(x[0].count));
  const revenue = Number(rows[8]?.[0]?.revenue || 0);
  const bestSelling = rows[9]?.[0] ? { name: rows[9][0].house_name, sold: Number(rows[9][0].sold) } : null;
  send(res,200,{stats:{users:counts[0],sellers:counts[1],listings:counts[2],orders:counts[3],pending:counts[4],completed:counts[5],wishlist:counts[6],vouches:counts[7],revenue},
    bestSelling,
    activity:rows[10].map(r=>({id:Number(r.id),action:r.action,detail:r.detail,date:d.iso(r.created_at)})),
    customRequests:rows[11].map(r=>({id:Number(r.id),type:r.house_type,theme:r.theme,budget:Number(r.budget),description:r.description,contactMethod:r.contact_method,date:d.iso(r.created_at),buyerId:Number(r.buyer_id),buyer:r.display_name,email:r.email})),
    reviews:rows[12].map(r=>({id:Number(r.id),orderId:r.order_id,listingId:Number(r.listing_id),rating:Number(r.rating),body:r.body,status:r.status,date:d.iso(r.created_at)}))});
}
async function deleteReview(req,res,id) {
  const me=await user(req); admin(me);
  const rows=await run("DELETE FROM reviews WHERE id=? RETURNING id",[id]);
  if(!rows.length) fail(404,"Vouch not found.");
  await d.audit(me.id,"vouch.delete","vouch:"+id);
  send(res,200,{ok:true});
}
async function moderateReview(req,res,id) {
  const me=await user(req); admin(me);
  const body=await readBody(req,u.JSON_LIMIT_DEFAULT);
  const status=u.text(body.status,20);
  if(!['approved','rejected'].includes(status)) fail(400,'Choose approved or rejected.');
  const rows=await run('UPDATE reviews SET status=?,moderated_by=?,moderated_at=now() WHERE id=? RETURNING id',[status,me.id,id]);
  if(!rows.length) fail(404,'Review not found.');
  await d.audit(me.id,'vouch.moderate','vouch:'+id+':'+status);
  send(res,200,{ok:true,status});
}

function announcementRecord(r) {
  return {id:Number(r.id),title:r.title,category:r.category,body:r.body,pinned:!!r.pinned,published:!!r.published,date:d.iso(r.created_at),updatedAt:d.iso(r.updated_at),author:r.author_name||"Kalista Houses"};
}
async function announcements(req,res) {
  const rows=await run("SELECT a.id,a.title,a.category,a.body,a.pinned,a.published,a.created_at,a.updated_at,u.display_name AS author_name FROM announcements a LEFT JOIN users u ON u.id=a.author_id WHERE a.published=true ORDER BY a.pinned DESC,a.created_at DESC LIMIT 100");
  send(res,200,{announcements:rows.map(announcementRecord)});
}
async function adminAnnouncements(req,res) {
  const me=await user(req);admin(me);
  const rows=await run("SELECT a.id,a.title,a.category,a.body,a.pinned,a.published,a.created_at,a.updated_at,u.display_name AS author_name FROM announcements a LEFT JOIN users u ON u.id=a.author_id ORDER BY a.created_at DESC LIMIT 200");
  send(res,200,{announcements:rows.map(announcementRecord)});
}
async function createAnnouncement(req,res) {
  const me=await user(req);admin(me);
  const body=await readBody(req,u.JSON_LIMIT_DEFAULT);
  const title=u.text(body.title,140),category=u.text(body.category,30)||"Update",content=u.text(body.body,6000);
  if(!title||!content)fail(400,"Enter an announcement title and message.");
  const rows=await run("INSERT INTO announcements (author_id,title,category,body,pinned,published) VALUES (?,?,?,?,?,?) RETURNING id,title,category,body,pinned,published,created_at,updated_at",
    [me.id,title,category,content,body.pinned===true,body.published!==false]);
  await d.audit(me.id,"announcement.create","announcement:"+rows[0].id);
  send(res,201,{announcement:announcementRecord(rows[0])});
}
async function updateAnnouncement(req,res,id) {
  const me=await user(req);admin(me);
  const body=await readBody(req,u.JSON_LIMIT_DEFAULT);
  const existing=await run("SELECT id,title,category,body,pinned,published,created_at,updated_at FROM announcements WHERE id=?",[id]);
  if(!existing.length)fail(404,"Announcement not found.");
  const old=existing[0];
  const title=body.title===undefined?old.title:u.text(body.title,140);
  const category=body.category===undefined?old.category:(u.text(body.category,30)||"Update");
  const content=body.body===undefined?old.body:u.text(body.body,6000);
  if(!title||!content)fail(400,"Enter an announcement title and message.");
  const pinned=body.pinned===undefined?old.pinned:body.pinned===true;
  const published=body.published===undefined?old.published:body.published===true;
  const rows=await run("UPDATE announcements SET title=?,category=?,body=?,pinned=?,published=?,updated_at=now() WHERE id=? RETURNING id,title,category,body,pinned,published,created_at,updated_at",
    [title,category,content,pinned,published,id]);
  await d.audit(me.id,"announcement.update","announcement:"+id);
  send(res,200,{announcement:announcementRecord(rows[0])});
}
async function deleteAnnouncement(req,res,id) {
  const me=await user(req);admin(me);
  const rows=await run("DELETE FROM announcements WHERE id=? RETURNING id",[id]);
  if(!rows.length)fail(404,"Announcement not found.");
  await d.audit(me.id,"announcement.delete","announcement:"+id);
  send(res,200,{ok:true});
}

module.exports={wishlist,addWishlist,removeWishlist,reviews,createReview,createCustomRequest,adminOverview,moderateReview,deleteReview,announcements,adminAnnouncements,createAnnouncement,updateAnnouncement,deleteAnnouncement,heartbeat,shopStatus,updateShopStatus};

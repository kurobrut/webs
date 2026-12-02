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
  const listingId = u.safeInt(req.query && req.query.listingId);
  if (!listingId || listingId < 1) fail(400, 'A valid listingId is required.');
  const rows = await run(
    "SELECT r.id, r.rating, r.body, r.created_at, u.display_name FROM reviews r JOIN users u ON u.id=r.buyer_id WHERE r.listing_id=? AND r.status='approved' ORDER BY r.created_at DESC LIMIT 50",
    [listingId]);
  send(res, 200, { reviews: rows.map(r => ({ id:Number(r.id), rating:Number(r.rating), body:r.body, date:d.iso(r.created_at), name:r.display_name })) });
}
async function createReview(req, res) {
  const me = await user(req); buyer(me);
  const body = await readBody(req, u.JSON_LIMIT_DEFAULT);
  const orderId = u.text(body.orderId, 40);
  const listingId = u.safeInt(body.listingId);
  const rating = u.safeInt(body.rating);
  const reviewText = u.text(body.body, 1200);
  if (!orderId || !listingId || listingId < 1 || !rating || rating < 1 || rating > 5 || !reviewText) fail(400, 'Provide an order, listing, 1–5 star rating, and review.');
  const eligible = await run(
    "SELECT 1 FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=? AND o.buyer_id=? AND o.status IN ('Delivered','Completed') AND i.listing_id=? LIMIT 1",
    [orderId, me.id, listingId]);
  if (!eligible.length) fail(403, 'Reviews are available only for houses in your delivered or completed orders.');
  try {
    const rows = await run("INSERT INTO reviews (order_id,buyer_id,listing_id,rating,body,status) VALUES (?,?,?,?,?,'pending') RETURNING id",
      [orderId, me.id, listingId, rating, reviewText]);
    send(res, 201, { id:Number(rows[0].id), status:'pending' });
  } catch (err) {
    if (err.code === '23505') fail(409, 'A review has already been submitted for this order and house.');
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
    "SELECT COUNT(*)::int AS count FROM reviews WHERE status='approved'",
    "SELECT id,action,detail,created_at FROM audit_log ORDER BY id DESC LIMIT 30",
    "SELECT r.id,r.house_type,r.theme,r.budget,r.description,r.contact_method,r.created_at,u.id AS buyer_id,u.display_name,u.email FROM custom_house_requests r JOIN users u ON u.id=r.buyer_id ORDER BY r.id DESC LIMIT 50",
    "SELECT r.id,r.order_id,r.listing_id,r.rating,r.body,r.status,r.created_at,u.display_name AS buyer_name,l.name AS listing_name FROM reviews r JOIN users u ON u.id=r.buyer_id LEFT JOIN listings l ON l.id=r.listing_id ORDER BY r.id DESC LIMIT 50"
  ];
  const rows = await Promise.all(queries.map(q=>run(q)));
  const counts = rows.slice(0,8).map(x=>Number(x[0].count));
  send(res,200,{stats:{users:counts[0],sellers:counts[1],listings:counts[2],orders:counts[3],pending:counts[4],completed:counts[5],wishlist:counts[6],vouches:counts[7]},
    activity:rows[8].map(r=>({id:Number(r.id),action:r.action,detail:r.detail,date:d.iso(r.created_at)})),
    customRequests:rows[9].map(r=>({id:Number(r.id),type:r.house_type,theme:r.theme,budget:Number(r.budget),description:r.description,contactMethod:r.contact_method,date:d.iso(r.created_at),buyerId:Number(r.buyer_id),buyer:r.display_name,email:r.email})),
    vouches:rows[10].map(r=>({id:Number(r.id),orderId:r.order_id,listingId:Number(r.listing_id),rating:Number(r.rating),body:r.body,status:r.status,date:d.iso(r.created_at),buyer:r.buyer_name,listingName:r.listing_name}))});
}
async function vouches(req,res) {
  const rows=await run("SELECT r.id,r.order_id,r.listing_id,r.body,r.created_at,u.display_name,l.name AS listing_name FROM reviews r JOIN users u ON u.id=r.buyer_id LEFT JOIN listings l ON l.id=r.listing_id WHERE r.status='approved' ORDER BY r.created_at DESC LIMIT 100");
  send(res,200,{vouches:rows.map(r=>({id:Number(r.id),orderId:r.order_id,listingId:Number(r.listing_id),listingName:r.listing_name,body:r.body,name:r.display_name,date:d.iso(r.created_at)}))});
}
async function createVouch(req,res) {
  const me=await user(req); buyer(me);
  const body=await readBody(req,u.JSON_LIMIT_DEFAULT);
  const orderId=u.text(body.orderId,40),listingId=u.safeInt(body.listingId),vouchText=u.text(body.body,1200);
  if(!orderId||!listingId||listingId<1||!vouchText)fail(400,'Provide a completed order, house listing and vouch.');
  const eligible=await run("SELECT 1 FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=? AND o.buyer_id=? AND o.status IN ('Delivered','Completed') AND i.listing_id=? LIMIT 1",[orderId,me.id,listingId]);
  if(!eligible.length)fail(403,'Vouches are available only for houses in your delivered or completed orders.');
  try{
    const rows=await run("INSERT INTO reviews (order_id,buyer_id,listing_id,rating,body,status) VALUES (?,?,?,5,?,'pending') RETURNING id",[orderId,me.id,listingId,vouchText]);
    await d.audit(me.id,'vouch.submit','vouch:'+rows[0].id);
    send(res,201,{id:Number(rows[0].id),status:'pending'});
  }catch(err){if(err.code==='23505')fail(409,'A vouch has already been submitted for this order and house.');throw err}
}
async function moderateVouch(req,res,id) {
  const me=await user(req); admin(me);
  const body=await readBody(req,u.JSON_LIMIT_DEFAULT),status=u.text(body.status,20);
  if(!['approved','rejected'].includes(status))fail(400,'Choose approved or rejected.');
  const rows=await run('UPDATE reviews SET status=?,moderated_by=?,moderated_at=now() WHERE id=? RETURNING id',[status,me.id,id]);
  if(!rows.length)fail(404,'Vouch not found.');
  await d.audit(me.id,'vouch.moderate','vouch:'+id+':'+status);
  send(res,200,{ok:true,status});
}
module.exports={wishlist,addWishlist,removeWishlist,reviews,createReview,vouches,createVouch,createCustomRequest,adminOverview,moderateVouch};

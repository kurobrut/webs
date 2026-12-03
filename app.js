
const seed=[];
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
let currentPage=1,showWishlistOnly=false;const HOUSES_PER_PAGE=6;
let listingsLoading=true,listingsLoadError=false;
let houses=load("kalista_houses",load("petal_houses",seed)),cart=load("petal_house_cart",[]),orders=[],account={name:"",roblox:"",contact:""},currentUser=null,authReady=false,authModeValue="login",filter="All",pendingImages=[],galleryHouse=null,galleryIndex=0,wishlistIds=new Set();
const $=id=>document.getElementById(id),money=n=>"₱"+Number(n).toLocaleString("en-PH",{minimumFractionDigits:2,maximumFractionDigits:2});
async function apiFetch(route,options={}){let response=await fetch(route,{credentials:"same-origin",headers:{"Content-Type":"application/json"},...options}),data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||`Request failed (${response.status})`);return data}
let shopState={status:"open",message:""};
function presenceText(online,lastSeenAt){
 if(online)return "Online now";
 if(!lastSeenAt)return "Last seen unavailable";
 const age=Math.max(0,Date.now()-new Date(lastSeenAt).getTime());
 if(!Number.isFinite(age))return "Last seen unavailable";
 if(age<60000)return "Last seen just now";
 if(age<3600000)return "Last seen "+Math.floor(age/60000)+"m ago";
 if(age<86400000)return "Last seen "+Math.floor(age/3600000)+"h ago";
 return "Last seen "+fmtDate(lastSeenAt);
}
function presenceMarkup(online,lastSeenAt){return '<small class="presence-label '+(online?"is-online":"")+'"><i></i>'+esc(presenceText(online,lastSeenAt))+'</small>'}
async function heartbeatPresence(){
 if(!currentUser||document.hidden)return;
 try{await apiFetch("/api/presence/heartbeat",{method:"POST",body:"{}"});const badge=$("profilePresence");if(badge){badge.classList.add("is-online");badge.innerHTML="<i></i>You are online"}}catch(e){}
}
function renderShopStatus(){
 const banner=$("shopStatusBanner");if(!banner)return;
 const status=shopState.status||"open";
 const labels={open:"Shop is open · accepting orders",busy:"Shop is busy · limited availability",closed:"Shop is closed · not accepting orders"};
 const detail=shopState.message||({open:"You can place an order anytime.",busy:"Orders may take longer than usual.",closed:"Please check back later."}[status]);
 banner.className="shop-status-banner status-"+status;
 banner.innerHTML='<span class="shop-status-dot"></span><strong>'+labels[status]+'</strong><span>'+esc(detail)+'</span>';
}
async function loadShopStatus(adminMode=false){
 try{const data=await apiFetch("/api/shop-status");shopState=data.shop||shopState;renderShopStatus();
  if(adminMode&&currentUser?.role==="admin"){if(document.activeElement!==$("adminShopStatus"))$("adminShopStatus").value=shopState.status;if(document.activeElement!==$("adminShopMessage"))$("adminShopMessage").value=shopState.message||""}
 }catch(e){}
}
async function saveShopStatus(){
 const message=$("adminShopStatusMessage");if(!currentUser||currentUser.role!=="admin")return;
 message.textContent="Saving shop status…";
 try{const data=await apiFetch("/api/admin/shop-status",{method:"PATCH",body:JSON.stringify({status:$("adminShopStatus").value,message:$("adminShopMessage").value.trim()})});shopState=data.shop;renderShopStatus();message.textContent="Shop status updated ♡";toast("Shop status updated")}
 catch(e){message.textContent=e.message}
}
setInterval(()=>{if(currentUser)heartbeatPresence();loadShopStatus(currentUser?.role==="admin")},45000);
function renderAuth(){let signedIn=!!currentUser;$("authLoading")?.classList.toggle("hidden",authReady);$("authPanel").classList.toggle("hidden",!authReady||signedIn);$("profilePanel").classList.toggle("hidden",!authReady||!signedIn);$("authNameWrap").classList.toggle("hidden",authModeValue!=="register");$("authSubmit").textContent=authModeValue==="register"?"Create account":"Sign in";$("authSwitch").textContent=authModeValue==="register"?"I already have an account":"Create buyer account";$("guestNav")?.classList.toggle("hidden",!authReady||signedIn);$("memberNav")?.classList.toggle("hidden",!authReady||!signedIn);if(signedIn){renderProfileAvatar();if($("profilePresence"))$("profilePresence").innerHTML="<i></i>You are online";$("accountIdentity").textContent=`${currentUser.name||currentUser.email} · ${currentUser.role}`;$("custName").value=currentUser.name||"";$("profileEmail").value=currentUser.email||"";$("roblox").value=currentUser.roblox||"";$("contact").value=currentUser.contact||""}applyRoleNav()}
function openAuth(mode){authModeValue=mode==="register"?"register":"login";renderAuth();navigate("account");$("authEmail").focus()}
function toggleAuthMode(){authModeValue=authModeValue==="login"?"register":"login";$("authMessage").textContent="";renderAuth()}
async function submitAuth(){let email=$("authEmail").value.trim(),password=$("authPassword").value,name=$("authName").value.trim();$("authMessage").textContent="Connecting…";try{let result=await apiFetch(authModeValue==="register"?"/api/auth/register":"/api/auth/login",{method:"POST",body:JSON.stringify({email,password,name})});currentUser=result.user;heartbeatPresence();account={name:currentUser.name||"",roblox:currentUser.roblox||"",contact:currentUser.contact||""};await loadWishlist();$("authPassword").value="";$("authMessage").textContent="";renderAuth();await loadServerOrders();toast(authModeValue==="register"?"Account created ♡":"Welcome back ♡");if(currentUser.role==="admin")navigate("admin");else if(currentUser.role==="seller")navigate("seller")}catch(e){$("authMessage").textContent=e.message}}
async function logout(){try{await apiFetch("/api/auth/logout",{method:"POST",body:"{}"})}catch(e){}currentUser=null;orders=[];wishlistIds.clear();renderAuth();renderOrders();toast("Signed out");navigate("shop")}
async function loadServerOrders(quiet=false){if(!currentUser){orders=[];return}try{let data=await apiFetch("/api/orders");orders=data.orders||[];if($("sellerView")&&!$("sellerView").classList.contains("hidden"))renderSeller();if($("ordersView")&&!$("ordersView").classList.contains("hidden"))renderOrders();if($("adminView")&&!$("adminView").classList.contains("hidden"))renderAdmin()}catch(e){if(!quiet)toast(e.message)}}
let orderPollBusy=false;
async function pollOrderUpdates(){if(!currentUser||document.hidden||orderPollBusy)return;orderPollBusy=true;try{await loadServerOrders(true)}finally{orderPollBusy=false}}
setInterval(pollOrderUpdates,12000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden){pollOrderUpdates();heartbeatPresence();loadShopStatus(currentUser?.role==="admin")}});
window.addEventListener("focus",()=>{pollOrderUpdates();heartbeatPresence();loadShopStatus(currentUser?.role==="admin")});
async function initBackend(){authReady=false;$("authLoading")?.classList.remove("hidden");renderAuth();const authTask=(async()=>{try{const auth=await apiFetch("/api/auth/me");currentUser=auth.user;if(currentUser){account={name:currentUser.name||"",roblox:currentUser.roblox||"",contact:currentUser.contact||""}}}catch(e){currentUser=null;$("authMessage").textContent="Account services are temporarily unavailable. Please try again later or contact the site administrator."}finally{authReady=true;renderAuth()}if(currentUser){heartbeatPresence();loadWishlist().catch(()=>{});loadServerOrders().catch(()=>{})}})();loadShopStatus();const listingsTask=(async()=>{try{const data=await apiFetch("/api/listings");if(!Array.isArray(data.listings))throw new Error("Invalid listings response");houses=data.listings;listingsLoadError=false;try{localStorage.setItem("kalista_houses",JSON.stringify(houses))}catch(e){}renderFilters()}catch(e){listingsLoadError=true;if(!houses.length)toast("House listings are temporarily unavailable. Please try again shortly.")}finally{listingsLoading=false;renderHouses()}})();await Promise.allSettled([authTask,listingsTask])}
function save(){localStorage.setItem("petal_house_cart",JSON.stringify(cart))}
let placingOrder=false,orderKey=null;
const fmtDate=s=>{try{return new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(new Date(s))}catch{return String(s??"")}};
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function toast(t){$("toast").textContent=t;$("toast").classList.remove("hidden");setTimeout(()=>$("toast").classList.add("hidden"),2300)}

let pendingSiteConfirm=null;
function showSiteConfirm({title="Are you sure?",message="This action cannot be undone.",confirmText="Confirm",danger=true,onConfirm}){
 pendingSiteConfirm=onConfirm;
 const root=$("siteConfirm");
 if(!root)return;
 root.innerHTML=`<div class="site-confirm-backdrop" onclick="if(event.target===this)closeSiteConfirm()"><section class="site-confirm-card" role="dialog" aria-modal="true" aria-labelledby="siteConfirmTitle" aria-describedby="siteConfirmMessage"><div class="site-confirm-icon">${danger?"♡":"✦"}</div><div class="eyebrow">KALISTA HOUSES</div><h2 id="siteConfirmTitle">${esc(title)}</h2><p id="siteConfirmMessage">${esc(message)}</p><div class="site-confirm-actions"><button class="softbtn" type="button" onclick="closeSiteConfirm()">Cancel</button><button class="btn site-confirm-danger" type="button" onclick="runSiteConfirm()">${esc(confirmText)}</button></div></section></div>`;
 root.classList.remove("hidden");
 root.querySelector(".site-confirm-card")?.focus();
}
function closeSiteConfirm(){const root=$("siteConfirm");if(root){root.classList.add("hidden");root.innerHTML=""}pendingSiteConfirm=null}
async function runSiteConfirm(){const action=pendingSiteConfirm;closeSiteConfirm();if(typeof action==="function")await action()}

const routePaths={shop:"/",announcements:"/announcements",vouches:"/vouches",cart:"/cart",orders:"/orders",seller:"/seller",account:"/profile",admin:"/admin",messages:"/messages",notifications:"/notifications"};
function routeForView(view,subpage=""){if(view==="seller"&&subpage==="listings")return "/seller/listings";if(view==="seller"&&subpage==="new")return "/seller/listings/new";if(view==="admin"&&subpage)return "/admin/"+subpage;return routePaths[view]||"/"}
function navigate(v,options={}){
  let subpage=options.subpage||"";
  if((v==="messages"||v==="notifications")&&!currentUser){toast("Sign in to use messages and alerts");v="account";subpage=""}
  if(v==="orders"&&currentUser&&currentUser.role!=="buyer"){toast("My orders is for customer accounts");v="shop";subpage=""}
  if(v==="seller"&&!["seller","admin"].includes(currentUser?.role)){toast("Sign in with a seller account to open the inbox");v="account";subpage=""}
  if(v==="admin"&&currentUser?.role!=="admin"){toast("Admin sign-in required");v="account";subpage=""}
  if(v==="orders"&&!currentUser){toast("Sign in to view your orders");v="account";subpage=""}
  const target=routeForView(v,subpage);
  if(!options.fromPop&&window.location.pathname!==target){const method=options.replace?"replaceState":"pushState";history[method]({view:v,subpage}, "", target)}
  currentView=v;
  if(v==="messages")$("messagesView")?.classList.remove("conversation-open");
  document.body.classList.remove("mobile-chat-open");
  ["shop","announcements","vouches","cart","orders","seller","account","admin","messages","notifications"].forEach(x=>$(x+"View")?.classList.toggle("hidden",x!==v));
  document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===v));
  if(v==="messages")loadThreads();if(v==="announcements")loadAnnouncements();if(v==="vouches")loadVouches();if(v==="notifications")refreshNotifications();if(v==="cart")renderCart();
  if(v==="orders"){renderOrders();loadServerOrders()}
  if(v==="seller"){renderSeller();loadServerOrders();if(subpage==="listings")sellerTab("listings",document.querySelector(".seller-tabs button:nth-child(3)"));if(subpage==="new")sellerTab("new",document.querySelector(".seller-tabs button:nth-child(3)"))}
  if(v==="admin"){renderAdmin();loadServerOrders();if(subpage){const tabIndex={listings:1,orders:2,vouches:3,announcements:4,requests:5}[subpage];adminTab(subpage,document.querySelectorAll(".admin-tabs button")[tabIndex])}}
  if(v==="account")renderAuth();
}
function navigateFromLocation(){
  const path=window.location.pathname.replace(/\/+$/,"")||"/";
  if(path==="/announcements")navigate("announcements",{fromPop:true});
  else if(path==="/houses"){navigate("shop",{fromPop:true});$("listingSection")?.scrollIntoView()}
  else if(path==="/profile")navigate("account",{fromPop:true});
  else if(path==="/cart")navigate("cart",{fromPop:true});
  else if(path==="/orders")navigate("orders",{fromPop:true});
  else if(path==="/messages")navigate("messages",{fromPop:true});
  else if(path==="/vouches")navigate("vouches",{fromPop:true});
  else if(path==="/notifications")navigate("notifications",{fromPop:true});
  else if(path==="/seller")navigate("seller",{fromPop:true});
  else if(path==="/seller/listings")navigate("seller",{fromPop:true,subpage:"listings"});
  else if(path==="/seller/listings/new")navigate("seller",{fromPop:true,subpage:"new"});
  else if(path==="/admin")navigate("admin",{fromPop:true});
  else if(path.startsWith("/admin/")){const tab=path.slice(7);navigate("admin",{fromPop:true,subpage:["listings","orders","vouches","announcements","requests"].includes(tab)?tab:"overview"})}
  else navigate("shop",{fromPop:true});
}
window.addEventListener("popstate",navigateFromLocation);
const mobileMenuToggle=$("mobileMenuToggle");
function closeMobileMenu(){document.querySelector(".nav")?.classList.remove("mobile-menu-open");mobileMenuToggle?.setAttribute("aria-expanded","false");mobileMenuToggle?.setAttribute("aria-label","Open menu")}
mobileMenuToggle?.addEventListener("click",()=>{const open=document.querySelector(".nav")?.classList.toggle("mobile-menu-open");mobileMenuToggle.setAttribute("aria-expanded",String(!!open));mobileMenuToggle.setAttribute("aria-label",open?"Close menu":"Open menu")});
document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{navigate(b.dataset.view);closeMobileMenu()});
function renderFilters(){
  let types=["All",...new Set(houses.map(h=>h.type))];
  $("filters").innerHTML=types.map(t=>'<button class="filter '+(filter===t?"active":"")+'" data-filter="'+esc(t)+'">'+esc(t)+'</button>').join("");
  const theme=$("themeFilter");
  if(theme){const old=theme.value;theme.innerHTML='<option value="">All themes</option>'+[...new Set(houses.map(h=>h.theme).filter(Boolean))].sort().map(t=>'<option value="'+esc(t)+'">'+esc(t)+'</option>').join("");theme.value=old}
}
$("filters").addEventListener("click",e=>{const b=e.target.closest("[data-filter]");if(!b)return;filter=b.dataset.filter;currentPage=1;renderFilters();renderHouses()});
function renderHero(){
  const hero=document.getElementById("heroHouseImage");if(!hero)return;
  const first=houses.find(h=>Array.isArray(h.images)&&h.images.some(src=>typeof src==="string"&&/^data:image\//i.test(src)));
  if(first){hero.src=first.images.find(src=>typeof src==="string"&&/^data:image\//i.test(src));hero.alt=first.name+" house build"}
  else{hero.removeAttribute("src");hero.alt="House photos will appear when listings are added"}
}
function renderCategories(){
  const el=$("categoryGrid");if(!el)return;
  if(listingsLoading&&!houses.length){el.innerHTML='<div class="listing-loading-note" aria-label="Loading house categories">Loading house collections…</div>';return}
  const types=[...new Set(houses.map(h=>h.type).filter(Boolean))].slice(0,4);
  el.innerHTML=types.length?types.map(type=>{
    // Prefer an explicitly featured listing; otherwise use the listing with the
    // richest photo gallery instead of blindly using the newest listing.
    const candidates=houses.filter(h=>h.type===type&&Array.isArray(h.images)&&h.images.some(src=>typeof src==="string"&&src.trim()));
    candidates.sort((a,b)=>Number(Boolean(b.featured))-Number(Boolean(a.featured))||(b.images?.length||0)-(a.images?.length||0));
    const house=candidates[0];
    const src=house?.images?.[0];
    return '<button class="category-card" data-category="'+esc(type)+'"><div class="category-image">'+(src?'<img loading="lazy" decoding="async" src="'+esc(src)+'" alt="'+esc(type)+' house build">':'<span>⌂</span>')+'</div><div class="category-copy"><span class="category-icon">⌂</span><div><b>'+esc(type)+'</b><small>Explore house builds</small></div><span class="category-arrow">›</span></div></button>';
  }).join(""):'<div class="category-empty">House categories will appear here.</div>';
}
function filterByCategory(type){filter=type;currentPage=1;renderFilters();renderHouses();$("listingSection").scrollIntoView({behavior:"smooth"})}
document.addEventListener("click",e=>{const card=e.target.closest("[data-category]");if(card)filterByCategory(card.dataset.category)});
function renderFeatured(){
  const el=$("featuredGrid");if(!el)return;
  if(listingsLoading&&!houses.length){el.setAttribute("aria-busy","true");el.innerHTML=Array.from({length:4},()=>'<div class="featured-skeleton"><span></span><i></i><i></i></div>').join("");return}
  el.removeAttribute("aria-busy");
  if(listingsLoadError&&!houses.length){el.innerHTML='<div class="category-empty">House listings are temporarily unavailable. Please try again in a moment.</div>';return}
  let picks=houses.filter(h=>h.featured).slice(0,4);if(!picks.length)picks=houses.slice(0,4);
  el.innerHTML=picks.map(h=>'<article class="featured-card"><button class="featured-cover" onclick="openHouseDetails('+Number(h.id)+')">'+(h.images?.[0]?'<img loading="lazy" decoding="async" src="'+esc(h.images[0])+'" alt="'+esc(h.name)+'">':'<span>⌂</span>')+'</button><button class="featured-heart" onclick="toggleWishlist('+Number(h.id)+')" aria-label="Save '+esc(h.name)+'">♡</button><div class="featured-info"><b>'+esc(h.name)+'</b><strong>'+money(h.price)+'</strong></div></article>').join("")||'<div class="category-empty">No houses listed yet.</div>';
}
function toggleWishlistView(){if(!currentUser||currentUser.role!=="buyer"){toast("Sign in with a buyer account to view saved houses");navigate("account");return}showWishlistOnly=!showWishlistOnly;const b=$("wishlistToggle");if(b)b.textContent=showWishlistOnly?"← All houses":"♡ Saved houses";currentPage=1;renderHouses();$("listingSection")?.scrollIntoView({behavior:"smooth",block:"start"})}
function renderHouses(){
  renderHero();renderCategories();renderFeatured();renderRecentShelf();
  const grid=$("houseGrid"),pager=$("housePagination");
  if(listingsLoading&&!houses.length){grid.setAttribute("aria-busy","true");grid.innerHTML=Array.from({length:6},()=>'<div class="house-skeleton" aria-hidden="true"></div>').join("");if(pager)pager.innerHTML="";return}
  grid.removeAttribute("aria-busy");
  if(listingsLoadError&&!houses.length){grid.innerHTML='<div class="empty">House listings could not be loaded. Please refresh the page to try again.</div>';if(pager)pager.innerHTML="";return}
  const q=$("search").value.trim().toLowerCase();
  let arr=houses.filter(h=>(!showWishlistOnly||wishlistIds.has(Number(h.id)))&&(filter==="All"||h.type===filter)&&(!$("themeFilter")?.value||h.theme===$("themeFilter").value)&&(h.name+" "+h.theme+" "+h.type+" "+h.desc).toLowerCase().includes(q));
  const sort=$("sort").value;
  if(sort==="low")arr.sort((a,b)=>Number(a.price)-Number(b.price));
  if(sort==="high")arr.sort((a,b)=>Number(b.price)-Number(a.price));
  const pageCount=Math.max(1,Math.ceil(arr.length/HOUSES_PER_PAGE));
  currentPage=Math.min(Math.max(1,currentPage),pageCount);
  const start=(currentPage-1)*HOUSES_PER_PAGE;
  const pageItems=arr.slice(start,start+HOUSES_PER_PAGE);
  $("houseGrid").innerHTML=pageItems.length?pageItems.map(h=>`<article class="house"><button class="cover" data-photo-count="${h.images?.length||0}" type="button" onclick="openHouseDetails(${Number(h.id)})" aria-label="View details for ${esc(h.name)}">${h.images?.length?`<span class="cover-gallery photos-${Math.min(h.images.length,4)}">${h.images.slice(0,4).map((src,i)=>`<img loading="lazy" decoding="async" src="${esc(src)}" alt="${esc(h.name)} photo ${i+1}">`).join("")}${h.images.length>4?`<span class="cover-more">+${h.images.length-4}</span>`:""}</span>`:'<div class="placeholder">🏡</div>'}<span class="ribbon">${h.featured?'✦ Featured':'House build'}</span><span class="availability-pill">${esc(h.availability||'Available')}</span></button><div class="housebody"><div class="meta"><span class="tag">${esc(h.type)}</span><span class="tag">${esc(h.theme||"Custom theme")}</span></div><h3>${esc(h.name)}</h3><div class="desc">${esc(h.desc)}</div><div class="row"><span class="price">${money(h.price)}</span><small class="muted">Manual delivery</small></div><label class="listing-quantity" for="listingQty${Number(h.id)}">Quantity <input class="field" id="listingQty${Number(h.id)}" type="number" min="1" max="99" value="1" inputmode="numeric" aria-label="Quantity for ${esc(h.name)}"></label><div class="houseactions"><button class="softbtn" type="button" onclick="openHouseDetails(${Number(h.id)})">View details</button><button class="softbtn" type="button" onclick="toggleWishlist(${Number(h.id)})">${wishlistIds.has(Number(h.id))?'♥ Saved':'♡ Wishlist'}</button><button class="softbtn" type="button" ${(h.availability||'Available')!=='Available'?'disabled':''} onclick="addCart(${Number(h.id)},document.getElementById(&quot;listingQty${Number(h.id)}&quot;).value)">Add to cart ♡</button><button class="btn" type="button" ${(h.availability||'Available')!=='Available'?'disabled':''} onclick="buyNow(${Number(h.id)},document.getElementById(&quot;listingQty${Number(h.id)}&quot;).value)">Buy now</button></div></div></article>`).join(""):'<div class="empty"><b>No houses found</b><p>Try another search or clear your filters.</p></div>';
  if(pager) pager.innerHTML=arr.length>HOUSES_PER_PAGE?`<div class="pagination-status">Showing ${start+1}–${Math.min(start+HOUSES_PER_PAGE,arr.length)} of ${arr.length} houses</div><div class="pagination-controls"><button type="button" class="page-btn" data-page="${currentPage-1}" ${currentPage===1?"disabled":""} aria-label="Previous page">‹ <span>Previous</span></button>${Array.from({length:pageCount},(_,i)=>i+1).map(n=>`<button type="button" class="page-btn ${n===currentPage?"active":""}" data-page="${n}" ${n===currentPage?'aria-current="page"':""}>${n}</button>`).join("")}<button type="button" class="page-btn" data-page="${currentPage+1}" ${currentPage===pageCount?"disabled":""}><span>Next</span> ›</button></div>`:"";
}
$("housePagination")?.addEventListener("click",e=>{
  const button=e.target.closest("[data-page]");
  if(!button||button.disabled)return;
  const next=Number(button.dataset.page);
  if(!Number.isInteger(next)||next<1)return;
  currentPage=next;renderHouses();
  $("listingSection")?.scrollIntoView({behavior:"smooth",block:"start"});
});

async function loadWishlist(){
  wishlistIds.clear();
  if(currentUser?.role!=="buyer")return;
  try{const data=await apiFetch("/api/wishlist");(data.listingIds||[]).forEach(id=>wishlistIds.add(Number(id)))}catch(e){}
}
async function toggleWishlist(id){
  if(!currentUser){toast("Sign in to save houses");navigate("account");return}
  if(currentUser.role!=="buyer"){toast("Wishlist is available to buyer accounts");return}
  const exists=wishlistIds.has(Number(id));
  try{
    await apiFetch(exists?"/api/wishlist/"+id:"/api/wishlist",{method:exists?"DELETE":"POST",body:exists?undefined:JSON.stringify({listingId:id})});
    if(exists)wishlistIds.delete(Number(id));else wishlistIds.add(Number(id));
    renderHouses();toast(exists?"Removed from wishlist":"Saved to wishlist ♡");
  }catch(e){toast(e.message)}
}
function addCart(id,quantity=1){const h=houses.find(x=>Number(x.id)===Number(id));if(!h)return;const qty=Math.max(1,Math.min(99,Math.floor(Number(quantity)||1)));const existing=cart.find(x=>Number(x.id)===Number(id));if(existing)existing.qty=Math.min(99,(Number(existing.qty)||1)+qty);else cart.push({id:Number(id),qty});save();updateCount();toast(existing?"Cart quantity updated ♡":"House added to your cart ♡")}
function buyNow(id,quantity=1){const h=houses.find(x=>Number(x.id)===Number(id));if(!h)return;const qty=Math.max(1,Math.min(99,Math.floor(Number(quantity)||1)));cart=[{id:Number(id),qty}];save();updateCount();if(!currentUser){toast("Sign in to place an order");navigate("account");return}checkout()}
function updateCartQuantity(id,value){const item=cart.find(x=>Number(x.id)===Number(id));if(!item)return;item.qty=Math.max(1,Math.min(99,Math.floor(Number(value)||1)));save();updateCount();renderCart()}
function updateCount(){$("cartCount").textContent=cart.reduce((sum,item)=>sum+Math.max(1,Number(item.qty)||1),0)}
function openCart(){navigate("cart")}
function renderCart(){let total=0;$("cartLines").innerHTML=cart.length?cart.map(i=>{let h=houses.find(x=>Number(x.id)===Number(i.id));if(!h)return"";const qty=Math.max(1,Number(i.qty)||1),lineTotal=h.price*qty;total+=lineTotal;return`<div class="cartline"><div class="thumb">${h.images?.[0]?`<img src="${esc(h.images[0])}">`:"🏡"}</div><div><b>${esc(h.name)}</b><div class="muted">${esc(h.type)} · ${qty} item${qty===1?"":"s"}</div><label class="cart-quantity">Quantity <input class="field" type="number" min="1" max="99" value="${qty}" onchange="updateCartQuantity(${Number(h.id)},this.value)"></label></div><div class="stack" style="justify-items:end"><b>${money(lineTotal)}</b><small class="muted">${money(h.price)} each</small><button class="danger" onclick="removeCart(${Number(h.id)})">Remove</button></div></div>`}).join(""):'<div class="empty">Your cart is waiting for a lovely house ♡</div>';$("subtotal").textContent=money(total);$("total").textContent=money(total)}
function removeCart(id){cart=cart.filter(x=>Number(x.id)!==Number(id));save();updateCount();renderCart()}

let pendingProfileAvatar=null;function renderProfileAvatar(){const image=$("profileAvatarImage"),fallback=$("profileAvatarFallback");if(!image||!fallback)return;const src=pendingProfileAvatar!==null?pendingProfileAvatar:(currentUser?.avatar||"");image.src=src||"";image.classList.toggle("hidden",!src);fallback.classList.toggle("hidden",!!src)}
async function processProfilePhoto(file){if(!file||!file.type.startsWith("image/"))throw new Error("Choose a valid image file.");const img=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("Could not read this photo."));image.src=reader.result};reader.onerror=()=>reject(new Error("Could not read this photo."));reader.readAsDataURL(file)});const size=256,canvas=document.createElement("canvas");canvas.width=size;canvas.height=size;const ctx=canvas.getContext("2d");const crop=Math.min(img.width,img.height),sx=(img.width-crop)/2,sy=(img.height-crop)/2;ctx.drawImage(img,sx,sy,crop,crop,0,0,size,size);let quality=.78,data=canvas.toDataURL("image/jpeg",quality);while(data.length>65000&&quality>.35){quality-=.07;data=canvas.toDataURL("image/jpeg",quality)}if(data.length>65000)throw new Error("Photo is too large. Please choose a smaller image.");return data}
$("profilePhotoInput")?.addEventListener("change",async e=>{try{pendingProfileAvatar=await processProfilePhoto(e.target.files?.[0]);renderProfileAvatar();$("profilePhotoStatus").textContent="Photo ready. Select Save changes to keep it."}catch(err){toast(err.message);e.target.value=""}});
$("removeProfilePhoto")?.addEventListener("click",()=>{pendingProfileAvatar="";renderProfileAvatar();$("profilePhotoStatus").textContent="Photo will be removed when you save changes."});
async function saveAccount(){account={name:$("custName").value.trim(),roblox:$("roblox").value.trim(),contact:$("contact").value.trim()};const email=$("profileEmail").value.trim();const currentPassword=$("profileCurrentPassword").value;try{let result=await apiFetch("/api/account/me",{method:"PATCH",body:JSON.stringify({...account,email,currentPassword,...(pendingProfileAvatar!==null?{avatar:pendingProfileAvatar}:{})})});currentUser=result.user;pendingProfileAvatar=null;$("profilePhotoInput").value="";$("profilePhotoStatus").textContent="Profile photo saved ♡";account={name:currentUser.name,roblox:currentUser.roblox,contact:currentUser.contact};$("profileCurrentPassword").value="";renderAuth();$("saved").textContent="Your profile details are saved ♡";toast("Profile updated")}catch(e){$("saved").textContent=e.message}}
async function changePassword(){let currentPassword=$("currentPassword").value,newPassword=$("newPassword").value;try{await apiFetch("/api/account/password",{method:"PATCH",body:JSON.stringify({currentPassword,newPassword})});$("currentPassword").value="";$("newPassword").value="";$("passwordMessage").textContent="Password updated ♡"}catch(e){$("passwordMessage").textContent=e.message}}
async function createAdmin(){const status=$("adminMessage");const name=$("adminName"),email=$("adminEmail"),password=$("adminPassword");if(!status||!name||!email||!password)return toast("Admin creation is not available in this dashboard.");let payload={name:name.value.trim(),email:email.value.trim(),password:password.value};try{let data=await apiFetch("/api/admin/admins",{method:"POST",body:JSON.stringify(payload)});status.textContent=`Admin account created for ${data.user.email}. Share the temporary password privately.`;name.value="";email.value="";password.value=""}catch(e){status.textContent=e.message}}
async function createSeller(){const status=$("sellerMessage");const name=$("sellerName"),email=$("sellerEmail"),password=$("sellerPassword");if(!status||!name||!email||!password)return toast("Seller creation is not available in this dashboard.");let payload={name:name.value.trim(),email:email.value.trim(),password:password.value};try{let data=await apiFetch("/api/admin/sellers",{method:"POST",body:JSON.stringify(payload)});status.textContent=`Seller account created for ${data.user.email}. Share the temporary password privately.`;name.value="";email.value="";password.value=""}catch(e){status.textContent=e.message}}
function checkout(){if(cart.some(i=>{const h=houses.find(x=>Number(x.id)===Number(i.id));return !h||(h.availability||"Available")!=="Available"}))return toast("One or more houses are no longer available. Please review your cart.");if(shopState.status==="closed")return toast("The shop is currently closed and is not accepting new orders.");if(!cart.length)return toast("Your cart is empty");if(!currentUser){toast("Sign in to place an order");navigate("account");return}if(currentUser.role!=="buyer")return toast("Buyer accounts can place orders");if(!account.roblox){toast("Add your Roblox username in My Account first");navigate("account");return}let total=cart.reduce((s,i)=>s+(houses.find(h=>Number(h.id)===Number(i.id))?.price||0)*Math.max(1,Number(i.qty)||1),0),items=cart.map(i=>({id:Number(i.id),qty:Math.max(1,Math.min(99,Number(i.qty)||1)),name:houses.find(h=>Number(h.id)===Number(i.id))?.name||"House",price:houses.find(h=>Number(h.id)===Number(i.id))?.price||0}));$("overlay").innerHTML='<div class="checkout-backdrop" onclick="if(event.target===this)closeOverlay()"><section class="checkout-screen" role="dialog" aria-modal="true" aria-labelledby="checkoutTitle"><header class="checkout-header"><div><span class="checkout-kicker">KALISTA HOUSES · ORDER REQUEST</span><h2 id="checkoutTitle">Complete your request ♡</h2><p>Review your house and delivery details.</p></div><button class="checkout-close" type="button" onclick="closeOverlay()" aria-label="Close checkout">✕</button></header><div class="checkout-layout"><main class="checkout-form"><section class="checkout-block"><h3>Your house'+(items.length===1?'':'s')+'</h3><div class="checkout-items">'+items.map(i=>{const h=houses.find(x=>Number(x.id)===i.id),photo=h?.images?.[0];return '<div class="checkout-item">'+(photo?'<img src="'+esc(photo)+'" alt="">':'<div class="checkout-item-placeholder">🏡</div>')+'<div class="checkout-item-name"><b>'+esc(i.name)+'</b><small>Quantity: '+i.qty+'</small></div><strong>'+money(i.price*i.qty)+'</strong></div>'}).join('')+'</div><div class="checkout-total"><span>Order total</span><strong>'+money(total)+'</strong></div></section><section class="checkout-block"><h3>Delivery details</h3><label>Roblox username<input class="field" id="orderRoblox" value="'+esc(account.roblox)+'" autocomplete="username" placeholder="Your Roblox username"></label><label>Preferred contact<input class="field" id="orderContact" value="'+esc(account.contact)+'" placeholder="Discord or other contact"></label></section><section class="checkout-block"><h3>Payment preference</h3><label>Preferred payment method<select class="field" id="payment"><option>GCash — coordinate with seller</option><option>Maya — coordinate with seller</option><option>Bank transfer — coordinate with seller</option><option>Other — discuss with seller</option></select></label><label>Note for the seller <span class="checkout-optional">(optional)</span><textarea class="field" id="orderNote" rows="3" placeholder="Preferred delivery time or questions"></textarea></label></section></main><aside class="checkout-aside"><div class="checkout-aside-card"><span class="checkout-kicker">ALMOST YOURS</span><h3>One little step to your new home.</h3><p>Your request will be sent to the seller. They’ll contact you to confirm availability, payment arrangements, and the in-game handoff.</p><div class="checkout-aside-total"><span>Total</span><b>'+money(total)+'</b></div><button class="btn checkout-submit" onclick="placeOrder()">Submit order request</button><small class="checkout-safe">No payment is collected or verified on this website. Only follow payment instructions confirmed through official Kalista Houses messages.</small></div></aside></div></section></div>'}
function openPhotoViewer(houseId,index=0){const h=houses.find(x=>Number(x.id)===Number(houseId));if(!h||!h.images?.length)return;galleryHouse=h;galleryIndex=Math.max(0,Math.min(h.images.length-1,Number(index)||0));renderPhotoViewer()}
function renderPhotoViewer(){const h=galleryHouse;if(!h)return;const imgs=h.images||[];if(!imgs.length)return closeOverlay();const src=imgs[galleryIndex];const root=$("overlay");root.innerHTML='<div class="photo-viewer-backdrop" onclick="if(event.target===this)closeOverlay()"><section class="photo-viewer" role="dialog" aria-modal="true"><header class="photo-viewer-head"><b>'+esc(h.name)+'</b><span>'+(galleryIndex+1)+' / '+imgs.length+'</span><button class="softbtn" onclick="closeOverlay()">✕ Close</button></header><div class="photo-viewer-stage"><button class="photo-nav" onclick="movePhoto(-1)" aria-label="Previous photo">‹</button><img class="photo-viewer-image" src="'+esc(src)+'" alt="'+esc(h.name)+' photo '+(galleryIndex+1)+'"><button class="photo-nav" onclick="movePhoto(1)" aria-label="Next photo">›</button></div><footer class="photo-viewer-foot"><span>Use ← → to navigate · Esc to close</span><div class="photo-viewer-thumbs">'+imgs.map((p,i)=>'<button class="'+(i===galleryIndex?'selected':'')+'" onclick="galleryIndex='+i+';renderPhotoViewer()" aria-label="Show photo '+(i+1)+'"><img src="'+esc(p)+'" alt=""></button>').join('')+'</div></footer></section></div>'}
function movePhoto(delta){if(!galleryHouse?.images?.length)return;galleryIndex=(galleryIndex+delta+galleryHouse.images.length)%galleryHouse.images.length;renderPhotoViewer()}
document.addEventListener('keydown',e=>{if(!$("overlay")?.querySelector('.photo-viewer'))return;if(e.key==='Escape')closeOverlay();if(e.key==='ArrowRight'){e.preventDefault();movePhoto(1)}if(e.key==='ArrowLeft'){e.preventDefault();movePhoto(-1)}});
function closeOverlay(){$("overlay").innerHTML=""}
async function placeOrder(){if(placingOrder)return;let rob=$("orderRoblox").value.trim();if(!rob)return toast("Please enter your Roblox username");placingOrder=true;const submitBtn=document.querySelector('[onclick="placeOrder()"]');if(submitBtn)submitBtn.disabled=true;orderKey=orderKey||crypto.randomUUID();try{account.roblox=rob;account.contact=$("orderContact").value.trim();await apiFetch("/api/orders",{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":orderKey},body:JSON.stringify({items:cart.map(i=>({listingId:Number(i.id),quantity:Math.max(1,Math.min(99,Number(i.qty)||1))})),roblox:rob,contact:$("orderContact").value.trim(),payment:$("payment").value,note:$("orderNote").value})});account.roblox=rob;account.contact=$("orderContact").value.trim();orderKey=null;cart=[];save();updateCount();closeOverlay();await loadServerOrders();toast("Order request submitted ♡");navigate("orders")}catch(e){toast(e.message)}finally{placingOrder=false;if(submitBtn)submitBtn.disabled=false}}
async function cancelOrder(id){showSiteConfirm({title:"Cancel order request?",message:"Are you sure you want to cancel this order request?",confirmText:"Cancel order",onConfirm:async()=>{try{await apiFetch(`/api/orders/${encodeURIComponent(id)}/cancel`,{method:"POST",body:"{}"});toast("Order request cancelled");await loadServerOrders()}catch(e){toast(e.message)}}})}
function orderTimeline(status){
  const steps=["Requested","Seller accepted","Payment arranged","Payment confirmed","Handoff scheduled","Delivered"];
  const progress={"Pending seller response":0,"Accepted":1,"Awaiting payment":2,"Payment confirmed":3,"Handoff scheduled":4,"Delivered":5,"Completed":5};
  if(progress[status]===undefined)return '<p class="muted">Order update: '+esc(status)+'</p>';
  return '<ol class="order-progress">'+steps.map((label,index)=>'<li class="'+(index<=progress[status]?"done":"")+'">'+label+'</li>').join("")+'</ol>';
}
function orderHistoryMarkup(history){if(!Array.isArray(history)||!history.length)return '';return '<details class="order-history"><summary>View status history · '+history.length+' update'+(history.length===1?'':'s')+'</summary><ol>'+history.map(item=>'<li><b>'+esc(item.to)+'</b><small>'+esc(fmtDate(item.date))+' · '+esc(item.actor||'Marketplace')+'</small></li>').join('')+'</ol></details>'}
function reviewControls(order){
  if(order.status!=="Completed")return "";
  return order.items.filter(item=>item.id!==null).map(item=>
    '<details class="review-form"><summary>Vouch for '+esc(item.name)+'</summary><div class="stack"><textarea class="field" maxlength="1200" placeholder="Tell others about your purchase and handoff…"></textarea><button class="softbtn" onclick="submitReview(\''+esc(order.id)+'\','+Number(item.id)+',this)">Submit vouch</button></div></details>'
  ).join("");
}
async function submitReview(orderId,listingId,button){
  const box=button.closest(".review-form"),body=box.querySelector("textarea").value.trim();
  if(!body)return toast("Please write your vouch first.");
  try{await apiFetch("/api/reviews",{method:"POST",body:JSON.stringify({orderId,listingId,body})});box.innerHTML='<p class="muted">Thank you! Your vouch is now live in Vouch Shop. ♡</p>';loadVouches()}catch(e){toast(e.message)}
}
async function loadVouches(){
  const grid=$("vouchGrid");if(!grid)return;
  try{const data=await apiFetch("/api/reviews");const list=data.reviews||[];grid.innerHTML=list.length?list.map(v=>'<article class="vouch-card"><div class="vouch-mark">♡</div><p>“'+esc(v.body)+'”</p><div class="vouch-by"><b>'+esc(v.name||"Verified customer")+'</b><span class="tag">Verified order</span></div><small class="muted">'+esc(fmtDate(v.date))+'</small></article>').join(""):'<div class="empty">No vouches yet. Completed customers can share their experience here ♡</div>'}catch(e){grid.innerHTML='<div class="empty">Vouches are temporarily unavailable.</div>'}
}
function renderOrders(){$("orderList").innerHTML=orders.length?orders.map(o=>`<article class="ordercard"><div class="row"><b>${esc(o.id)}</b><span class="tag">${esc(o.status)}</span></div>${orderTimeline(o.status)}${orderHistoryMarkup(o.history)}<small class="muted">${esc(fmtDate(o.date))} · Roblox: ${esc(o.roblox)}</small><p>${o.items.map(i=>esc(i.name)+(Number(i.quantity)>1?" × "+Number(i.quantity):"")).join(", ")}</p><div class="row"><span class="muted">${esc(o.payment)}</span><b class="price">${money(o.total)}</b></div>${o.note?`<small class="muted">Note: ${esc(o.note)}</small>`:""}${o.seller?`<small class="muted">Seller: ${esc(o.seller.name)} · ${esc(o.seller.contact||"Not provided")}</small>`:""}${o.sellerId?`<button class="softbtn" onclick="contactSeller(${Number(o.sellerId)})">Message seller ♡</button>`:""}${reviewControls(o)}${o.status==="Pending seller response"?`<div class="row"><span class="muted">Waiting for the seller</span><button class="softbtn" onclick="cancelOrder('${esc(o.id)}')">Cancel request</button></div>`:""}</article>`).join(""):'<div class="empty">No order requests yet. Browse the house collection to find your favorite!</div>'}

async function loadAdminOverview(){
  const panel=$("adminInsights");
  if(!panel||currentUser?.role!=="admin")return;
  try{
    const data=await apiFetch("/api/admin/overview");
    const activity=(data.activity||[]).slice(0,12);
    panel.innerHTML='<div class="admin-metric-grid">'+Object.entries(data.stats||{}).map(([k,v])=>'<div class="admin-metric"><span>'+esc(k.replace(/[A-Z]/g,' $&'))+'</span><b>'+(k==='revenue'?money(v):Number(v||0).toLocaleString())+'</b></div>').join("")+'</div><h4>Recent activity</h4>'+(activity.length?activity.map(x=>'<div class="admin-activity"><span>'+esc(String(x.action||"").replace(/[._]/g," "))+' · '+esc(x.detail||"")+'</span><small>'+esc(fmtDate(x.date))+'</small></div>').join(""):'<p class="muted">No recent activity yet.</p>');
    if(data.bestSelling){panel.innerHTML+='<div class="best-seller-metric"><b>Best-selling house</b><span>'+esc(data.bestSelling.name)+'</span><small>'+Number(data.bestSelling.sold)+' sold in completed orders</small></div>';}else{panel.innerHTML+='<div class="best-seller-metric"><b>Best-selling house</b><span>Not enough completed sales yet</span></div>';}
    const reviews=data.reviews||[];
    const reviewPanel=$("adminVouches");
    if(reviewPanel)reviewPanel.innerHTML=reviews.length?reviews.map(r=>'<article class="admin-record"><div><b>♡ Vouch #'+Number(r.id)+'</b><span class="tag">'+(r.status==='rejected'?'Rejected':'Published')+'</span></div><p>'+esc(r.body)+'</p><small class="muted">Order '+esc(r.orderId)+' · Listing #'+Number(r.listingId)+' · '+esc(fmtDate(r.date))+'</small><div class="row" style="justify-content:flex-end"><button class="danger" type="button" onclick="deleteVouch('+Number(r.id)+')">Delete vouch</button></div></article>').join(''):'<p class="muted">No customer vouches have been submitted yet.</p>';
    const requests=data.customRequests||[];
    const requestPanel=$("adminRequests");
    if(requestPanel)requestPanel.innerHTML=requests.length?requests.map(r=>'<article class="admin-record"><div><b>Request #'+Number(r.id)+' · '+esc(r.buyer)+'</b><strong>'+money(r.budget)+'</strong></div><p><b>'+esc(r.type)+' / '+esc(r.theme)+'</b></p><p>'+esc(r.description)+'</p><small class="muted">'+esc(r.email)+' · '+esc(r.contactMethod)+' · '+esc(fmtDate(r.date))+'</small><button class="softbtn" onclick="contactSeller('+Number(r.buyerId)+')">Message buyer</button></article>').join(""):'<p class="muted">No custom requests yet.</p>';
  }catch(e){panel.innerHTML='<p class="muted">'+esc(e.message)+'</p>'}
}

function announcementCard(a){
 const category=esc(a.category||"Update");
 return '<article class="announcement-card '+(a.pinned?'is-pinned':'')+'"><div class="announcement-card-top"><span class="announcement-category">'+category+'</span>'+(a.pinned?'<span class="announcement-pin">✦ Pinned</span>':'')+'</div><h3>'+esc(a.title)+'</h3><p class="announcement-body">'+esc(a.body)+'</p><div class="announcement-meta"><span>By '+esc(a.author||"Kalista Houses")+'</span><time>'+esc(fmtDate(a.date))+'</time></div></article>';
}
async function loadAnnouncements(){
 const panel=$("announcementList");if(!panel)return;
 try{const data=await apiFetch("/api/announcements");const list=data.announcements||[];panel.innerHTML=list.length?list.map(announcementCard).join(""):'<div class="empty">No announcements yet. Check back soon for shop news and updates ♡</div>'}
 catch(e){panel.innerHTML='<div class="empty">'+esc(e.message)+'</div>'}
}
async function loadAdminAnnouncements(){
 const panel=$("adminAnnouncementList");if(!panel||currentUser?.role!=="admin")return;
 try{const data=await apiFetch("/api/admin/announcements");const list=data.announcements||[];
 panel.innerHTML=list.length?list.map(a=>'<article class="admin-record announcement-admin-record"><div><b>'+esc(a.title)+'</b><span class="tag">'+(a.published?'Published':'Draft')+'</span>'+(a.pinned?'<span class="tag">Pinned</span>':'')+'</div><p class="announcement-admin-body">'+esc(a.body)+'</p><small class="muted">'+esc(a.category)+' · '+esc(fmtDate(a.date))+'</small><div class="row" style="justify-content:flex-start;flex-wrap:wrap"><button class="softbtn" type="button" onclick="editAnnouncement('+Number(a.id)+')">Edit</button><button class="softbtn" type="button" onclick="toggleAnnouncement('+Number(a.id)+','+(!a.published)+')">'+(a.published?'Unpublish':'Publish')+'</button><button class="danger" type="button" onclick="deleteAnnouncement('+Number(a.id)+')">Remove announcement</button></div></article>').join(""):'<p class="muted">No announcements yet. Create your first announcement above.</p>';
 }catch(e){panel.innerHTML='<p class="muted">'+esc(e.message)+'</p>'}
}
async function editAnnouncement(id){
 try{const data=await apiFetch("/api/admin/announcements"),a=(data.announcements||[]).find(x=>x.id===id);if(!a)return toast("Announcement not found");
 $("announcementId").value=a.id;$("announcementTitle").value=a.title;$("announcementCategory").value=a.category;$("announcementBody").value=a.body;$("announcementPinned").checked=a.pinned;$("announcementPublished").checked=a.published;$("announcementSave").textContent="Save changes";$("announcementCancel").classList.remove("hidden");$("announcementForm").scrollIntoView({behavior:"smooth",block:"start"});
 }catch(e){toast(e.message)}
}
function resetAnnouncementForm(){
 $("announcementForm").reset();$("announcementId").value="";$("announcementPublished").checked=true;$("announcementSave").textContent="Publish announcement";$("announcementCancel").classList.add("hidden");$("announcementMessage").textContent="";
}
async function toggleAnnouncement(id,published){
 try{await apiFetch("/api/admin/announcements/"+id,{method:"PATCH",body:JSON.stringify({published})});await Promise.all([loadAdminAnnouncements(),loadAnnouncements()]);toast(published?"Announcement published":"Announcement unpublished")}
 catch(e){toast(e.message)}
}
async function deleteAnnouncement(id){
 showSiteConfirm({title:"Remove announcement?",message:"This announcement will be permanently removed and will no longer appear to buyers.",confirmText:"Remove announcement",onConfirm:async()=>{
  try{await apiFetch("/api/admin/announcements/"+id,{method:"DELETE",body:"{}"});await Promise.all([loadAdminAnnouncements(),loadAnnouncements()]);toast("Announcement removed ♡")}
  catch(e){toast(e.message)}
 }});
}
$("announcementForm")?.addEventListener("submit",async event=>{
 event.preventDefault();const message=$("announcementMessage"),id=$("announcementId").value;
 const payload={title:$("announcementTitle").value.trim(),category:$("announcementCategory").value,body:$("announcementBody").value.trim(),pinned:$("announcementPinned").checked,published:$("announcementPublished").checked};
 if(!payload.title||!payload.body){message.textContent="Add a title and message first.";return}
 const button=$("announcementSave");button.disabled=true;message.textContent=id?"Saving changes…":"Publishing announcement…";
 try{await apiFetch(id?"/api/admin/announcements/"+id:"/api/admin/announcements",{method:id?"PATCH":"POST",body:JSON.stringify(payload)});resetAnnouncementForm();message.textContent="Announcement saved ♡";await Promise.all([loadAdminAnnouncements(),loadAnnouncements()]);toast("Announcement saved ♡")}
 catch(e){message.textContent=e.message}
 finally{button.disabled=false}
});

async function deleteVouch(id){
 showSiteConfirm({title:"Remove vouch?",message:"This vouch will be permanently deleted. This action cannot be undone.",confirmText:"Remove vouch",onConfirm:async()=>{
  try{await apiFetch("/api/admin/reviews/"+id,{method:"DELETE"});toast("Vouch removed");await loadAdminOverview()}
  catch(e){toast(e.message)}
 }});
}
async function moderateReview(id,status){
  try{await apiFetch("/api/admin/reviews/"+id,{method:"PATCH",body:JSON.stringify({status})});toast("Vouch "+status);loadAdminOverview()}
  catch(e){toast(e.message)}
}
function renderAdmin(){loadShopStatus(true);loadAdminOverview();$("stats").innerHTML=`<div class="stat">House listings<strong>${houses.length}</strong></div><div class="stat">Order requests<strong>${orders.length}</strong></div><div class="stat">Pending orders<strong>${orders.filter(o=>["Pending seller response","Accepted","Awaiting payment","Payment confirmed","Handoff scheduled"].includes(o.status)).length}</strong></div>`;$("inventory").innerHTML=houses.map(h=>`<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)"><span><b>${esc(h.name)}</b><small class="muted"> · ${money(h.price)} · ${h.images?.length||0} photos</small></span><button class="softbtn" onclick="editSellerHouse(${h.id})">Edit</button><button class="danger" onclick="deleteHouse(${h.id})">Delete</button></div>`).join("")||'<p class="muted">No listings yet.</p>';$("adminOrders").innerHTML=orders.length?`<table><thead><tr><th>Order / Buyer</th><th>House(s)</th><th>Total</th><th>Status</th></tr></thead><tbody>${orders.map(o=>`<tr><td>${o.id}<br>${esc(o.roblox)}</td><td>${o.items.map(i=>esc(i.name)+(Number(i.quantity)>1?" × "+Number(i.quantity):"")).join(", ")}</td><td>${money(o.total)}</td><td><select class="field" onchange="setStatus('${o.id}',this.value)">${orderStatuses.map(s=>`<option ${o.status===s?'selected':''}>${esc(s)}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table>`:'<div class="empty">No order requests yet.</div>'}
function adminTab(which,b){document.querySelectorAll(".admin-tabs button").forEach(x=>x.classList.remove("active"));if(b)b.classList.add("active");["overview","listings","orders","vouches","announcements","requests"].forEach(x=>$(x+"Tab")?.classList.toggle("hidden",x!==which));if(which==="announcements")loadAdminAnnouncements();if(which==="vouches")loadAdminOverview()}
function sellerTab(which,b){document.querySelectorAll(".seller-tabs button").forEach(x=>x.classList.remove("active"));if(b)b.classList.add("active");$("sellerOverviewTab").classList.toggle("hidden",which!=="overview");$("sellerOrdersTab").classList.toggle("hidden",which!=="orders");$("sellerListingsTab").classList.toggle("hidden",which!=="listings");$("sellerNewTab").classList.toggle("hidden",which!=="new");if(which==="listings")renderSellerInventory();if(which==="orders")renderSellerOrders()}
const orderStatuses=["Pending seller response","Accepted","Awaiting payment","Payment confirmed","Handoff scheduled","Delivered","Completed","Declined","Cancelled","Disputed","Refunded"];
function sellerOrderCard(o){return `<article class="panel ordercard seller-order-card"><div class="row"><div><div class="eyebrow">${esc(o.id)}</div><h3 style="margin:3px 0;font:700 20px 'Baloo 2',sans-serif">${o.items.map(i=>esc(i.name)+(Number(i.quantity)>1?" × "+Number(i.quantity):"")).join(", ")}</h3></div><b class="price">${money(o.total)}</b></div><div class="sellerdetails"><span><b>Buyer</b> ${esc(o.roblox)}</span><span><b>Contact</b> ${esc(o.contact||"Not provided")}</span><span><b>Payment</b> ${esc(o.payment)}</span><span><b>Placed</b> ${esc(fmtDate(o.date))}</span></div>${o.note?`<div class="notice"><b>Buyer note:</b> ${esc(o.note)}</div>`:""}<div class="seller-order-status-row"><span class="seller-status-pill">${esc(o.status)}</span><label>Update status<select class="field" onchange="setStatus('${esc(o.id)}',this.value)">${orderStatuses.map(s=>`<option ${o.status===s?'selected':''}>${esc(s)}</option>`).join("")}</select></label></div></article>`}
function renderSellerOrders(){
 const search=($("sellerOrderSearch")?.value||"").trim().toLowerCase(),status=$("sellerOrderFilter")?.value||"";
 const filtered=orders.filter(o=>(!status||o.status===status)&&(!search||[o.id,o.roblox,o.contact,...(o.items||[]).map(i=>i.name)].join(" ").toLowerCase().includes(search)));
 $("sellerOrders").innerHTML=filtered.length?filtered.map(sellerOrderCard).join(""):'<div class="empty">No orders match those filters.</div>';
}
function renderSeller(){
 const active=["Pending seller response","Accepted","Awaiting payment","Payment confirmed","Handoff scheduled"];
 const pending=orders.filter(o=>o.status==="Pending seller response").length;
 const inProgress=orders.filter(o=>["Accepted","Awaiting payment","Payment confirmed","Handoff scheduled"].includes(o.status)).length;
 const mine=sellerListings();
 $("sellerOrderCount").textContent=`${orders.length} order${orders.length===1?"":"s"} · ${active.filter(s=>orders.some(o=>o.status===s)).length} active stages`;
 $("sellerStatOrders").textContent=orders.length;
 $("sellerStatPending").textContent=pending;
 $("sellerStatActive").textContent=inProgress;
 $("sellerStatListings").textContent=mine.length;
 $("sellerOrdersTabCount").textContent=orders.length;
 renderSellerInventory();
 const recent=[...orders].sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,3);
 $("sellerRecentOrders").innerHTML=recent.length?recent.map(sellerOrderCard).join(""):'<div class="empty">No orders yet. Your buyer requests will appear here.</div>';
 $("sellerOverviewListings").innerHTML=mine.length?mine.slice(0,3).map(h=>`<article class="seller-overview-listing"><span class="seller-overview-thumb">${h.images?.[0]?`<img src="${esc(h.images[0])}" alt="">`:"🏡"}</span><span><b>${esc(h.name)}</b><small>${esc(h.type)} · ${h.images?.length||0} photos</small></span><strong>${money(h.price)}</strong></article>`).join(""):'<div class="empty">You haven’t published any houses yet.</div>';
 renderSellerOrders();
}
$("sellerOrderSearch")?.addEventListener("input",renderSellerOrders);
$("sellerOrderFilter")?.addEventListener("change",renderSellerOrders);
function sellerListings(){return houses.filter(h=>Number(h.sellerId??h.seller_id)===Number(currentUser?.id))}
function renderSellerInventory(){const el=$("sellerInventory");if(!el)return;const mine=sellerListings();el.innerHTML=mine.length?mine.map(h=>'<article class="seller-listing"><div class="seller-listing-thumb">'+(h.images?.[0]?'<img src="'+esc(h.images[0])+'" alt="">':'🏡')+'</div><div class="seller-listing-info"><b>'+esc(h.name)+'</b><span>'+money(h.price)+' · '+esc(h.type)+' · '+(h.images?.length||0)+' photos</span><small>'+esc(h.theme||"Custom theme")+'</small></div><div class="row"><button class="softbtn" onclick="editSellerHouse('+Number(h.id)+')">Edit</button><button class="danger" onclick="deleteHouse('+Number(h.id)+')">Remove</button></div></article>').join(""):'<div class="empty">You haven’t published any houses yet. Add your first listing.</div>'}
async function addSellerHouse(){const name=$("sName").value.trim(),price=Number($("sPrice").value);if(!name||!Number.isSafeInteger(price)||price<1)return toast("Enter a house name and whole-number price");if(!sellerPendingImages.length)return toast("Upload at least one valid house photo (up to 5 MB each)");try{const data=await apiFetch("/api/listings",{method:"POST",body:JSON.stringify({name,price,type:$("sType").value,theme:$("sTheme").value.trim()||"Custom build",desc:$("sDesc").value.trim()||"A pre-built Adopt Me house listing.",images:sellerPendingImages,availability:$("sAvailability")?.value||"Available"})});houses.unshift(data.listing);sellerPendingImages=[];$("sName").value=$("sPrice").value=$("sTheme").value=$("sDesc").value=$("sImages").value="";$("sellerUploadPreview").innerHTML="";$("sellerUploadStatus").textContent="";renderFilters();renderHouses();renderSellerInventory();toast("Your house listing is live ♡");sellerTab("listings",document.querySelector(".seller-tabs button:nth-child(2)"))}catch(e){$("sellerListingMessage").textContent=e.message}}
async function editSellerHouse(id){const h=houses.find(x=>Number(x.id)===Number(id));if(!h)return;const name=prompt("House name",h.name);if(name===null)return;const price=prompt("Price in PHP",h.price);if(price===null)return;const theme=prompt("Theme",h.theme||"Custom build");if(theme===null)return;const desc=prompt("Description",h.desc||"");if(desc===null)return;const availability=prompt("Availability: Available, Reserved, Sold, or On hold",h.availability||"Available");if(availability===null)return;if(!["Available","Reserved","Sold","On hold"].includes(availability))return toast("Choose a valid availability status");const n=Number(price);if(!name.trim()||!Number.isSafeInteger(n)||n<1)return toast("Enter a valid name and whole-number price");try{const data=await apiFetch("/api/listings/"+id,{method:"PATCH",body:JSON.stringify({name:name.trim(),price:n,type:h.type,theme:theme.trim(),desc:desc.trim(),images:h.images||[],availability})});houses=houses.map(x=>Number(x.id)===Number(id)?data.listing:x);renderFilters();renderHouses();renderSellerInventory();toast("Listing updated ♡")}catch(e){toast(e.message)}}
let sellerPendingImages=[];
async function fileToDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("Could not read an image file."));reader.readAsDataURL(blob)})}
async function compressListingImage(file){
  const MAX_FILE=5*1024*1024;
  if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type))throw new Error(file.name+": choose a PNG, JPG, WebP or GIF image.");
  if(file.size>MAX_FILE)throw new Error(file.name+": each original photo must be 5 MB or smaller.");
  let bitmap;
  try{bitmap=await createImageBitmap(file)}catch{throw new Error(file.name+": this image could not be opened. Try saving it as JPG or PNG.")}
  try{
    let edge=Math.min(1800,Math.max(bitmap.width,bitmap.height));
    const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext("2d");
    if(!ctx)throw new Error("Image optimization is unavailable in this browser.");
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const toBlob=quality=>new Promise(resolve=>canvas.toBlob(resolve,"image/webp",quality));
    let blob=null;
    for(const quality of [.84,.76,.68,.60]){blob=await toBlob(quality);if(blob&&blob.size<=1400*1024)break}
    if(!blob)throw new Error(file.name+": image optimization failed.");
    if(blob.size>1400*1024){
      const ratio=Math.sqrt((1400*1024)/blob.size)*.92;
      const w=Math.max(1,Math.round(canvas.width*ratio)),h=Math.max(1,Math.round(canvas.height*ratio));
      const smaller=document.createElement("canvas");smaller.width=w;smaller.height=h;
      const smallerCtx=smaller.getContext("2d");if(!smallerCtx)throw new Error("Image optimization is unavailable.");
      smallerCtx.drawImage(canvas,0,0,w,h);
      blob=await new Promise(resolve=>smaller.toBlob(resolve,"image/webp",.62));
    }
    if(!blob||blob.size>1400*1024)throw new Error(file.name+": could not optimize this photo enough. Please use a smaller image.");
    return await fileToDataUrl(blob);
  }finally{bitmap.close?.()}
}
async function prepareListingImages(fileList,previewId,statusId){
  const files=[...fileList];
  const status=$(statusId),preview=$(previewId);
  if(files.length>8){if(status)status.textContent="Choose up to 8 photos per listing.";if(preview)preview.innerHTML="";return null}
  if(!files.length){if(status)status.textContent="";if(preview)preview.innerHTML="";return []}
  if(status)status.textContent="Optimizing photos…";
  if(preview)preview.innerHTML="";
  const images=[];let total=0;
  try{
    for(let i=0;i<files.length;i++){
      if(status)status.textContent="Optimizing photo "+(i+1)+" of "+files.length+"…";
      const data=await compressListingImage(files[i]);
      const bytes=Math.floor((data.length-data.indexOf(",")-1)*3/4);
      if(total+bytes>2.7*1024*1024)throw new Error("The optimized gallery is too large. Use fewer photos or smaller originals (up to 8 photos, 5 MB each).");
      images.push(data);total+=bytes;
    }
    if(preview)preview.innerHTML=images.map((src,i)=>'<img src="'+src+'" alt="Optimized upload preview '+(i+1)+'">').join("");
    if(status)status.textContent=images.length+" photo"+(images.length===1?"":"s")+" ready · originals up to 5 MB each";
    return images;
  }catch(error){if(status)status.textContent=error.message;if(preview)preview.innerHTML="";return null}
}
$("sImages")?.addEventListener("change",async e=>{sellerPendingImages=[];sellerPendingImages=await prepareListingImages(e.target.files,"sellerUploadPreview","sellerUploadStatus")||[]});
async function setStatus(id,s){try{let data=await apiFetch(`/api/orders/${encodeURIComponent(id)}/status`,{method:"PATCH",body:JSON.stringify({status:s})}),i=orders.findIndex(x=>x.id===id);if(i>=0)orders[i]=data.order;renderAdmin();renderSeller();renderOrders();toast("Order status updated")}catch(e){toast(e.message);await loadServerOrders()}}
async function deleteHouse(id){showSiteConfirm({title:"Delete house listing?",message:"This listing will be removed from the shop. Existing orders will keep their saved house details.",confirmText:"Delete listing",onConfirm:async()=>{try{await apiFetch(`/api/listings/${id}`,{method:"DELETE",body:"{}"});houses=houses.filter(h=>h.id!==id);cart=cart.filter(i=>i.id!==id);save();updateCount();renderFilters();renderHouses();renderAdmin();toast("Listing removed")}catch(e){toast(e.message)}}})}
$("hImages").addEventListener("change",async e=>{pendingImages=[];pendingImages=await prepareListingImages(e.target.files,"uploadPreview","uploadStatus")||[]});
async function addHouse(){let name=$("hName").value.trim(),price=Number($("hPrice").value);if(!name||!Number.isSafeInteger(price)||price<=0)return toast("Enter a house name and whole-number price");if(!pendingImages.length)return toast("Upload at least one valid house photo (up to 5 MB each)");try{let data=await apiFetch("/api/listings",{method:"POST",body:JSON.stringify({name,price,type:$("hType").value,theme:$("hTheme").value.trim()||"Custom build",desc:$("hDesc").value.trim()||"A pre-built Adopt Me house listing.",images:pendingImages,availability:$("hAvailability")?.value||"Available"})});houses.unshift(data.listing);pendingImages=[];$("hName").value="";$("hPrice").value="";$("hTheme").value="";$("hDesc").value="";$("hImages").value="";$("uploadPreview").innerHTML="";$("uploadStatus").textContent="";renderFilters();renderHouses();renderAdmin();toast("House listing published ♡")}catch(e){toast(e.message)}}

function renderRecentShelf(){const el=$('recentlyViewedGrid');if(!el)return;let ids=[];try{ids=JSON.parse(localStorage.getItem('kalista_recently_viewed')||'[]')}catch{}const list=ids.map(id=>houses.find(h=>Number(h.id)===Number(id))).filter(Boolean).slice(0,4);el.innerHTML=list.length?list.map(h=>'<button class="recent-house" onclick="openHouseDetails('+Number(h.id)+')">'+(h.images?.[0]?'<img loading="lazy" decoding="async" src="'+esc(h.images[0])+'" alt="'+esc(h.name)+' house photo">':'<span>🏡</span>')+'<b>'+esc(h.name)+'</b><small>'+money(h.price)+'</small></button>').join(''):'<div class="empty">Your recently viewed houses will appear here.</div>'}
function rememberViewed(id){let ids=[];try{ids=JSON.parse(localStorage.getItem('kalista_recently_viewed')||'[]')}catch{}ids=[Number(id),...ids.filter(x=>Number(x)!==Number(id))].slice(0,12);localStorage.setItem('kalista_recently_viewed',JSON.stringify(ids))}
function openHouseDetails(id){const h=houses.find(x=>Number(x.id)===Number(id));if(!h)return;rememberViewed(id);renderRecentShelf();const photos=h.images||[],seller=h.seller||{};$('overlay').innerHTML='<div class="galleryback" onclick="if(event.target===this)closeOverlay()"><article class="house-detail-modal" role="dialog" aria-modal="true"><div class="row"><h2>'+esc(h.name)+'</h2><button class="softbtn" onclick="closeOverlay()">✕ Close</button></div><div class="detail-gallery photos-'+Math.min(photos.length||1,4)+'">'+(photos.length?photos.map((p,i)=>'<button class="detail-photo-button" type="button" onclick="openPhotoViewer('+Number(h.id)+','+i+')" aria-label="Enlarge photo '+(i+1)+' of '+photos.length+'"><img loading="lazy" decoding="async" src="'+esc(p)+'" alt="'+esc(h.name)+' photo '+(i+1)+'"><span aria-hidden="true">⌕</span></button>').join(''):'<div class="placeholder">🏡</div>')+'</div><div class="detail-meta"><span class="availability-pill">'+esc(h.availability||'Available')+'</span><span class="tag">'+esc(h.type)+'</span><span class="tag">'+esc(h.theme||'Custom theme')+'</span></div><div class="detail-columns"><div><h3>About this house</h3><p>'+esc(h.desc||'No additional description provided.')+'</p><h3>Included features</h3><p>Decorated house build as shown in the listing photos. Confirm specific furniture, rooms, and extras with the seller before ordering.</p></div><aside class="detail-buy"><b class="price">'+money(h.price)+'</b><small>Manual in-game handoff</small><p><b>Seller:</b> '+esc(seller.name||'Kalista Houses seller')+'</p>'+(seller.lastSeenAt?'<small class="muted">'+esc(presenceText(seller.online,seller.lastSeenAt))+'</small>':'')+'<button class="btn" '+((h.availability||'Available')!=='Available'?'disabled':'')+' onclick="closeOverlay();buyNow('+Number(h.id)+')">Request this house</button><button class="softbtn" onclick="toggleWishlist('+Number(h.id)+');openHouseDetails('+Number(h.id)+')">♡ Save to wishlist</button></aside></div></article></div>'}
function openPolicy(which){const docs={terms:['Terms of Service','Orders are requests until accepted by the seller. Confirm listing details before payment, provide an accurate Roblox username, and follow Roblox rules. Never share passwords or one-time codes.'],refund:['Refund Policy','This website does not collect payments. If the seller cannot provide the agreed house or the delivered build materially differs from the confirmed order, contact the seller through shop messages before marking the order complete. Keep transaction records and contact the shop administrator if unresolved.'],privacy:['Privacy Policy','The shop stores account details, Roblox username, contact information, messages, order history, and uploaded profile/listing images to operate the marketplace. Access is limited by account role. Never send passwords, payment PINs, or sensitive personal information through messages.'],checkout:['How buying works','1. Submit an order request; this website does not collect payment. 2. The seller reviews availability and confirms the order in your account messages. 3. Agree on payment method and amount through official shop messages. 4. Verify payment instructions with the shop administrator before sending money. 5. Arrange an in-game meeting and inspect the handoff. 6. Mark the order completed only after receiving the agreed house.']};const d=docs[which]||docs.terms;$('overlay').innerHTML='<div class="galleryback" onclick="if(event.target===this)closeOverlay()"><section class="policy-modal" role="dialog" aria-modal="true"><div class="row"><h2>'+d[0]+'</h2><button class="softbtn" onclick="closeOverlay()">✕</button></div><p>'+esc(d[1])+'</p><div class="notice">Safety reminder: only follow payment instructions confirmed through official Kalista Houses channels. This website does not collect or verify payments.</div></section></div>'}

function openGallery(id){galleryHouse=houses.find(h=>h.id===id);if(!galleryHouse)return;galleryIndex=0;renderGallery()}
function renderGallery(){let h=galleryHouse;if(!h)return;let imgs=h.images||[];$("overlay").innerHTML=`<div class="galleryback" onclick="if(event.target===this)closeOverlay()"><div class="gallery"><div class="row"><div><div class="eyebrow">house photo tour</div><h2 style="font:28px Georgia;margin:4px 0">${esc(h.name)}</h2></div><button class="softbtn" onclick="closeOverlay()">✕ Close</button></div><div class="gallerymain">${imgs[galleryIndex]?`<img src="${esc(imgs[galleryIndex])}" alt="House screenshot ${galleryIndex+1}">`:"🏡"}</div><div class="gallerythumbs">${imgs.map((src,i)=>`<img class="${i===galleryIndex?'selected':''}" src="${esc(src)}" onclick="galleryIndex=${i};renderGallery()" alt="Screenshot ${i+1}">`).join("")}</div><div class="row"><span class="muted">Photo ${galleryIndex+1} of ${imgs.length} · ${esc(h.type)} · ${esc(h.theme||"")}</span><b class="price">${money(h.price)}</b></div><p class="muted">${esc(h.desc)}</p><button class="btn" onclick="closeOverlay();addCart(${h.id})">Add this house to cart ♡</button></div></div>`;}
// ---- Roles, messages and notifications ----
let currentView="shop",activePartner=null,notifItems=[],threadCache=[],contactCache=[];
function applyRoleNav(){
  const role=currentUser?.role||"";
  document.querySelectorAll("[data-roles]").forEach(b=>{const allowed=b.dataset.roles.split(",");b.classList.toggle("hidden",!(allowed.includes("signedin")?!!currentUser:allowed.includes(role)))});
  if(!currentUser){$("notifCount").classList.add("hidden");activePartner=null;notifItems=[]}
  const denied=(["messages","notifications"].includes(currentView)&&!currentUser)||(currentView==="orders"&&role!=="buyer")||(currentView==="seller"&&!["seller","admin"].includes(role))||(currentView==="admin"&&role!=="admin");
  if(denied)navigate("shop");
}
async function refreshNotifications(){
  if(!currentUser)return;
  try{const data=await apiFetch("/api/notifications");notifItems=data.items;const badge=$("notifCount");badge.textContent=data.unread;badge.classList.toggle("hidden",!data.unread);if(currentView==="notifications")renderNotifications()}catch(e){}
}
function renderNotifications(){
  $("notificationList").innerHTML=notifItems.length?notifItems.map(n=>`<button class="panel notif${n.read?"":" unread"}" data-link="${esc(n.link)}"><span>${esc(n.body)}</span><small class="muted">${esc(fmtDate(n.date))}</small></button>`).join(""):'<div class="empty">No notifications yet ♡</div>';
}
function openLink(link){
  if(typeof link!=="string"||!link)return navigate("shop");
  if(link.startsWith("messages:")){
    const partnerId=Number(link.slice("messages:".length));
    if(Number.isSafeInteger(partnerId)&&partnerId>0){navigate("messages");openThread(partnerId)}
    else navigate("messages");
    return;
  }
  // Custom-house requests are submitted from the buyer flow; there is no separate buyer page.
  if(link==="custom-requests")return navigate("account");
  if(["shop","cart","orders","seller","account","admin","notifications","messages"].includes(link))return navigate(link);
  navigate("shop");
}
$("notificationList").addEventListener("click",e=>{const b=e.target.closest("[data-link]");if(b)openLink(b.dataset.link)});
$("markAllRead").addEventListener("click",async()=>{try{await apiFetch("/api/notifications/read-all",{method:"POST",body:"{}"});await refreshNotifications()}catch(e){toast(e.message)}});
$("clearNotifications")?.addEventListener("click",async()=>{
  if(!notifItems.length)return toast("No notifications to clear");
  showSiteConfirm({title:"Clear all notifications?",message:"All your notifications will be cleared from this account.",confirmText:"Clear notifications",onConfirm:async()=>{try{await apiFetch("/api/notifications/clear-all",{method:"POST",body:"{}"});await refreshNotifications();toast("Notifications cleared ♡")}catch(e){toast(e.message)}}});
});
async function loadThreads(){
  if(!currentUser)return;
  try{
    const data=await apiFetch("/api/messages/threads");
    threadCache=data.threads||[];contactCache=data.contacts||[];renderThreadLists();
  }catch(e){toast(e.message)}
}
["threadList","contactList"].forEach(id=>$(id).addEventListener("click",e=>{const b=e.target.closest("[data-partner]");if(b)openThread(Number(b.dataset.partner))}));
function messageAvatar(name,src){const safeName=esc((name||"?").slice(0,1).toUpperCase());return src?'<img class="thread-avatar thread-avatar-image" src="'+esc(src)+'" alt="'+esc(name||"Profile photo")+'" loading="lazy">':'<span class="thread-avatar">'+safeName+'</span>'}
function renderThreadLists(){
  const q=($("messageSearch")?.value||"").trim().toLowerCase();
  const threads=threadCache.filter(t=>[t.name,t.role,t.lastBody].some(v=>String(v||"").toLowerCase().includes(q)));
  $("threadList").innerHTML=threads.length?threads.map(t=>`<button class="threadbtn${t.userId===activePartner?" active":""}" data-partner="${t.userId}"><span class="thread-person">${messageAvatar(t.name,t.avatar)}<span class="thread-copy"><b>${esc(t.name)}</b>${presenceMarkup(t.online,t.lastSeenAt)}</span>${t.unread?`<span class="tag">${t.unread} new</span>`:""}</span><small class="thread-preview">${esc(t.lastBody||"Start a conversation")}</small></button>`).join(""):'<div class="empty">No matching conversations.</div>';
  const contacts=contactCache.filter(c=>[c.name,c.role].some(v=>String(v||"").toLowerCase().includes(q)));
  $("contactList").innerHTML=contacts.length?contacts.map(c=>`<button class="softbtn contact-choice" data-partner="${c.id}">${messageAvatar(c.name,c.avatar)}<span>${esc(c.name)}<small>${esc(c.role)}</small>${presenceMarkup(c.online,c.lastSeenAt)}</span></button>`).join(""):'<p class="muted">No contacts found. You can message sellers and admins here.</p>';
}
$("messageSearch")?.addEventListener("input",renderThreadLists);
async function loadChat(id,force=false){
  const data=await apiFetch(`/api/messages/with/${id}`);
  if(activePartner!==id)return;
  $("chatTitle").textContent=data.partner.name;const chatHead=$("chatTitle")?.parentElement;if(chatHead){let avatar=chatHead.querySelector(".chat-partner-avatar");if(!avatar){avatar=document.createElement("img");avatar.className="chat-partner-avatar";avatar.alt="";$("chatTitle").before(avatar)}avatar.src=data.partner.avatar||"";avatar.classList.toggle("hidden",!data.partner.avatar)}$("chatSubtitle").textContent=data.partner.role+" · "+presenceText(data.partner.online,data.partner.lastSeenAt);
  const log=$("chatLog"),nearBottom=log.scrollHeight-log.scrollTop-log.clientHeight<60;
  log.innerHTML=data.messages.length?data.messages.map(m=>{const raw=String(m.body||"");if(raw.startsWith("KH_IMAGE:")){const parts=raw.slice(9).split("\n");const src=parts.shift()||"";const caption=parts.join("\n");return `<div class="bubble ${m.mine?"mine":"theirs"}">${m.mine?"":(m.avatar?`<img class="message-sender-avatar" src="${esc(m.avatar)}" alt="">`:"")}<img class="chat-message-image" src="${esc(src)}" alt="Photo attachment" loading="lazy">${caption?`<div>${esc(caption)}</div>`:""}<small>${esc(fmtDate(m.date))}</small></div>`}return `<div class="bubble ${m.mine?"mine":"theirs"}">${m.mine?"":(m.avatar?`<img class="message-sender-avatar" src="${esc(m.avatar)}" alt="">`:"")}${esc(raw)}<small>${esc(fmtDate(m.date))}</small></div>`}).join(""):'<div class="chat-empty"><span>♡</span><b>Say hello!</b><p>This is the beginning of your conversation.</p></div>';
  if(force||nearBottom)log.scrollTop=log.scrollHeight;
}
function contactSeller(id){if(!currentUser){toast("Please sign in to contact the seller");navigate("account");return}navigate("messages");openThread(Number(id))}
function closeMobileConversation(){
  const view=$("messagesView");
  if(!view)return;
  view.classList.remove("conversation-open");
  document.body.classList.remove("mobile-chat-open");
  const selected=view.querySelector(".threadbtn.active");
  if(selected)selected.focus({preventScroll:true});
}
async function openThread(id){
  const partner=Number(id);
  if(!Number.isSafeInteger(partner)||partner<=0)return;
  activePartner=partner;
  const view=$("messagesView");
  if(window.matchMedia("(max-width: 760px)").matches){view?.classList.add("conversation-open");document.body.classList.add("mobile-chat-open")}
  else{view?.classList.remove("conversation-open");document.body.classList.remove("mobile-chat-open")}
  renderThreadLists();
  try{await loadChat(partner,true);loadThreads();refreshNotifications()}
  catch(e){if(window.matchMedia("(max-width: 760px)").matches){view?.classList.remove("conversation-open");document.body.classList.remove("mobile-chat-open")}toast(e.message)}
}
let pendingChatPhoto="";
$("chatPhoto")?.addEventListener("change",async e=>{
  const file=e.target.files?.[0];if(!file){pendingChatPhoto="";$("chatPhotoPreview").classList.add("hidden");return}
  if(!file.type.startsWith("image/")){toast("Please choose an image");e.target.value="";return}
  try{
    const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=reader.result};reader.onerror=reject;reader.readAsDataURL(file)});
    const canvas=document.createElement("canvas");const scale=Math.min(1,1000/Math.max(image.width,image.height));canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
    canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
    let quality=.72;pendingChatPhoto=canvas.toDataURL("image/jpeg",quality);
    while(pendingChatPhoto.length>125000&&quality>.35){quality-=.08;pendingChatPhoto=canvas.toDataURL("image/jpeg",quality)}
    if(pendingChatPhoto.length>125000)throw new Error("That photo is too large. Please choose a smaller image.");
    $("chatPhotoPreview").innerHTML='<img alt="Photo preview" src="'+pendingChatPhoto+'"><button type="button" class="softbtn" id="removeChatPhoto">Remove</button>';
    $("chatPhotoPreview").classList.remove("hidden");
  }catch(err){pendingChatPhoto="";e.target.value="";toast(err.message||"Could not load that photo")}
});
$("chatPhotoPreview")?.addEventListener("click",e=>{if(e.target.closest("#removeChatPhoto")){$("chatPhoto").value="";pendingChatPhoto="";$("chatPhotoPreview").classList.add("hidden");$("chatPhotoPreview").innerHTML=""}});
$("chatForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const input=$("chatInput"),sendButton=$("chatForm").querySelector('button[type="submit"]'),caption=input.value.trim();
  if(!activePartner)return toast("Pick someone to talk to first");
  if(!caption&&!pendingChatPhoto)return;
  const body=pendingChatPhoto?"KH_IMAGE:"+pendingChatPhoto+(caption?"\n"+caption:""):caption;
  try{sendButton.disabled=true;sendButton.textContent="Sending…";await apiFetch("/api/messages",{method:"POST",body:JSON.stringify({recipientId:activePartner,body})});input.value="";$("chatPhoto").value="";pendingChatPhoto="";$("chatPhotoPreview").classList.add("hidden");$("chatPhotoPreview").innerHTML="";await loadChat(activePartner,true);await loadThreads()}catch(err){toast(err.message)}finally{sendButton.disabled=false;sendButton.textContent="Send ♡"}
});
// Keep alerts and an open conversation fresh without reloading the page.
setInterval(()=>{if(!currentUser)return;refreshNotifications();if(currentView==="messages"){loadThreads();if(activePartner)loadChat(activePartner).catch(()=>{})}},15000);
setTimeout(refreshNotifications,800);
renderFilters();renderHouses();updateCount();initBackend().then(navigateFromLocation);






document.getElementById("customRequestForm")?.addEventListener("submit",async event=>{
  event.preventDefault();
  const message=document.getElementById("customRequestMessage");
  if(!currentUser){message.textContent="Please sign in with a buyer account before sending a custom request.";navigate("account");return}
  if(currentUser.role!=="buyer"){message.textContent="Custom house requests are available to buyer accounts.";return}
  const form=event.currentTarget,values=Object.fromEntries(new FormData(form).entries());
  values.budget=Number(values.budget); message.textContent="Sending your request…";
  try{await apiFetch("/api/custom-requests",{method:"POST",body:JSON.stringify(values)});form.reset();message.textContent="Your request has been received. ♡";toast("Custom request sent ♡")}
  catch(error){message.textContent=error.message}
});

/* Anyuak Music: keep the app's own files on the phone so it opens fast, while always checking for the newest version first. */
const V='am-shell-1';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('am-shell-')&&k!==V)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;let u;try{u=new URL(r.url)}catch(x){return}
  if(r.mode==='navigate'&&u.origin===location.origin){e.respondWith((async()=>{const c=await caches.open(V);
    try{const net=await Promise.race([fetch(r),new Promise((_,j)=>setTimeout(()=>j(new Error('slow')),4000))]);if(net&&net.ok)c.put(r,net.clone()).catch(()=>{});return net}
    catch(x){return (await c.match(r,{ignoreSearch:true}))||fetch(r)}})());return}
  const mine=u.origin===location.origin,stat=(mine&&/(^|&|\?)v=/.test(u.search))||(mine&&/\.(png|svg|ico|webmanifest)$/.test(u.pathname))||u.hostname==='www.gstatic.com'||u.hostname==='fonts.gstatic.com'||u.hostname==='fonts.googleapis.com';
  if(!stat)return;
  e.respondWith((async()=>{const c=await caches.open(V),hit=await c.match(r);if(hit)return hit;const net=await fetch(r);if(net&&(net.ok||net.type==='opaque'))c.put(r,net.clone()).catch(()=>{});return net})())});

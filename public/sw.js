import { syncWorkspace } from './sync.mjs?v=1';
const cacheName='ccash-offline-v2';
const assets=["/offline.html","/tokens.css","/components.css","/style.css?v=6","/app.mjs?v=12","/ledger.mjs?v=8","/sync.mjs?v=1","/pwa.js","/ccash-logo.png","/icon-192.png","/icon-512.png","/manifest.webmanifest","/icons/lucide--arrow-left-right.svg","/icons/lucide--banknote.svg","/icons/lucide--check.svg","/icons/lucide--chevron-left.svg","/icons/lucide--chevron-right.svg","/icons/lucide--credit-card.svg","/icons/lucide--download.svg","/icons/lucide--layout-dashboard.svg","/icons/lucide--lock-keyhole.svg","/icons/lucide--menu.svg","/icons/lucide--moon-star.svg","/icons/lucide--palette.svg","/icons/lucide--pencil.svg","/icons/lucide--piggy-bank.svg","/icons/lucide--plus.svg","/icons/lucide--receipt-text.svg","/icons/lucide--search.svg","/icons/lucide--shopping-cart.svg","/icons/lucide--sun.svg","/icons/lucide--target.svg","/icons/lucide--trash-2.svg","/icons/lucide--upload.svg","/icons/lucide--wallet.svg","/icons/lucide--x.svg"];
const shellKey='/__ccash_offline_shell';
async function rememberShell(response){
  if(response.ok&&response.headers.get('X-CCash-Offline-Shell')==='1'){
    const cache=await caches.open(cacheName);
    await cache.put(shellKey,response.clone());
  }
}
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(assets)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('ccash-offline-')&&key!==cacheName).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('message',event=>{
  if(event.data==='cache-shell')event.waitUntil(fetch('/',{credentials:'same-origin',cache:'no-store'}).then(rememberShell).catch(()=>{}));
});
self.addEventListener('sync',event=>{
  if(event.tag!=='ccash-sync')return;
  event.waitUntil(syncWorkspace({},undefined,false).then(async()=>{
    for(const client of await self.clients.matchAll({type:'window'}))client.postMessage('ccash-synced');
  }));
});
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
  if(request.mode==='navigate'){
    event.respondWith(fetch(request).then(async response=>{
      if(url.pathname==='/'||url.pathname==='/index.html')await rememberShell(response).catch(()=>{});
      return response;
    }).catch(async()=>((url.pathname==='/'||url.pathname==='/index.html')&&await caches.match(shellKey))||await caches.match('/offline.html')));
  }else if(assets.includes(url.pathname+url.search)){
    event.respondWith(caches.match(request).then(cached=>cached||fetch(request)));
  }
});

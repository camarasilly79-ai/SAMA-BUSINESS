const CACHE = "sama-business-shell-mobile-v125.4";

const BASE = self.registration.scope;
const SUPABASE_SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js";

const CORE_FILES = [
  "./",
  "./index.html",
  "./help.html",
  "./guide.html",
  "./journey1250.js?v=125.1",
  "./pilot.js?v=125.4",
  "./demo-guidee.html",
  "./terms.html",
  "./privacy.html",
  "./install.js?v=75",
  "./styles.css?v=release88",
  "./features.js?v=117.6",
  "./usage124.js",
  "./retention1248.js?v=124.8",
  "./relances1244.js?v=124.4",
  "./catalog1243.js?v=125.2",
  "./acquisition1245.js?v=124.5",
  "./app.js?v=124.7",
  "./commerce.js?v=118.2.1",
  "./compact-nav.js?v=118.1.1",
  "./compact-nav.css?v=118.1",
  "./quick-sale.js?v=118.2.1",
  "./quick-sale.css?v=116.6",
  "./mobile-tools.css?v=116.4",
  "./mobile-tools.js?v=124.9",
  "./sale-receipt.js?v=116.4",
  "./performance.js?v=109.7-i18n",
  "./performance.css?v=97",
  "./network-team.js?v=95",
  "./network-team.css?v=95",
  "./support.css?v=7",
  "./support.js?v=7",
  "./announcements.css?v=8",
  "./announcements.js?v=8",
  "./contact.js?v=8",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./assets/sama-business-logo.svg",
  "./assets/clean_modern_app_icon_style_logo_on_a_white_backgr.png"
];

const shell=new URL("./index.html",BASE).href;
const home=new URL("./",BASE).href;
const files=new Set(CORE_FILES.map(file=>new URL(file,BASE).href));
const optional=new Set(["./help.html","./guide.html","./terms.html","./privacy.html",
 "./assets/icon.svg","./assets/sama-business-logo.svg"].map(file=>new URL(file,BASE).href));
const required=[...files,SUPABASE_SDK_URL].filter(url=>url!==home&&!optional.has(url));
async function available(cache){
 return (await Promise.all(required.map(url=>cache.match(url)))).every(Boolean);
}
async function installShell(){
 const cache=await caches.open(CACHE);
 const urls=required.slice();
 async function worker(){
  while(urls.length){
   const url=urls.shift();
   const request=new Request(url,{cache:"reload",credentials:"omit",mode:"cors"});
   try{
    const response=await fetch(request);
    if(!response.ok||response.redirected)throw Error("Invalid shell asset");
    if(url!==shell&&url!==new URL("./demo-guidee.html",BASE).href&&/^text\/html/i.test(response.headers.get("Content-Type")||""))throw Error("Unexpected HTML asset");
    if(url===shell){
     const html=await response.clone().text();
     if(![...files].filter(f=>f.includes(".js?v=")||f.includes(".css?v=")).every(f=>html.includes(f.slice(BASE.length))))throw Error("Inconsistent release");
    }
    await cache.put(url,response);
   }catch(error){
    // Only reuse an identically versioned dependency. Never mix HTML versions.
    const prior=url!==shell&&(url===SUPABASE_SDK_URL||new URL(url).searchParams.has("v"))&&await caches.match(url);
    if(!prior)throw error;
    await cache.put(url,prior);
   }
  }
 }
 await Promise.all(Array.from({length:5},worker));
 if(!await available(cache))throw Error("Incomplete shell");
 await self.skipWaiting();
}
self.addEventListener("install",event=>event.waitUntil(installShell()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
 await self.clients.claim();
 const cache=await caches.open(CACHE);
 await Promise.all([...optional].map(url=>cache.add(url).catch(()=>{})));
 await Promise.all((await caches.keys()).filter(k=>k.startsWith("sama-business-shell-")&&k!==CACHE).map(k=>caches.delete(k)));
})()));
self.addEventListener("message",event=>{
 if(event.data!=="check-119.1.1"||!event.ports[0])return;
 event.waitUntil(caches.open(CACHE).then(available).then(ok=>event.ports[0].postMessage(ok?"ready-119.1.1":"missing")));
});
self.addEventListener("fetch",event=>{
 const request=event.request;
 if(request.method!=="GET")return;
 const url=new URL(request.url);
 // Only public, known assets. Never store account, reset or payment URLs.
 const path=url.origin+url.pathname;
 const entry=request.mode==="navigate"&&(path===home||path===shell);
 const key=entry?shell:url.href;
 if(!files.has(key)&&key!==SUPABASE_SDK_URL)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  const saved=await cache.match(key);
  if(saved)return saved;
  const response=await fetch(entry?new Request(shell,{cache:"reload"}):request);
  if(response.ok&&!response.redirected)await cache.put(key,response.clone()).catch(()=>{});
  return response;
 })());
});

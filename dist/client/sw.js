const SCOPE=encodeURIComponent(self.registration.scope)
const SHELL_CACHE='reel-shell-'+SCOPE+'-v16'
const MEDIA_CACHE='reel-media-'+SCOPE+'-v1'
const SHELL_FILES=[
 './',
 './index.html',
 './app.js',
 './auth-config.js',
 './auth.js',
 './admin.js',
 './nav-config.js',
 './features.js',
 './stats-config.js',
 './stats.js',
 './catalog.js',
 './yt-map.js',
 './series.js',
 './tailwind.js',
 './chart.js',
 './lucide.js',
 './manifest.webmanifest',
 './icon-192.png',
 './icon-512.png',
 './apple-touch-icon.png'
]
const SHELL_NAMES=new Set(['','index.html','app.js','auth-config.js','auth.js','admin.js','nav-config.js','features.js','stats-config.js','stats.js','catalog.js','yt-map.js','series.js','manifest.webmanifest'])
const MAX_MEDIA=60

self.addEventListener('install',e=>{
 e.waitUntil(caches.open(SHELL_CACHE).then(c=>c.addAll(SHELL_FILES)).then(()=>self.skipWaiting()))
})

self.addEventListener('activate',e=>{
 e.waitUntil(
  caches.keys().then(keys=>Promise.all(
   keys.filter(k=>(k.startsWith('reel-shell-')||k.startsWith('reel-media-'))&&k!==SHELL_CACHE&&k!==MEDIA_CACHE).map(k=>caches.delete(k))
  )).then(()=>self.clients.claim())
 )
})

async function trimMediaCache(){
 const c=await caches.open(MEDIA_CACHE)
 const keys=await c.keys()
 for(let i=0;i<keys.length-MAX_MEDIA;i++)await c.delete(keys[i])
}

async function networkFirst(req){
 const cache=await caches.open(SHELL_CACHE)
 try{
  const res=await fetch(req.url,{cache:'no-cache'})
  if(res&&res.ok)cache.put(req,res.clone())
  return res
 }catch(err){
  const cached=await cache.match(req,{ignoreSearch:true})
  if(cached)return cached
  if(req.mode==='navigate'){
   const fallback=await cache.match('./index.html')
   if(fallback)return fallback
  }
  throw err
 }
}

async function cacheFirstMedia(req){
 const cache=await caches.open(MEDIA_CACHE)
 const cached=await cache.match(req)
 const net=fetch(req).then(async res=>{
  if(res&&res.ok){
   await cache.put(req,res.clone())
   await trimMediaCache()
  }
  return res
 }).catch(()=>null)
 if(cached)return cached
 const res=await net
 if(res)return res
 return caches.match(req)
}

self.addEventListener('fetch',e=>{
 const req=e.request
 if(req.method!=='GET'||req.headers.has('range'))return
 const url=new URL(req.url)
 if(url.origin!==self.location.origin)return
 if(url.pathname.includes('/api/')||url.pathname.endsWith('.mp4'))return
 const base=url.pathname.split('/').pop()||''
 if(req.mode==='navigate'||SHELL_NAMES.has(base)){
  e.respondWith(networkFirst(req))
  return
 }
 if(/\.(js|jpg|png|webmanifest)$/i.test(base)){
  e.respondWith(cacheFirstMedia(req))
 }
})

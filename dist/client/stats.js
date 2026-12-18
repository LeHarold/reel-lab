function countOnline(presence,nowMs,activeWindowMs,stalePruneMs){
 let online=0,stale=[]
 if(!presence||typeof presence!=='object')return {online:0,stale}
 for(const [k,v] of Object.entries(presence)){
  const t=v&&typeof v.t==='number'?v.t:NaN
  if(!Number.isFinite(t))continue
  const age=nowMs-t
  if(age<=activeWindowMs&&age>=-60000)online++
  else if(age>stalePruneMs)stale.push(k)
 }
 return {online,stale}
}

function initSiteStats({config,fetchFn,doc=document,win=window}={}){
 const box=doc?.getElementById?.('siteStats'),onEl=doc?.getElementById?.('onlineCount'),vwEl=doc?.getElementById?.('viewCount')
 const base=(config?.firebaseDbUrl||'').replace(/\/+$/,'')
 if(!box||!base||win?.location?.protocol==='file:'||typeof fetchFn!=='function'){
  if(box)box.className='site-stats offline'
  return {stop(){},sync(){return Promise.resolve()}}
 }
 const getSess=(k,d='')=>{try{return win.sessionStorage?.getItem(k)||d}catch(e){console.warn('stats session read failed',e);return d}}
 const setSess=(k,v)=>{try{win.sessionStorage?.setItem(k,v)}catch(e){console.warn('stats session write failed',e)}}
 let sid=getSess('reel_sid','').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,24)
 if(!sid){sid='u'+Math.random().toString(36).slice(2,12)+Date.now().toString(36).slice(-4);setSess('reel_sid',sid)}
 const reqJson=async(url,opts={})=>{
  const ctrl=typeof AbortController!=='undefined'?new AbortController():null
  const tid=ctrl?setTimeout(()=>ctrl.abort(),config.timeoutMs||8000):null
  try{
   const res=await fetchFn(url,ctrl?{...opts,signal:ctrl.signal}:opts)
   if(!res.ok)throw Error('HTTP '+res.status)
   return res.json()
  }finally{if(tid)clearTimeout(tid)}
 }
 const fmt=n=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('zh-Hant'):'—'
 const syncViews=async()=>{
  try{
   const viewed=getSess('reel_viewed','')==='1'
   const val=viewed
    ?await reqJson(`${base}/stats/views.json`)
    :await reqJson(`${base}/stats/views.json`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({'.sv':{increment:1}})})
   if(!viewed)setSess('reel_viewed','1')
   if(vwEl)vwEl.textContent=fmt(val)
  }catch(e){console.warn('stats views failed',e)}
 }
 const beat=async()=>{
  try{
   const res=await reqJson(`${base}/presence/${sid}.json`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:{'.sv':'timestamp'}})})
   const nowMs=typeof res?.t==='number'?res.t:Date.now()
   const all=await reqJson(`${base}/presence.json`)
   const {online,stale}=countOnline(all,nowMs,config.activeWindowMs||120000,config.stalePruneMs||180000)
   if(onEl)onEl.textContent=fmt(Math.max(1,online))
   box.className='site-stats'
   for(const k of stale.slice(0,3))fetchFn(`${base}/presence/${encodeURIComponent(k)}.json`,{method:'DELETE'}).catch(e=>console.warn('stats prune failed',e))
  }catch(e){console.warn('stats heartbeat failed',e);box.className='site-stats offline'}
 }
 const onVis=()=>{if(!doc.hidden)beat()}
 const onHide=()=>{fetchFn(`${base}/presence/${sid}.json`,{method:'DELETE',keepalive:true}).catch(e=>console.warn('stats leave failed',e))}
 const hb=typeof setInterval==='function'?setInterval(()=>{if(!doc.hidden)beat()},config.heartbeatMs||45000):null
 doc.addEventListener?.('visibilitychange',onVis)
 win.addEventListener?.('pagehide',onHide)
 const ready=Promise.all([syncViews(),beat()])
 return {
  ready,
  beat,
  syncViews,
  stop(){
   if(hb)clearInterval(hb)
   doc.removeEventListener?.('visibilitychange',onVis)
   win.removeEventListener?.('pagehide',onHide)
  }
 }
}

if(typeof window!=='undefined'&&typeof fetch==='function'&&typeof statsConfig!=='undefined'){
 initSiteStats({config:statsConfig,fetchFn:fetch.bind(window),doc:document,win:window})
}

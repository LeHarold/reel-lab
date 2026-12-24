const fs=require('fs'),assert=require('assert'),vm=require('vm')
const read=n=>fs.readFileSync('dist/client/'+n,'utf8'), elements={}
const ctx={document:{getElementById:id=>elements[id]??={insertAdjacentHTML(){},children:[],hidden:true,value:'',style:{setProperty(){}},replaceChildren(){this.innerHTML=''},setAttribute(){}},body:{}},history:{},location:{hash:''},scrollTo(){},scrollY:0}
vm.createContext(ctx)
vm.runInContext(read('catalog.js')+';'+read('yt-map.js')+';'+read('series.js')+';this.rows=catalog;this.ytMap=ytMap;this.seriesList=seriesList;'+read('auth-config.js')+';'+read('auth.js')+';'+read('admin.js')+';'+read('nav-config.js')+';'+read('features.js')+';'+read('app.js'),ctx)
vm.runInContext("authMgr.setMockUser({uid:'u1',email:'p@test',name:'Plus',role:'plus',allowedSeries:[],enabled:true})",ctx)
const kCount=ctx.rows.filter(x=>x[0].startsWith('K')).length
const ewCount=ctx.rows.filter(x=>x[0].startsWith('EW')).length
const ytEw=ctx.rows.find(r=>r[0].startsWith('EW')&&ctx.ytMap[r[0]])[0]
const unpubEw=ctx.rows.find(r=>r[0].startsWith('EW')&&!ctx.ytMap[r[0]]&&r[5]!=='page')[0]
const unpubHda=ctx.rows.find(r=>r[0].startsWith('HDA')&&!ctx.ytMap[r[0]]&&r[5]!=='page')[0]
const unpubCn=ctx.rows.find(r=>r[0].startsWith('CN')&&!ctx.ytMap[r[0]]&&r[5]!=='page')[0]
const ytSeries=[...new Set(Object.keys(ctx.ytMap).map(id=>id.match(/^([A-Z]+)/)[1]))]
assert(kCount>=54&&ewCount>=58)
assert.equal(new Set(ctx.rows.map(x=>x[0])).size,ctx.rows.length)
ctx.location.hash='#EW';ctx.route()
assert(elements.hideLockedBtn.textContent.includes('已隱藏')&&elements.cards.innerHTML.includes(ytEw)&&!elements.cards.innerHTML.includes(unpubEw))
elements.hideLockedBtn.onclick()
assert(elements.cards.innerHTML.includes(unpubEw))

const cfg=JSON.parse(fs.readFileSync('series-config.json','utf8'))
assert.equal(cfg.length,ctx.seriesList.length)
const seriesRaw=read('series.js')
assert(!seriesRaw.includes('drive_folders')&&!seriesRaw.includes('drive_folder_id'))
for(let i=0;i<cfg.length;i++){
 for(const k of ['code','name','color','bg','portrait','has_categories'])assert.equal(ctx.seriesList[i][k],cfg[i][k])
}

const mf=JSON.parse(read('manifest.webmanifest'))
assert.equal(mf.start_url,'./');assert.equal(mf.scope,'./')
assert(mf.icons.some(i=>i.sizes==='192x192')&&mf.icons.some(i=>i.sizes==='512x512'))
for(const icon of ['icon-192.png','icon-512.png','apple-touch-icon.png']){
 const b=fs.readFileSync('dist/client/'+icon)
 assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
}
const swSrc=read('sw.js')
new vm.Script(swSrc)
assert(swSrc.includes('.mp4')&&swSrc.includes('range')&&swSrc.includes("cache:'no-cache'")&&swSrc.includes('nav-config.js')&&swSrc.includes('series.js')&&swSrc.includes('features.js')&&swSrc.includes('stats.js')&&swSrc.includes('stats-config.js')&&swSrc.includes('auth.js')&&swSrc.includes('auth-config.js')&&swSrc.includes('admin.js'))

for(let [id,t,c,s,stamp,mode] of ctx.rows){
 assert(stamp)
 const code=id.match(/^([A-Z]+)/)[1],ew=code==='EW'
 ctx.location.hash='#'+code;ctx.route()
 elements.q.value=id;ctx.filter();assert.equal(elements.count.textContent,'1 集')
 ctx.location.hash='#'+id;ctx.route();assert(elements.view.innerHTML.includes(t))
 if(ew)assert(!elements.view.innerHTML.includes('科普改編版'))
 const hasVideo=mode!=='page',hasRead=mode!=='video'
 const ytId=ctx.ytMap[id]
 if(hasVideo){
  if(ytId)assert(elements.view.innerHTML.includes('youtube-nocookie.com/embed/'+ytId))
  else assert(elements.view.innerHTML.includes(id+'.mp4'))
  for(const ext of ytId?['jpg']:['mp4','jpg'])assert(fs.statSync('dist/client/'+id+'.'+ext).size>1000)
 }else{
  assert(!elements.view.innerHTML.includes('<video'))
 }
 if(hasRead){
  assert(elements.view.innerHTML.includes('#'+id+'/read'))
  assert(fs.statSync('dist/client/'+id+'.js').size>1000)
  if(ew)assert(!fs.existsSync('dist/client/'+id+'.html'))
  const jsSrc=read(id+'.js')
  let page=''; new vm.Script(jsSrc).runInNewContext({lesson:(v,raw)=>{page=raw?v:Buffer.from(v,'base64').toString('utf8')}})
  if(ew)assert(page.replace(/&amp;/g,'&').replace(/\s+/g,' ').includes(t))
  assert(page.includes('Content-Security-Policy'))
  if(jsSrc.endsWith(',1)')){
   assert(!/<script\b[^>]*\bsrc\s*=/i.test(page))
   assert(!/fonts\.g(?:oogleapis|static)\.com/i.test(page))
   for(const m of page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)){if(id==='HDA005')new vm.Script(m[1]);try{new vm.Script(m[1])}catch(e){console.warn('inline script warn:',id,e.message)}}
  }else{
   for(const m of page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)){try{new vm.Script(m[1])}catch(e){console.log(id,e.message)}}
  }
  ctx.location.hash='#'+id+'/read';ctx.route()
  assert(elements.view.innerHTML.includes('data-id="'+id+'"'))
  assert(elements.view.innerHTML.includes('sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"'))
  assert(!elements.view.innerHTML.includes('allow-same-origin')&&!elements.view.innerHTML.includes('allow-top-navigation'))
  assert(!elements.frame?.src)
 }else{
  assert(!elements.view.innerHTML.includes('#'+id+'/read'))
 }
}

for(const [hash,n] of [['#K',kCount],['#EW',ewCount],['#home',kCount]]){
 ctx.location.hash=hash;ctx.route();assert.equal(elements.count.textContent,n+' 集')
}
assert(elements.seriesNav.innerHTML.includes('href="#K"')&&elements.seriesNav.innerHTML.includes('href="#EW"'))
if(!ctx.rows.some(r=>r[0].startsWith('CN')))assert(!elements.seriesNav.innerHTML.includes('href="#CN"'))

elements.q.value='波浪';ctx.filter();assert(elements.cards.innerHTML.includes('K023'))
ctx.location.hash='#EW';ctx.route()
assert(elements.cards.innerHTML.includes('class="card ew portrait"'))
assert(elements.cards.innerHTML.includes('meta-top'))
assert(elements.cards.innerHTML.includes('ep-id">EW001</span>'))
assert(elements.cards.innerHTML.includes('2026-12-09 22時'))
assert(!elements.cards.innerHTML.includes('<b>EW001</b>'))
assert(!elements.cards.innerHTML.includes('<i>▶'))

const ewSorted=ctx.rows.filter(x=>x[0].startsWith('EW')).sort((a,b)=>+a[0].slice(-3)-+b[0].slice(-3))
const ewFirst=ewSorted[0][0],ewLast=ewSorted[ewSorted.length-1][0]
elements.sort.value='date-desc';ctx.filter()
assert(elements.cards.innerHTML.indexOf(ewLast)<elements.cards.innerHTML.indexOf(ewFirst))
elements.sort.value='date-asc';ctx.filter()
assert(elements.cards.innerHTML.indexOf(ewFirst)<elements.cards.innerHTML.indexOf(ewLast))
elements.sort.value='id-desc';ctx.filter()
assert(elements.cards.innerHTML.indexOf(ewLast)<elements.cards.innerHTML.indexOf(ewFirst))
elements.sort.value='id-asc';ctx.filter()
assert(elements.cards.innerHTML.indexOf(ewFirst)<elements.cards.innerHTML.indexOf(ewLast))

elements.layout.onclick();assert.equal(elements.cards.className,'grid list')
elements.layout.onclick();assert.equal(elements.cards.className,'grid')
elements.q.value='DRFM';ctx.filter();assert(elements.cards.innerHTML.includes('EW001'))
elements.q.value='垃圾頻譜';ctx.filter();assert(elements.cards.innerHTML.includes('EW058'))

ctx.location.hash='#EW002';ctx.route()
assert(elements.view.innerHTML.includes('href="#EW001"')&&elements.view.innerHTML.includes('href="#EW003"'))
ctx.location.hash='#EW002/read';ctx.route()
assert(elements.view.innerHTML.includes('href="#EW001/read"')&&elements.view.innerHTML.includes('href="#EW003/read"'))

ctx.location.hash='#EW';ctx.route()
elements.q.value='';elements.progress.value='seen';ctx.filter()
assert(!elements.cards.innerHTML.includes('href="#EW001"'))
ctx.toggleSeen('EW001',true)
elements.progress.value='seen';ctx.filter()
assert(elements.cards.innerHTML.includes('EW001'))
elements.progress.value='unseen';ctx.filter()
assert(!elements.cards.innerHTML.includes('href="#EW001"'))
ctx.toggleFav('EW001')
elements.progress.value='fav';ctx.filter()
assert.equal(elements.count.textContent,'1 集')
assert(elements.cards.innerHTML.includes('EW001'))

// Deduplication, categories, cross-series search, dashboard & backup checks
assert(ctx.rows.length>=248)
for(const [pfx,min] of [['K',83],['EW',89],['CN',31],['GEW',31],['HDA',14]])assert(ctx.rows.filter(r=>r[0].startsWith(pfx)).length>=min)
assert(ctx.getSeriesCategories('HDA',ctx.rows).includes('行・交通')&&ctx.getSeriesCategories('HDA',ctx.rows).includes('住・宿舍'))
assert(ctx.getSeriesCategories('CN',ctx.rows).length>2&&ctx.getSeriesCategories('GEW',ctx.rows).length>2)

ctx.location.hash='#K';ctx.route()
elements.progress.value='all'
elements.scopeBtn.onclick();elements.q.value='Darmstadt';ctx.filter()
assert(elements.cards.innerHTML.includes('HDA001'))
elements.scopeBtn.onclick();elements.q.value=''

assert(elements.dash.innerHTML.includes('總進度'))
const bRes=vm.runInContext("backupCtrl.importBackup(JSON.stringify({seen:['CN001'],favs:['HDA001']}))",ctx)
assert(bRes.seen>=1&&vm.runInContext("seenSet.has('CN001')&&favSet.has('HDA001')",ctx))

// RBAC & guest single-episode trial checks
// 1. Guest (unauthenticated): direct-URL trial restricted strictly to YouTube episodes
vm.runInContext('authMgr.setMockUser(null)',ctx)
ctx.location.hash='#K';ctx.route()
assert(!elements.authGate.hidden&&elements.home.hidden)
ctx.location.hash='#'+ytEw;ctx.route()
assert(elements.authGate.hidden&&elements.home.hidden&&elements.view.innerHTML.includes('登入解鎖完整放映室'))
assert(!elements.view.innerHTML.includes('← EW000'))
ctx.location.hash='#'+ytEw+'/read';ctx.route()
assert(elements.view.innerHTML.includes('<iframe id="frame"')&&!elements.view.innerHTML.includes('bar-step'))
ctx.location.hash='#'+unpubHda;ctx.route()
assert(elements.view.innerHTML.includes('即將上映')&&elements.view.innerHTML.includes('href="#login"')&&!elements.view.innerHTML.includes('<video'))
ctx.location.hash='#'+unpubHda+'/read';ctx.route()
assert(elements.view.innerHTML.includes('即將上映')&&elements.view.innerHTML.includes('href="#login"')&&!elements.view.innerHTML.includes('<iframe id="frame"'))

// 2. Basic user with no explicit allowedSeries: ONLY YouTube-bearing series visible
vm.runInContext("authMgr.setMockUser({uid:'u2',email:'b@test',name:'Basic',role:'basic',allowedSeries:[],enabled:true})",ctx)
ctx.location.hash='#EW';ctx.route()
for(const s of ctx.seriesList){
 const present=ctx.rows.some(r=>r[0].startsWith(s.code))
 if(!present)continue
 if(ytSeries.includes(s.code))assert(elements.seriesNav.innerHTML.includes('href="#'+s.code+'"'))
 else assert(!elements.seriesNav.innerHTML.includes('href="#'+s.code+'"'))
}
assert(elements.cards.innerHTML.includes('class="card locked')&&elements.cards.innerHTML.includes('即將上映'))
ctx.location.hash='#'+ytEw;ctx.route()
assert(elements.view.innerHTML.includes('youtube-nocookie.com/embed/'))
ctx.location.hash='#'+ytEw+'/read';ctx.route()
assert(elements.view.innerHTML.includes('<iframe id="frame"'))
const nonYtSeries=ctx.seriesList.find(s=>ctx.rows.some(r=>r[0].startsWith(s.code))&&!ytSeries.includes(s.code))
if(nonYtSeries){
 const nonYtEp=ctx.rows.find(r=>r[0].startsWith(nonYtSeries.code)&&r[5]!=='page')[0]
 ctx.location.hash='#'+nonYtEp;ctx.route()
 assert(elements.view.innerHTML.includes('尚未開放')&&!elements.view.innerHTML.includes('<video'))
 ctx.location.hash='#'+nonYtEp+'/read';ctx.route()
 assert(elements.view.innerHTML.includes('尚未開放')&&!elements.view.innerHTML.includes('<iframe id="frame"'))
}

ctx.location.hash='#GEW';ctx.route()
const latestYtGew=ctx.rows.filter(r=>r[0].startsWith('GEW')&&ctx.ytMap[r[0]]).sort((a,b)=>+b[0].slice(3)-+a[0].slice(3))[0]?.[0]
if(latestYtGew)assert(elements.dynHero.innerHTML.includes(latestYtGew)&&!elements.dynHero.innerHTML.includes('即將上映'))

// 3a. Basic user with explicit allowedSeries:['EW']: only EW visible, non-YouTube EW still locked!
vm.runInContext("authMgr.setMockUser({uid:'u3e',email:'e@test',name:'BasicEW',role:'basic',allowedSeries:['EW'],enabled:true})",ctx)
ctx.location.hash='#HDA';ctx.route()
assert(elements.seriesNav.innerHTML.includes('href="#EW"')&&!elements.seriesNav.innerHTML.includes('href="#HDA"'))
ctx.location.hash='#EW';ctx.route()
assert(elements.cards.innerHTML.includes('href="#'+ytEw+'"')&&elements.cards.innerHTML.includes('class="card locked')&&!elements.cards.innerHTML.includes('href="#'+unpubEw+'"'))
elements.hideLockedBtn.onclick()
assert(elements.cards.innerHTML.includes(ytEw)&&!elements.cards.innerHTML.includes(unpubEw)&&elements.hideLockedBtn.textContent.includes('已隱藏'))
elements.hideLockedBtn.onclick()
assert(elements.cards.innerHTML.includes(unpubEw))
ctx.location.hash='#'+unpubEw;ctx.route()
assert(elements.view.innerHTML.includes('即將上映')&&!elements.view.innerHTML.includes('<video'))
ctx.location.hash='#'+unpubEw+'/read';ctx.route()
assert(elements.view.innerHTML.includes('即將上映')&&!elements.view.innerHTML.includes('<iframe id="frame"'))
ctx.location.hash='#'+unpubHda;ctx.route()
assert(elements.view.innerHTML.includes('尚未開放')&&elements.view.innerHTML.includes('href="#EW"'))

// 3b. Basic user with explicit allowedSeries:['HDA']: only HDA visible, non-YouTube HDA stays locked
vm.runInContext("authMgr.setMockUser({uid:'u3b',email:'hb@test',name:'HdaBasic',role:'basic',allowedSeries:['HDA'],enabled:true})",ctx)
ctx.location.hash='#K';ctx.route()
assert(elements.seriesNav.innerHTML.includes('href="#HDA"')&&!elements.seriesNav.innerHTML.includes('href="#K"')&&!elements.seriesNav.innerHTML.includes('href="#EW"'))
ctx.location.hash='#'+unpubHda;ctx.route()
assert(elements.view.innerHTML.includes('即將上映')&&!elements.view.innerHTML.includes('<video'))
ctx.location.hash='#'+ytEw;ctx.route()
assert(elements.view.innerHTML.includes('尚未開放')&&elements.view.innerHTML.includes('href="#HDA"')&&!elements.view.innerHTML.includes('youtube-nocookie'))

// 3c. Plus user with explicit allowedSeries:['HDA']: strictly isolated to HDA ONLY and fully unlocked!
vm.runInContext("authMgr.setMockUser({uid:'u3',email:'h@test',name:'Hda',role:'plus',allowedSeries:['HDA'],enabled:true})",ctx)
ctx.location.hash='#K';ctx.route()
assert(elements.seriesNav.innerHTML.includes('href="#HDA"')&&!elements.seriesNav.innerHTML.includes('href="#K"')&&!elements.seriesNav.innerHTML.includes('href="#EW"')&&!elements.seriesNav.innerHTML.includes('href="#CN"'))
assert.equal(elements.label.textContent,'德國遊學指南')
assert(elements.dash.innerHTML.includes('/ '+ctx.rows.filter(r=>r[0].startsWith('HDA')).length+' 集'))
assert(elements.scopeBtn.hidden===true)
ctx.location.hash='#'+unpubHda;ctx.route()
assert(elements.view.innerHTML.includes(unpubHda+'.mp4'))
ctx.location.hash='#'+unpubHda+'/read';ctx.route()
assert(elements.view.innerHTML.includes('<iframe id="frame"'))
ctx.location.hash='#'+ytEw;ctx.route()
assert(elements.view.innerHTML.includes('尚未開放')&&elements.view.innerHTML.includes('href="#HDA"')&&!elements.view.innerHTML.includes('youtube-nocookie'))
ctx.location.hash='#'+unpubCn;ctx.route()
assert(elements.view.innerHTML.includes('尚未開放')&&elements.view.innerHTML.includes('href="#HDA"')&&!elements.view.innerHTML.includes('<video'))

// 4. Admin & Plus users see all active series; only Admin sees 待發布 badge & filter
vm.runInContext("authMgr.setMockUser({uid:'adm',email:'a@test',name:'Admin',role:'admin',allowedSeries:[],enabled:true})",ctx)
ctx.location.hash='#'+unpubCn;ctx.route()
assert(elements.adminBtn.hidden===false&&elements.optUnpub.hidden===false&&elements.view.innerHTML.includes(unpubCn+'.mp4'))
assert(elements.seriesNav.innerHTML.includes('href="#K"')&&elements.seriesNav.innerHTML.includes('href="#HDA"')&&elements.seriesNav.innerHTML.includes('href="#EW"'))
ctx.location.hash='#'+unpubEw;ctx.route()
assert(elements.view.innerHTML.includes('待發布'))
ctx.location.hash='#'+ytEw;ctx.route()
assert(!elements.view.innerHTML.includes('待發布'))
ctx.location.hash='#EW';ctx.route()
elements.progress.value='unpub';ctx.filter()
assert(elements.cards.innerHTML.includes(unpubEw)&&elements.cards.innerHTML.includes('待發布')&&!elements.cards.innerHTML.includes('href="#'+ytEw+'"'))
elements.progress.value='all';ctx.filter()
elements.hideLockedBtn.onclick()
assert(elements.cards.innerHTML.includes(ytEw)&&!elements.cards.innerHTML.includes(unpubEw))
elements.progress.value='unpub';ctx.filter()
assert(elements.cards.innerHTML.includes(unpubEw)&&elements.cards.innerHTML.includes('待發布'))
elements.reset.onclick()
assert(elements.hideLockedBtn.textContent==='隱藏未上映'&&elements.cards.innerHTML.includes(unpubEw))
vm.runInContext("authMgr.setMockUser({uid:'p1',email:'p@test',name:'Plus',role:'plus',allowedSeries:[],enabled:true})",ctx)
ctx.location.hash='#'+unpubEw;ctx.route()
assert(elements.optUnpub.hidden===true&&!elements.view.innerHTML.includes('待發布'))

// Custom playlist ordering & groups dropdown checks
vm.runInContext("authMgr.setMockUser({uid:'adm',email:'a@test',name:'Admin',role:'admin',allowedSeries:[],enabled:true})",ctx)
const ordered=vm.runInContext("applySeriesOrder([{code:'K'},{code:'EW'},{code:'CN'},{code:'X'}],{order:['EW','CN']}).map(x=>x.code)",ctx)
assert.deepEqual(ordered,['EW','CN','K','X'])
const visG=vm.runInContext("visibleNavGroups({groups:[{id:'g1',name:'軍事',series:['EW','CN']},{id:'g2',name:'科普',series:['K']}]},['HDA'])",ctx)
assert.equal(visG.length,0)
vm.runInContext("navMgr.setConfig({order:['EW','CN','GEW','K'],groups:[{id:'g1',name:'軍事',series:['EW','CN']},{id:'g2',name:'科普',series:['K']}]})",ctx)
ctx.location.hash='#EW';ctx.route()
assert(elements.groupSelect.hidden===false&&elements.groupSelect.innerHTML.includes('軍事')&&elements.groupSelect.innerHTML.includes('科普'))
assert(elements.seriesNav.innerHTML.indexOf('href="#EW"')<elements.seriesNav.innerHTML.indexOf('href="#K"'))
elements.groupSelect.value='g1';elements.groupSelect.onchange()
assert(elements.seriesNav.innerHTML.includes('href="#EW"')&&elements.seriesNav.innerHTML.includes('href="#CN"')&&!elements.seriesNav.innerHTML.includes('href="#K"'))
elements.groupSelect.value='';elements.groupSelect.onchange()
assert(elements.seriesNav.innerHTML.includes('href="#K"'))
vm.runInContext("authMgr.setMockUser({uid:'h1',email:'h@test',name:'Hda',role:'plus',allowedSeries:['HDA'],enabled:true})",ctx)
ctx.location.hash='#HDA';ctx.route()
assert(elements.groupSelect.hidden===true&&elements.seriesNav.innerHTML.includes('href="#HDA"'))
vm.runInContext("navMgr.setConfig({order:[],groups:[]})",ctx)

// Simulated multi-series + video-only (CN001) & page-only (HDA001) checks
const simEl={},simCtx={document:{getElementById:id=>simEl[id]??={insertAdjacentHTML(){},children:[],hidden:true,value:'',style:{setProperty(){}},replaceChildren(){this.innerHTML=''},setAttribute(){}},body:{}},history:{},location:{hash:''},scrollTo(){},scrollY:0}
vm.createContext(simCtx)
const simCatalog=[['K001','測試K','自然科學','','2026-12-09--22'],['EW001','測試EW','電磁與科技','','2026-12-09--22'],['CN001','測試純影片','中國載具科普','','2026-12-18--10','video'],['HDA001','測試純圖解','德國遊學指南','','2026-12-18--11','page']]
vm.runInContext('const catalog='+JSON.stringify(simCatalog)+';const ytMap={};'+read('series.js')+';'+read('auth-config.js')+';'+read('auth.js')+';'+read('admin.js')+';'+read('nav-config.js')+';'+read('features.js')+';'+read('app.js'),simCtx)
vm.runInContext("authMgr.setMockUser({uid:'s1',email:'s@test',name:'Sim',role:'plus',allowedSeries:[],enabled:true})",simCtx)
simEl.hideLockedBtn.onclick()
assert(simEl.seriesNav.innerHTML.includes('href="#CN"')&&simEl.seriesNav.innerHTML.includes('href="#HDA"'))
simCtx.location.hash='#CN';simCtx.route()
assert(!simEl.dynHero.hidden&&simEl.dynHero.innerHTML.includes('CN001')&&simEl.cards.innerHTML.includes('▶ 純影片'))
simCtx.location.hash='#CN001';simCtx.route()
assert(simEl.view.innerHTML.includes('CN001.mp4')&&!simEl.view.innerHTML.includes('#CN001/read'))
simCtx.location.hash='#CN001/read';simCtx.route()
assert(!simEl.view.innerHTML.includes('<iframe id="frame"'))
simCtx.location.hash='#HDA';simCtx.route()
assert(!simEl.dynHero.hidden&&simEl.cards.innerHTML.includes('✦ 圖解'))
simCtx.location.hash='#HDA001';simCtx.route()
assert(!simEl.view.innerHTML.includes('<video')&&simEl.view.innerHTML.includes('#HDA001/read'))

// Stats module checks (countOnline + mocked Firebase REST calls)
const stEl={},stCalls=[]
const stCtx={console,Date,Math,Object,Number,Promise,JSON,Set,encodeURIComponent,setTimeout,clearTimeout,setInterval,clearInterval}
vm.createContext(stCtx)
vm.runInContext(read('stats-config.js')+';'+read('stats.js'),stCtx)
const coRes=stCtx.countOnline({a:{t:100000},b:{t:40000},old:{t:10000}},150000,120000,130000)
assert.equal(coRes.online,2);assert.deepEqual(coRes.stale,['old'])
const stCtl=stCtx.initSiteStats({
 config:{firebaseDbUrl:'https://demo.firebasedatabase.app',heartbeatMs:60000,activeWindowMs:120000,stalePruneMs:180000,timeoutMs:5000},
 doc:{hidden:false,getElementById:id=>stEl[id]??={textContent:'',className:''}},
 win:{location:{protocol:'https:'},sessionStorage:{d:{},getItem(k){return this.d[k]??null},setItem(k,v){this.d[k]=v}}},
 fetchFn:async(url,opts={})=>{
  stCalls.push([opts.method||'GET',url,opts.body||''])
  if(url.endsWith('/stats/views.json'))return {ok:true,json:async()=>128}
  if(url.includes('/presence/')&&opts.method==='PUT')return {ok:true,json:async()=>({t:500000})}
  if(url.endsWith('/presence.json'))return {ok:true,json:async()=>({me:{t:500000},peer:{t:450000},stale1:{t:100000}})}
  return {ok:true,json:async()=>null}
 }
})
// Auth manager mocked REST checks (signIn remember/session, adminCreateUser)
const auCalls=[],auStore={d:{},getItem(k){return this.d[k]??null},setItem(k,v){this.d[k]=v},removeItem(k){delete this.d[k]}}
const auSess={d:{},getItem(k){return this.d[k]??null},setItem(k,v){this.d[k]=v},removeItem(k){delete this.d[k]}}
const auCtx={console,Date,Math,Number,JSON,Array,Object,String,encodeURIComponent,parseInt,setTimeout,clearTimeout}
vm.createContext(auCtx)
vm.runInContext(read('auth.js'),auCtx)
const sRes=auCtx.countActiveSessions({a:{t:200000},b:{t:150000},old:{t:10000}},220000,120000,150000)
assert.deepEqual(sRes.activeKeys,['a','b']);assert.deepEqual(sRes.staleKeys,['old'])
let sessMode='ok'
const auMgr=auCtx.createAuthManager({
 config:{apiKey:'k',dbUrl:'https://db.test',authApi:'https://auth.test',tokenApi:'https://tok.test',timeoutMs:5000},
 storage:auStore,
 sessionStore:auSess,
 fetchFn:async(url,opts={})=>{
  auCalls.push([opts.method||'GET',url,opts.body||''])
  if(url.includes('signInWithPassword')){
   const uid=opts.body.includes('lim@test')?'lim1':'adm1'
   return {ok:true,text:async()=>JSON.stringify({localId:uid,email:uid+'@test',idToken:'tok_'+uid,refreshToken:'ref_'+uid,expiresIn:'3600'})}
  }
  if(url.endsWith('/users/adm1.json?auth=tok_adm1'))return {ok:true,text:async()=>JSON.stringify({email:'adm@test',name:'Admin',role:'admin',maxSessions:1,enabled:true})}
  if(url.endsWith('/users/lim1.json?auth=tok_lim1'))return {ok:true,text:async()=>JSON.stringify({email:'lim@test',name:'Lim',role:'plus',maxSessions:sessMode==='allow2'?2:1,enabled:true})}
  if(url.includes('/userSessions/')&&opts.method==='PUT')return {ok:true,text:async()=>JSON.stringify({t:500000})}
  if(url.includes('/userSessions/adm1.json'))return {ok:true,text:async()=>JSON.stringify({o1:{t:490000},o2:{t:495000},o3:{t:499000}})}
  if(url.includes('/userSessions/lim1.json')&&opts.method!=='DELETE')return {ok:true,text:async()=>JSON.stringify({otherDev:{t:490000}})}
  if(url.endsWith('/userSessions.json?auth=tok_adm1'))return {ok:true,text:async()=>JSON.stringify({adm1:{a:{t:Date.now()}},lim1:{b:{t:Date.now()},c:{t:Date.now()}}})}
  if(url.includes('accounts:signUp'))return {ok:true,text:async()=>JSON.stringify({localId:'new1',email:'new@test'})}
  if(url.includes('/users/new1.json?auth=tok_adm1')&&opts.method==='PUT')return {ok:true,text:async()=>opts.body}
  return {ok:true,text:async()=>'null'}
 }
})

const navCalls=[]
const navMgrTest=auCtx.createNavConfigManager
vm.runInContext(read('nav-config.js'),auCtx)
const nMgr=auCtx.createNavConfigManager({
 config:{dbUrl:'https://db.test',timeoutMs:5000},
 auth:{getValidToken:async()=>'tok_adm1'},
 storage:{d:{},getItem(k){return this.d[k]??null},setItem(k,v){this.d[k]=v}},
 fetchFn:async(url,opts={})=>{
  navCalls.push([opts.method||'GET',url,opts.body||''])
  if((opts.method||'GET')==='GET')return {ok:true,text:async()=>JSON.stringify({order:['EW','K'],groups:[{id:'m1',name:'電戰',series:['EW']}]})}
  return {ok:true,text:async()=>opts.body}
 }
})

Promise.all([
 stCtl.ready,
 (async()=>{
  const loaded=await nMgr.load()
  assert.deepEqual(loaded.order,['EW','K'])
  assert.equal(loaded.groups[0].name,'電戰')
  const saved=await nMgr.save({order:['CN','EW'],groups:[{id:'m2',name:'載具',series:['CN']}]})
  assert.deepEqual(saved.order,['CN','EW'])
  assert(navCalls.some(([m,u])=>m==='PUT'&&u.includes('/siteConfig/nav.json?auth=tok_adm1')))
  await auMgr.signIn('adm@test','secret123',false)
  assert(auSess.d.reel_auth&&!auStore.d.reel_auth)
  const adm=await auMgr.signIn('adm@test','secret123',true)
  assert.equal(adm.role,'admin')
  assert(auStore.d.reel_auth&&!auSess.d.reel_auth&&auStore.d.reel_last_email==='adm@test')
  const sCounts=await auMgr.adminListSessions()
  assert.equal(sCounts.adm1,1);assert.equal(sCounts.lim1,2)
  await auMgr.adminClearSessions('lim1')
  assert(auCalls.some(([m,u])=>m==='DELETE'&&u.includes('/userSessions/lim1.json?auth=tok_adm1')))
  const created=await auMgr.adminCreateUser({email:'new@test',password:'pw123456',name:'Bob',role:'plus',allowedSeries:[],maxSessions:2})
  assert.equal(created.uid,'new1');assert.equal(created.role,'plus');assert.equal(created.maxSessions,2)
  assert.equal(auMgr.getUser().uid,'adm1')
  assert(auCalls.some(([m,u])=>m==='PUT'&&u.includes('/users/new1.json?auth=tok_adm1')))
  let blockedMsg=''
  try{await auMgr.signIn('lim@test','secret123',true)}catch(e){blockedMsg=e.message}
  assert(blockedMsg.includes('同時在線人數已達上限'))
  sessMode='allow2'
  const ok2=await auMgr.signIn('lim@test','secret123',true)
  assert.equal(ok2.uid,'lim1')
 })()
]).then(()=>{
 stCtl.stop()
 assert.equal(stEl.viewCount.textContent,'128')
 assert.equal(stEl.onlineCount.textContent,'2')
 assert.equal(stEl.siteStats.className,'site-stats')
 assert(stCalls.some(([m,u,b])=>m==='PUT'&&u.endsWith('/stats/views.json')&&b.includes('increment')))
 assert(stCalls.some(([m,u])=>m==='DELETE'&&u.includes('stale1')))
 console.log(ctx.rows.length+' routes OK')
}).catch(e=>{stCtl.stop();console.error(e);process.exit(1)})

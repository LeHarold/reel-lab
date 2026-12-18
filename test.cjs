const fs=require('fs'),assert=require('assert'),vm=require('vm')
const read=n=>fs.readFileSync('dist/client/'+n,'utf8'), elements={}
const ctx={document:{getElementById:id=>elements[id]??={insertAdjacentHTML(){},children:[],hidden:true,value:'',replaceChildren(){this.innerHTML=''},setAttribute(){}},body:{}},history:{},location:{hash:''},scrollTo(){},scrollY:0}
vm.createContext(ctx)
vm.runInContext(read('catalog.js')+';'+read('yt-map.js')+';this.rows=catalog;this.ytMap=ytMap;'+read('app.js'),ctx)
const kCount=ctx.rows.filter(x=>x[0].startsWith('K')).length
const ewCount=ctx.rows.filter(x=>x[0].startsWith('EW')).length
assert(kCount>=54&&ewCount>=58)
assert.equal(new Set(ctx.rows.map(x=>x[0])).size,kCount+ewCount)

const mf=JSON.parse(read('manifest.webmanifest'))
assert.equal(mf.start_url,'./');assert.equal(mf.scope,'./')
assert(mf.icons.some(i=>i.sizes==='192x192')&&mf.icons.some(i=>i.sizes==='512x512'))
for(const icon of ['icon-192.png','icon-512.png','apple-touch-icon.png']){
 const b=fs.readFileSync('dist/client/'+icon)
 assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
}
const swSrc=read('sw.js')
new vm.Script(swSrc)
assert(swSrc.includes('.mp4')&&swSrc.includes('range'))

for(let [id,t,c,s,stamp] of ctx.rows){
 assert(stamp)
 const ew=id.startsWith('EW')
 ctx.location.hash=ew?'#EW':'#K';ctx.route()
 assert(!elements.cards.innerHTML.includes(ew?'href="#K':'href="#EW'))
 elements.q.value=id;ctx.filter();assert.equal(elements.count.textContent,'1 集')
 ctx.location.hash='#'+id;ctx.route();assert(elements.view.innerHTML.includes(t))
 if(ew){
  const ytId=ctx.ytMap[id]
  if(ytId)assert(elements.view.innerHTML.includes('youtube-nocookie.com/embed/'+ytId))
  else assert(elements.view.innerHTML.includes(id+'.mp4'))
  assert(elements.view.innerHTML.includes('#'+id+'/read'))
  assert(!elements.view.innerHTML.includes('科普改編版'))
  for(const ext of ytId?['jpg','js']:['mp4','jpg','js'])assert(fs.statSync('dist/client/'+id+'.'+ext).size>1000)
  assert(!fs.existsSync('dist/client/'+id+'.html'))
  let page=''; new vm.Script(read(id+'.js')).runInNewContext({lesson:(s,raw)=>{page=raw?s:Buffer.from(s,'base64').toString('utf8')}})
  assert(page.replace(/&amp;/g,'&').includes(t)&&page.includes('Content-Security-Policy'))
  assert(!/<script\b[^>]*\bsrc\s*=/i.test(page))
  assert(!/fonts\.g(?:oogleapis|static)\.com/i.test(page))
  for(const m of page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(m[1])
  ctx.location.hash='#'+id+'/read';ctx.route()
  assert(elements.view.innerHTML.includes('data-id="'+id+'"'))
  assert(elements.view.innerHTML.includes('sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"'))
  assert(!elements.view.innerHTML.includes('allow-same-origin')&&!elements.view.innerHTML.includes('allow-top-navigation'))
  assert(!elements.frame?.src)
  continue
 }
 assert(!s)
 const ytId=ctx.ytMap[id]
 if(ytId)assert(elements.view.innerHTML.includes('youtube-nocookie.com/embed/'+ytId))
 else assert(elements.view.innerHTML.includes(id+'.mp4'))
 assert(elements.view.innerHTML.includes('#'+id+'/read'))
 for(let ext of ytId?['jpg','js']:['mp4','jpg','js'])assert(fs.statSync('dist/client/'+id+'.'+ext).size>1000)
 const jsSrc=read(id+'.js')
 let html=''; new vm.Script(jsSrc).runInNewContext({lesson:(v,raw)=>{html=raw?v:Buffer.from(v,'base64').toString('utf8')}})
 assert(html.includes('Content-Security-Policy'))
 const isRaw=jsSrc.endsWith(',1)')
 if(isRaw){
  assert(!/<script\b[^>]*\bsrc\s*=/i.test(html))
  assert(!/fonts\.g(?:oogleapis|static)\.com/i.test(html))
  for(let m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(m[1])
 }else{
  for(let m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)){try{new vm.Script(m[1])}catch(e){console.log(id,e.message)}}
 }
}
for(const [hash,n] of [['#K',kCount],['#EW',ewCount],['#home',kCount]]){
 ctx.location.hash=hash;ctx.route();assert.equal(elements.count.textContent,n+' 集')
}
elements.q.value='波浪';ctx.filter();assert(elements.cards.innerHTML.includes('K023'))
ctx.location.hash='#EW';ctx.route()
assert(elements.cards.innerHTML.includes('class="card ew"'))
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

// Prev/next navigation on detail & /read
ctx.location.hash='#EW002';ctx.route()
assert(elements.view.innerHTML.includes('href="#EW001"')&&elements.view.innerHTML.includes('href="#EW003"'))
ctx.location.hash='#EW002/read';ctx.route()
assert(elements.view.innerHTML.includes('href="#EW001/read"')&&elements.view.innerHTML.includes('href="#EW003/read"'))

// Watched & Favorite filters
ctx.location.hash='#EW';ctx.route()
elements.q.value='';elements.progress.value='seen';ctx.filter()
assert(elements.cards.innerHTML.includes('EW001'))
elements.progress.value='unseen';ctx.filter()
assert(!elements.cards.innerHTML.includes('href="#EW001"'))
ctx.toggleFav('EW001')
elements.progress.value='fav';ctx.filter()
assert.equal(elements.count.textContent,'1 集')
assert(elements.cards.innerHTML.includes('EW001'))
console.log(ctx.rows.length+' routes OK')

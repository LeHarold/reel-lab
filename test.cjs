const fs=require('fs'),assert=require('assert'),vm=require('vm')
const read=n=>fs.readFileSync('dist/client/'+n,'utf8'), elements={}
const ctx={document:{getElementById:id=>elements[id]??={insertAdjacentHTML(){},children:[],hidden:true,value:'',replaceChildren(){this.innerHTML=''}},body:{}},history:{},location:{hash:''},scrollTo(){},scrollY:0}
vm.createContext(ctx)
vm.runInContext(read('catalog.js')+';this.rows=catalog;'+read('app.js'),ctx)
assert.equal(new Set(ctx.rows.map(x=>x[0])).size,112)
for(let [id,t,c,s,stamp] of ctx.rows){
 assert(stamp)
 const ew=id.startsWith('EW')
 ctx.location.hash=ew?'#EW':'#K';ctx.route()
 assert(!elements.cards.innerHTML.includes(ew?'href="#K':'href="#EW'))
 elements.q.value=id;ctx.filter();assert.equal(elements.count.textContent,'1 集')
 ctx.location.hash='#'+id;ctx.route();assert(elements.view.innerHTML.includes(t))
 if(ew){
  assert(elements.view.innerHTML.includes(id+'.mp4'))
  assert(elements.view.innerHTML.includes('#'+id+'/read'))
  for(const ext of ['mp4','jpg','html'])assert(fs.statSync('dist/client/'+id+'.'+ext).size>1000)
  let page=read(id+'.html');assert(page.includes(t)&&page.includes('range'))
  new vm.Script(page.match(/<script>([\s\S]*?)<\/script>/)[1])
  ctx.location.hash='#'+id+'/read';ctx.route();assert.equal(elements.frame.src,id+'.html')
  continue
 }
 if(s){assert(!fs.existsSync('dist/client/'+id+'.mp4'));continue}
 for(let ext of ['mp4','jpg','js'])assert(fs.statSync('dist/client/'+id+'.'+ext).size>1000)
 let html=Buffer.from(read(id+'.js').split("'")[1],'base64').toString()
 assert(html.includes('Content-Security-Policy'))
 for(let m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)){try{new vm.Script(m[1])}catch(e){console.log(id,e.message)}}
}
for(const [hash,n] of [['#K',54],['#EW',58],['#home',54]]){
 ctx.location.hash=hash;ctx.route();assert.equal(elements.count.textContent,n+' 集')
}
elements.q.value='波浪';ctx.filter();assert(elements.cards.innerHTML.includes('K023'))
console.log('112 routes OK')

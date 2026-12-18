const $=id=>document.getElementById(id),libs={},epSeries=id=>(id.match(/^([A-Z]+)/)||['','K'])[1],epNum=id=>+(id.match(/(\d+)$/)||[0,0])[1],fmtDate=d=>d?d.replace('--',' ')+'時':''
const remix=r=>r[5]==='remix',mediaMode=r=>r[5]==='video'?'video':r[5]==='page'?'page':remix(r)?'remix':Array.isArray(r[5])?'excerpt':r[3]?'brief':'full'
const version=r=>({full:'完整版',video:'純影片',page:'互動圖解',remix:'科普改編版',excerpt:'節選版',brief:'簡介版'})[mediaMode(r)]
const seriesCfg=code=>(typeof seriesList!=='undefined'?seriesList:[]).find(s=>s.code===code)||{code,name:code,color:'#324e7c',bg:'#e6eef9',portrait:true,has_categories:false}
function activeSeries(){
 const present=new Set(catalog.map(r=>epSeries(r[0])))
 const base=typeof seriesList!=='undefined'?seriesList:[]
 const list=base.filter(s=>present.has(s.code))
 for(const c of present)if(!list.some(s=>s.code===c))list.push(seriesCfg(c))
 return list
}
const store={
 get(k,d){
  if(typeof localStorage==='undefined')return d
  try{const v=localStorage.getItem(k);return v===null?d:v}catch(e){console.warn('storage read failed',e);return d}
 },
 set(k,v){
  if(typeof localStorage==='undefined')return
  try{localStorage.setItem(k,v)}catch(e){console.warn('storage write failed',e)}
 },
 json(k,d){
  try{return JSON.parse(this.get(k,''))??d}catch(e){console.warn('storage parse failed',e);return d}
 }
}
const seenSet=new Set(store.json('reel_seen',[])),favSet=new Set(store.json('reel_favs',[]))
function saveSet(k,set){store.set(k,JSON.stringify([...set]))}
function toggleFav(id){
 if(favSet.has(id))favSet.delete(id);else favSet.add(id)
 saveSet('reel_favs',favSet)
 if(!$('home').hidden)filter()
}
function toggleSeen(id,force){
 const next=force!==undefined?force:!seenSet.has(id)
 if(next)seenSet.add(id);else seenSet.delete(id)
 saveSet('reel_seen',seenSet)
 if(!$('home').hidden)filter()
 return next
}
let series='',cat='全部',lastY=0,layout=store.get('reel_layout','grid')==='list'?'list':'grid'
if($('sort')&&['id-asc','id-desc','date-desc','date-asc'].includes(store.get('reel_sort',''))) $('sort').value=store.get('reel_sort','id-asc')
if($('layout'))$('layout').textContent=layout==='list'?'⊞ 卡片':'☰ 清單'
const categories=['全部','自然科學','心理與學習','經濟與決策','數學與統計','工程與資訊']
$('cats').innerHTML=categories.map(x=>'<button type="button">'+x+'</button>').join('')
$('cats').onclick=e=>{if(e.target.tagName==='BUTTON'){cat=e.target.textContent;filter()}}
function art(id){
 const n=epNum(id)
 return '<svg viewBox="0 0 300 180" fill="none" stroke="'+['#136b64','#c46936','#435e92'][n%3]+'">'+Array.from({length:18},(_,i)=>'<ellipse cx="150" cy="90" rx="'+(48+i*3)+'" ry="'+(24+n%20)+'" transform="rotate('+(i*(3+n%6)+n*7)+' 150 90)" opacity=".65"/>').join('')+'</svg>'
}
function renderTabs(){
 if(!$('seriesNav'))return
 $('seriesNav').innerHTML=activeSeries().map(s=>`<a href="#${s.code}" class="${s.code===series?'active':''}" style="--accent:${s.color}">${s.code}　${s.name}</a>`).join('')
}
function renderDynHero(code){
 const el=$('dynHero')
 if(!el)return
 const cfg=seriesCfg(code),rows=catalog.filter(r=>epSeries(r[0])===code).sort((a,b)=>epNum(b[0])-epNum(a[0]))
 const latest=rows[0]
 if(!latest){el.hidden=true;return}
 const mode=mediaMode(latest),cta=mode==='page'?'✦　開啟互動圖解':'▶　觀看最新一集'
 el.style.setProperty('--hero-bg',cfg.bg)
 el.style.setProperty('--accent',cfg.color)
 el.innerHTML=`<div class="copy"><span class="tag">最新收錄　${latest[0]}</span><h1>${latest[1]}</h1><p>${cfg.name}系列最新單元（${fmtDate(latest[4])}）。</p><a href="#${latest[0]}" class="btn">${cta}</a></div><div class="hero-art" aria-hidden="true">${art(latest[0])}</div>`
}
function neighbors(id){
 const code=epSeries(id),list=catalog.filter(r=>epSeries(r[0])===code).sort((a,b)=>epNum(a[0])-epNum(b[0]))
 const idx=list.findIndex(r=>r[0]===id)
 return [idx>0?list[idx-1]:null,idx>=0&&idx+1<list.length?list[idx+1]:null]
}
function filter(){
 const q=$('q').value.normalize('NFKC').toUpperCase().replace(/[ #第集]/g,''),m=q.match(/^([A-Z]+)?0*(\d+)$/)
 const sortBy=($('sort')&&$('sort').value)||'id-asc',prog=($('progress')&&$('progress').value)||'all',cfg=seriesCfg(series)
 const inSeries=catalog.filter(r=>epSeries(r[0])===series)
 if($('kind'))$('kind').hidden=!cfg.has_categories||!inSeries.some(r=>version(r)!=='完整版')
 for(const b of $('cats').children){b.className=b.textContent===cat?'active':'';b.setAttribute('aria-pressed',b.className==='active')}
 const list=inSeries.filter(r=>{
  if(cfg.has_categories&&cat!=='全部'&&r[2]!==cat)return false
  if($('kind')&&!$('kind').hidden&&$('kind').selectedIndex&&version(r)!==$('kind').value)return false
  if(prog==='seen'&&!seenSet.has(r[0]))return false
  if(prog==='unseen'&&seenSet.has(r[0]))return false
  if(prog==='fav'&&!favSet.has(r[0]))return false
  return m?(!m[1]||epSeries(r[0])===m[1])&&epNum(r[0])===+m[2]:r.join(' ').toUpperCase().includes(q)
 }).sort((a,b)=>{
  if(sortBy==='date-desc')return (b[4]||'').localeCompare(a[4]||'')||epNum(b[0])-epNum(a[0])
  if(sortBy==='date-asc')return (a[4]||'').localeCompare(b[4]||'')||epNum(a[0])-epNum(b[0])
  if(sortBy==='id-desc')return epNum(b[0])-epNum(a[0])
  return epNum(a[0])-epNum(b[0])
 })
 $('count').textContent=list.length+' 集'
 $('empty').hidden=!!list.length
 $('cards').className=layout==='list'?'grid list':'grid'
 $('cards').innerHTML=list.map(r=>{
  const [id,t,c,desc,date]=r,mMode=mediaMode(r),s=(mMode==='brief'||mMode==='excerpt')?desc:'',badge=mMode==='full'?'▶ 影片':mMode==='video'?'▶ 純影片':mMode==='page'?'✦ 圖解':version(r)
  const cover=r[6]?(r[6].poster?'/api/v1/episodes/'+id+'/poster':''):(mMode==='page'?'':id+'.jpg')
  const seen=seenSet.has(id),fav=favSet.has(id),isPort=cfg.portrait&&mMode!=='page'&&!s
  return `<div class="card${series==='EW'?' ew':''}${isPort?' portrait':''}" style="--accent:${cfg.color}"><a class="card-link" href="#${id}"><div class="art ${s||mMode==='page'?'paper':''}">${s||!cover?art(id):'<img loading="lazy" src="'+cover+'" alt="">'}</div><div class="info"><div class="meta"><div class="meta-top"><span class="ep-id">${id}</span><small>${c}</small></div><div class="meta-sub"><time class="ep-date">${fmtDate(date)}</time><span class="seen-tag${seen?' is-seen':''}">${seen?'✓ 已看':'未看'}</span></div></div><strong>${t}</strong></div></a><div class="card-foot"><span class="ep-badge">${badge}</span><button type="button" class="fav-btn${fav?' on':''}" data-fav="${id}" aria-pressed="${fav}">${fav?'★ 已收藏':'☆ 收藏'}</button></div></div>`
 }).join('')
}
$('cards').onclick=e=>{
 const b=e.target?.closest?.('[data-fav]')
 if(!b)return
 e.preventDefault()
 toggleFav(b.dataset.fav)
}
$('q').oninput=filter
if($('kind'))$('kind').onchange=filter
if($('progress'))$('progress').onchange=filter
if($('sort'))$('sort').onchange=()=>{store.set('reel_sort',$('sort').value);filter()}
if($('layout'))$('layout').onclick=()=>{
 layout=layout==='list'?'grid':'list'
 store.set('reel_layout',layout)
 $('cards').className=layout==='list'?'grid list':'grid'
 $('layout').textContent=layout==='list'?'⊞ 卡片':'☰ 清單'
}
$('reset').onclick=()=>{
 $('q').value=''
 if($('kind'))$('kind').selectedIndex=0
 if($('progress'))$('progress').value='all'
 if($('sort')){$('sort').value='id-asc';store.set('reel_sort','id-asc')}
 cat='全部';filter()
}
$('lucky').onclick=()=>{const pool=catalog.filter(x=>epSeries(x[0])===series&&mediaMode(x)!=='brief'&&mediaMode(x)!=='excerpt'&&location.hash!=='#'+x[0]);if(pool.length)location.hash=pool[Math.floor(Math.random()*pool.length)][0]}
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))
function script(name){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=name+'.js';s.onload=resolve;s.onerror=reject;document.head.append(s)})}
const linkHook=`<script>document.addEventListener("click",e=>{const a=e.target.closest('a[href]');if(!a)return;const h=a.getAttribute("href");if(h.startsWith("#")){e.preventDefault();document.getElementById(h.slice(1))?.scrollIntoView();return}if(/^https?:\\/\\//i.test(h)){a.target="_blank";a.rel="noopener noreferrer"}})</script>`
function lesson(s,raw){
 const f=$('frame')
 if(!f||!document.currentScript.src.endsWith(f.dataset.id+'.js'))return
 f.srcdoc=(raw?s:decode(s)).replace(/<\/head>/i,linkHook+'</head>').replace(/<!--(chart|lucide|tailwind)-->/g,(_,k)=>'<script>'+decode(libs[k]).replace(/<\/script/gi,'<\\/script')+'</script>')
}
async function route(){
 const [key,mode]=location.hash.slice(1).toUpperCase().split('/'),r=catalog.find(a=>a[0]===key),v=$('view')
 const act=activeSeries()
 const next=r?epSeries(r[0]):act.some(s=>s.code===key)?key:'K'
 const cfg=seriesCfg(next),name=cfg.name
 if(series!==next){
  series=next;lastY=0;cat='全部'
  $('q').value='';if($('kind'))$('kind').selectedIndex=0
  renderTabs()
  $('kHero').hidden=next!=='K';$('ewHero').hidden=next!=='EW'
  if(next!=='K'&&next!=='EW'){renderDynHero(next);if($('dynHero'))$('dynHero').hidden=false}else if($('dynHero'))$('dynHero').hidden=true
  $('cats').hidden=!cfg.has_categories
  $('q').placeholder='搜尋'+name+'主題或 '+next+' 編號'
  $('label').textContent=name
  filter()
 }else if(!$('home').hidden&&r)lastY=scrollY
 $('home').hidden=!!r;v.hidden=!r;v.replaceChildren();document.body.className=''
 document.title=(r?r[1]:name)+' · '+'知識放映室'
 if(!r){if(!$('home').hidden)filter();scrollTo(0,lastY);return}
 scrollTo(0,0)
 const [id,t,c,desc,date,excerpt,live]=r,mMode=mediaMode(r),s=(mMode==='brief'||mMode==='excerpt')?desc:null
 const hasRead=mMode==='full'||mMode==='page'||mMode==='remix',hasVideo=mMode==='full'||mMode==='video'||mMode==='remix'
 toggleSeen(id,true)
 const [prev,nxt]=neighbors(id)
 const api='/api/v1/episodes/'+id
 const poster=live?(live.poster?api+'/poster':''):id+'.jpg'
 const movie=live?api+'/video':id+'.mp4'
 const ytId=!live&&typeof ytMap!=='undefined'&&ytMap[id]
 const player=ytId?`<iframe class="yt-frame" src="https://www.youtube-nocookie.com/embed/${ytId}?rel=0&playsinline=1" title="${t}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`:`<video controls playsinline preload="metadata" poster="${poster}" src="${movie}"></video>`
 const ytLink=ytId?`<a class="btn" href="https://youtube.com/shorts/${ytId}" target="_blank" rel="noopener">在 YouTube 觀看</a>`:''
 const share='<button type="button" id="share">分享單集</button><input hidden readonly id="url" aria-label="單集網址">'
 if(hasRead&&mode==='READ'){
 document.body.className='reading'
 const barNav=`<div class="bar-nav">${prev?`<a class="btn bar-step" href="#${prev[0]}/read" title="${prev[0]} ${prev[1]}" aria-label="上一集 ${prev[0]}">‹</a>`:''}${nxt?`<a class="btn bar-step" href="#${nxt[0]}/read" title="${nxt[0]} ${nxt[1]}" aria-label="下一集 ${nxt[0]}">›</a>`:''}<a class="btn" href="#${series}">${name}</a></div>`
 v.innerHTML=`<div class="bar"><a class="btn" href="#${id}">回單集</a><b>${id}　${t}</b>${barNav}</div><iframe id="frame" data-id="${id}" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="${t}"></iframe>`
 if(remix(r)){ $('frame').src=id+'.html';return }
 if(live){
  const frame=$('frame')
  try{
   const res=await fetch(api+'/html')
   if(!res.ok)throw Error()
   const html=await res.text()
   frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri \'none\'; form-action \'none\'"><meta name="viewport" content="width=device-width,initial-scale=1">'+linkHook+html
  }catch{frame.srcdoc='<p>圖解載入失敗，請重新整理。</p>'}
  return
 }
 try{await Promise.all(['chart','tailwind','lucide'].filter(x=>!libs[x]).map(script));await script(id)}catch{if($('frame'))$('frame').srcdoc='<p>載入失敗，請重新整理。</p>'}
 return
 }
 const fav=favSet.has(id),seen=seenSet.has(id)
 const intro=`<small>${id}　/　${c}　/　${version(r)}</small><h1>${t}</h1><div class="notice">${live?"上架時間":"原始時段"}　${date.replace('--',' ')} 時</div>`
 const stepNav=`<div class="nav-pair">${prev?`<a class="btn" href="#${prev[0]}" aria-label="上一集 ${prev[0]}">← ${prev[0]}</a>`:''}${nxt?`<a class="btn" href="#${nxt[0]}" aria-label="下一集 ${nxt[0]}">${nxt[0]} →</a>`:''}</div>`
 const ctrlActions=`<button type="button" id="favBtn" aria-pressed="${fav}">${fav?'★ 已收藏':'☆ 加入收藏'}</button><button type="button" id="markSeen" aria-pressed="${seen}">${seen?'✓ 已看過':'標記已看'}</button>`
 const bodyHtml=s
  ?`<article>${intro}<div class="actions">${ctrlActions}${share}</div><p>${s}</p>${excerpt?'<h2>原文節選</h2>'+excerpt.map(x=>'<p>'+x+'</p>').join(''):''}<div class="notice">${excerpt?'本頁節錄原互動文章的部分段落。':'本頁為重新撰寫的科普背景簡介。'}未收錄原影片與互動頁。</div></article>`
  :(!hasVideo
   ?`<article>${intro}<div class="actions"><a class="btn primary" href="#${id}/read">開啟互動圖解</a>${ctrlActions}${share}</div><p class="notice">本集為純互動圖解頁面，點擊上方按鈕即可進入互動體驗。</p></article>`
   :`<div class="detail">${player}<div>${intro}${remix(r)?'<p style="margin-top:16px">'+desc+'</p><p class="notice">影片與互動圖解均為重新製作的科普版，採用合成旁白。</p>':''}<div class="actions">${hasRead?`<a class="btn primary" href="#${id}/read">開啟互動圖解</a>`:''}${ytLink}${ctrlActions}${share}</div></div></div>`)
 v.innerHTML=`<div class="detail-nav"><a class="btn back-link" href="#${series}">☷ 回到${name}</a>${stepNav}</div>`+bodyHtml
 if($('favBtn'))$('favBtn').onclick=()=>{toggleFav(id);const on=favSet.has(id);$('favBtn').textContent=on?'★ 已收藏':'☆ 加入收藏';$('favBtn').setAttribute('aria-pressed',String(on))}
 if($('markSeen'))$('markSeen').onclick=()=>{const on=toggleSeen(id);$('markSeen').textContent=on?'✓ 已看過':'標記已看';$('markSeen').setAttribute('aria-pressed',String(on))}
 $('share').onclick=async e=>{
  const b=e.target
  if(typeof navigator!=='undefined'&&navigator.share){
   try{await navigator.share({title:t+' · 知識放映室',text:id+' '+t,url:location.href});return}catch(err){if(err&&err.name==='AbortError')return}
  }
  try{await navigator.clipboard.writeText(location.href);b.textContent='已複製連結'}catch{const u=$('url');u.hidden=false;u.value=location.href;u.select();b.textContent='請複製下方網址'}
 }
}
history.scrollRestoration='manual';onhashchange=route
if($('ewArt'))$('ewArt').insertAdjacentHTML('beforeend',art('EW058'))
renderTabs();route()

if(typeof window!=='undefined'){
 window.addEventListener('scroll',()=>{if($('toTop'))$('toTop').hidden=(window.scrollY||0)<400},{passive:true})
 if($('toTop'))$('toTop').onclick=()=>window.scrollTo({top:0,behavior:'smooth'})
 const isStandalone=(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||(typeof navigator!=='undefined'&&navigator.standalone)
 const isIOS=typeof navigator!=='undefined'&&/iPhone|iPad|iPod/i.test(navigator.userAgent||'')
 let deferredPrompt=null
 if(!isStandalone&&$('install')){
  if(isIOS)$('install').hidden=false
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredPrompt=e;$('install').hidden=false})
  window.addEventListener('appinstalled',()=>{deferredPrompt=null;$('install').hidden=true})
  $('install').onclick=async()=>{
   if(deferredPrompt){
    deferredPrompt.prompt()
    await deferredPrompt.userChoice
    deferredPrompt=null
    $('install').hidden=true
   }else if(isIOS&&$('iosGuide')){
    $('iosGuide').hidden=false
   }
  }
 }
 if($('iosClose'))$('iosClose').onclick=()=>{$('iosGuide').hidden=true}
 if($('iosGuide'))$('iosGuide').onclick=e=>{if(e.target===$('iosGuide'))$('iosGuide').hidden=true}
 if(typeof navigator!=='undefined'&&'serviceWorker'in navigator&&location.protocol!=='file:'){
  navigator.serviceWorker.register('./sw.js').catch(err=>console.warn('sw register failed',err))
 }
}

if(typeof fetch==='function'&&location.protocol!=='file:'&&!(location.hostname||'').endsWith('.github.io')){
 fetch('/api/v1/episodes',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(rows=>{
  if(!rows.length)return
  catalog.unshift(...rows)
  renderTabs();filter()
  if(rows.some(r=>location.hash.toUpperCase().split('/')[0]==='#'+r[0]))route()
 }).catch(()=>{const note=document.createElement('p');note.textContent='暫時無法取得新集數，仍可瀏覽原有內容。';$('home').prepend(note)})
}

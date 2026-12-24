const $=id=>document.getElementById(id),libs={},epSeries=id=>(id.match(/^([A-Z]+)/)||['','K'])[1],epNum=id=>+(id.match(/(\d+)$/)||[0,0])[1],fmtDate=d=>d?d.replace('--',' ')+'時':''
const remix=r=>r[5]==='remix',mediaMode=r=>r[5]==='video'?'video':r[5]==='page'?'page':remix(r)?'remix':Array.isArray(r[5])?'excerpt':r[3]?'brief':'full'
const version=r=>({full:'完整版',video:'純影片',page:'互動圖解',remix:'科普改編版',excerpt:'節選版',brief:'簡介版'})[mediaMode(r)]
const seriesCfg=code=>(typeof seriesList!=='undefined'?seriesList:[]).find(s=>s.code===code)||{code,name:code,color:'#324e7c',bg:'#e6eef9',portrait:true,has_categories:false}
function activeSeries(){
 const present=new Set(catalog.map(r=>epSeries(r[0])))
 const base=typeof seriesList!=='undefined'?seriesList:[]
 const list=base.filter(s=>present.has(s.code))
 for(const c of present)if(!list.some(s=>s.code===c))list.push(seriesCfg(c))
 const u=typeof authMgr!=='undefined'?authMgr?.getUser?.():null
 const allow=u?new Set(visibleSeriesCodes(u,list.map(s=>s.code),typeof ytMap!=='undefined'?ytMap:{})):null
 const out=allow?list.filter(s=>allow.has(s.code)):list
 return typeof applySeriesOrder==='function'&&typeof navMgr!=='undefined'&&navMgr?applySeriesOrder(out,navMgr.getConfig()):out
}
function visibleCatalog(){const allow=new Set(activeSeries().map(s=>s.code));return catalog.filter(r=>allow.has(epSeries(r[0])))}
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
let series='',cat='全部',activeGroup='',lastY=0,globalSearch=false,readTimer=null,curCtx={},backupCtrl=null,loginUI=null,dynLatest='',hideLocked=store.get('reel_hide_locked','1')!=='0',layout=store.get('reel_layout','grid')==='list'?'list':'grid'
const authMgr=createAuthManager({config:typeof authConfig!=='undefined'?authConfig:{},fetchFn:typeof fetch==='function'?(typeof window!=='undefined'?fetch.bind(window):fetch):null,storage:typeof localStorage!=='undefined'?localStorage:null,sessionStore:typeof sessionStorage!=='undefined'?sessionStorage:null,onChange:(u,r)=>{series='';activeGroup='';globalSearch=false;syncAuthUI();route();if(!u&&r)loginUI?.setMsg(r,true)}})
const navMgr=typeof createNavConfigManager==='function'?createNavConfigManager({config:typeof authConfig!=='undefined'?authConfig:{},auth:authMgr,fetchFn:typeof fetch==='function'?(typeof window!=='undefined'?fetch.bind(window):fetch):null,storage:typeof localStorage!=='undefined'?localStorage:null,onChange:()=>{renderTabs();if(!$('home').hidden)filter()}}):null
const epUnlocked=id=>canAccessEpisode(authMgr.getUser(),id,typeof ytMap!=='undefined'?ytMap:{}),isAdmin=()=>authMgr.getUser()?.role==='admin',isUnpub=id=>!(typeof ytMap!=='undefined'&&ytMap[id])
function syncDash(){if(typeof renderDashboard==='function')renderDashboard({el:$('dash'),catalog:visibleCatalog(),series,seenSet,favSet,seriesCfg,epSeries,epNum,canAccess:epUnlocked,onOpenBackup:()=>backupCtrl?.open()})}
function syncHeroLocks(){
 if(typeof syncHeroCta!=='function')return
 syncHeroCta($('kHero'),'K023',epUnlocked('K023'))
 syncHeroCta($('ewHero'),'EW058',epUnlocked('EW058'))
 if(dynLatest){const latest=catalog.find(r=>r[0]===dynLatest);syncHeroCta($('dynHero'),dynLatest,epUnlocked(dynLatest),latest&&mediaMode(latest)==='page'?'✦　開啟互動圖解':'▶　觀看最新一集')}
}
function syncAuthUI(){
 const u=authMgr.getUser(),roleLabel={admin:'管理者',plus:'Plus',basic:'一般'}
 if($('userPill')){$('userPill').hidden=!u;if(u)$('userPill').textContent=`${roleLabel[u.role]||'一般'} · ${u.name}`}
 if($('adminBtn'))$('adminBtn').hidden=!isAdmin()
 if($('optUnpub'))$('optUnpub').hidden=!isAdmin()
 if(!isAdmin()&&$('progress')?.value==='unpub')$('progress').value='all'
 if($('lucky'))$('lucky').hidden=!u
 if($('authBtn')){$('authBtn').hidden=false;$('authBtn').textContent=u?'登出':'🔐 登入'}
}
if($('authBtn'))$('authBtn').onclick=()=>{if(authMgr.getUser())authMgr.signOut();location.hash='login'}
if($('sort')&&['id-asc','id-desc','date-desc','date-asc'].includes(store.get('reel_sort',''))) $('sort').value=store.get('reel_sort','id-asc')
if($('layout'))$('layout').textContent=layout==='list'?'⊞ 卡片':'☰ 清單'
function renderCats(){const cats=typeof getSeriesCategories==='function'?getSeriesCategories(series,catalog):['全部','自然科學','心理與學習','經濟與決策','數學與統計','工程與資訊'];if(!cats.includes(cat))cat='全部';$('cats').hidden=cats.length<2||globalSearch;$('cats').innerHTML=cats.map(x=>'<button type="button">'+x+'</button>').join('')}
renderCats()
$('cats').onclick=e=>{if(e.target.tagName==='BUTTON'){cat=e.target.textContent;filter()}}
function art(id){const n=epNum(id);return '<svg viewBox="0 0 300 180" fill="none" stroke="'+['#136b64','#c46936','#435e92'][n%3]+'">'+Array.from({length:18},(_,i)=>'<ellipse cx="150" cy="90" rx="'+(48+i*3)+'" ry="'+(24+n%20)+'" transform="rotate('+(i*(3+n%6)+n*7)+' 150 90)" opacity=".65"/>').join('')+'</svg>'}
function renderTabs(){
 if(!$('seriesNav'))return
 const all=activeSeries(),groups=navMgr&&typeof visibleNavGroups==='function'?visibleNavGroups(navMgr.getConfig(),all.map(s=>s.code)):[]
 let grp=groups.find(g=>g.id===activeGroup)
 if(!grp||(series&&!grp.series.includes(series))){activeGroup='';grp=null}
 if($('groupSelect')){$('groupSelect').hidden=!groups.length;$('groupSelect').innerHTML=`<option value="">全部清單 (${all.length})</option>`+groups.map(g=>`<option value="${g.id}">${escHtml(g.name)} (${g.series.length})</option>`).join('');$('groupSelect').value=activeGroup}
 const shown=grp?all.filter(s=>grp.series.includes(s.code)):all
 $('seriesNav').innerHTML=shown.map(s=>`<a href="#${s.code}" class="${s.code===series?'active':''}" style="--accent:${s.color}">${s.code}　${s.name}</a>`).join('')
 $('seriesNav').querySelector?.('a.active')?.scrollIntoView?.({block:'nearest',inline:'center'})
}
if($('groupSelect'))$('groupSelect').onchange=()=>{activeGroup=$('groupSelect').value;const g=navMgr&&typeof visibleNavGroups==='function'?visibleNavGroups(navMgr.getConfig(),activeSeries().map(s=>s.code)).find(x=>x.id===activeGroup):null;if(g&&!g.series.includes(series))location.hash=g.series[0];else renderTabs()}
function toggleFav(id){if(favSet.has(id))favSet.delete(id);else favSet.add(id);saveSet('reel_favs',favSet);if(!$('home').hidden)filter();else syncDash()}
function toggleSeen(id,force){const next=force!==undefined?force:!seenSet.has(id);if(next)seenSet.add(id);else seenSet.delete(id);saveSet('reel_seen',seenSet);if(!$('home').hidden)filter();else syncDash();return next}
function renderDynHero(code){
 const el=$('dynHero')
 if(!el)return
 const cfg=seriesCfg(code),all=catalog.filter(r=>epSeries(r[0])===code).sort((a,b)=>epNum(b[0])-epNum(a[0])),latest=all.find(r=>epUnlocked(r[0]))||all[0]
 if(!latest){el.hidden=true;dynLatest='';return}
 dynLatest=latest[0]
 const cta=mediaMode(latest)==='page'?'✦　開啟互動圖解':'▶　觀看最新一集'
 el.style.setProperty('--hero-bg',cfg.bg);el.style.setProperty('--accent',cfg.color)
 el.innerHTML=`<div class="copy"><span class="tag">${all[0]===latest?'最新收錄':'最新上映'}　${latest[0]}</span><h1>${latest[1]}</h1><p>${cfg.name}系列最新單元（${fmtDate(latest[4])}）。</p><span class="hero-cta"><a href="#${latest[0]}" class="btn">${cta}</a></span></div><div class="hero-art" aria-hidden="true">${art(latest[0])}</div>`
 syncHeroCta?.(el,latest[0],epUnlocked(latest[0]),cta)
}
function neighbors(id){
 const code=epSeries(id),list=catalog.filter(r=>epSeries(r[0])===code&&epUnlocked(r[0])).sort((a,b)=>epNum(a[0])-epNum(b[0]))
 const idx=list.findIndex(r=>r[0]===id)
 return [idx>0?list[idx-1]:null,idx>=0&&idx+1<list.length?list[idx+1]:null]
}
function matchRow(r,q,m){
 return m?(!m[1]||epSeries(r[0])===m[1])&&epNum(r[0])===+m[2]:r.join(' ').toUpperCase().includes(q)
}
function filter(){
 const rawQ=$('q').value,q=rawQ.normalize('NFKC').toUpperCase().replace(/[ #第集]/g,''),m=q.match(/^([A-Z]+)?0*(\d+)$/)
 const sortBy=($('sort')&&$('sort').value)||'id-asc',prog=($('progress')&&$('progress').value)||'all',cfg=seriesCfg(series)
 const act=activeSeries(),vRows=visibleCatalog()
 if(act.length<=1)globalSearch=false
 if($('scopeBtn')){$('scopeBtn').hidden=act.length<=1;$('scopeBtn').textContent=globalSearch?'🌐 全站':'本系列';$('scopeBtn').className=globalSearch?'active':''}
 const pool=globalSearch?vRows:vRows.filter(r=>epSeries(r[0])===series)
 const showCats=!globalSearch&&($('cats').children.length>1)
 $('cats').hidden=!showCats
 if($('label'))$('label').textContent=globalSearch?'全站搜尋':cfg.name
 if($('kind'))$('kind').hidden=globalSearch||series!=='K'||!pool.some(r=>version(r)!=='完整版')
 for(const b of $('cats').children){b.className=b.textContent===cat?'active':'';b.setAttribute('aria-pressed',b.className==='active')}
 const list=pool.filter(r=>{
  if(showCats&&cat!=='全部'&&r[2]!==cat)return false
  if($('kind')&&!$('kind').hidden&&$('kind').selectedIndex&&version(r)!==$('kind').value)return false
  if(prog==='seen'&&!seenSet.has(r[0]))return false
  if(prog==='unseen'&&seenSet.has(r[0]))return false
  if(prog==='fav'&&!favSet.has(r[0]))return false
  if(prog==='unpub'&&(!isAdmin()||!isUnpub(r[0])||mediaMode(r)==='page'))return false
  if(hideLocked&&prog!=='unpub'&&(!epUnlocked(r[0])||(isUnpub(r[0])&&mediaMode(r)!=='page')))return false
  return matchRow(r,q,m)
 }).sort((a,b)=>{
  if(sortBy==='date-desc')return (b[4]||'').localeCompare(a[4]||'')||epNum(b[0])-epNum(a[0])
  if(sortBy==='date-asc')return (a[4]||'').localeCompare(b[4]||'')||epNum(a[0])-epNum(b[0])
  if(sortBy==='id-desc')return epSeries(a[0]).localeCompare(epSeries(b[0]))||epNum(b[0])-epNum(a[0])
  return epSeries(a[0]).localeCompare(epSeries(b[0]))||epNum(a[0])-epNum(b[0])
 })
 $('count').textContent=list.length+' 集'
 $('empty').hidden=!!list.length
 if($('crossHits')){
  if(!list.length&&!globalSearch&&q){
   const hits=activeSeries().filter(s=>s.code!==series).map(s=>[s,catalog.filter(r=>epSeries(r[0])===s.code&&matchRow(r,q,m)).length]).filter(([,n])=>n>0)
   $('crossHits').innerHTML=hits.map(([s,n])=>`<button type="button" data-jump="${s.code}">在「${s.name}」找到 ${n} 集</button>`).join('')+(hits.length?'<button type="button" data-global="1">改搜全站</button>':'')
   $('crossHits').onclick=e=>{const b=e.target?.closest?.('button');if(!b)return;if(b.dataset.global){$('scopeBtn')?.click();return}if(b.dataset.jump){const keep=rawQ;location.hash=b.dataset.jump;$('q').value=keep;filter()}}
  }else $('crossHits').innerHTML=''
 }
 $('cards').className=layout==='list'?'grid list':'grid'
 $('cards').innerHTML=list.map(r=>{
  const [id,t,c,desc,date]=r,mMode=mediaMode(r),s=(mMode==='brief'||mMode==='excerpt')?desc:'',badge=mMode==='full'?'▶ 影片':mMode==='video'?'▶ 純影片':mMode==='page'?'✦ 圖解':version(r)
  const cardSeries=epSeries(id),cCfg=seriesCfg(cardSeries)
  const cover=r[6]?(r[6].poster?'/api/v1/episodes/'+id+'/poster':''):(mMode==='page'?'':id+'.jpg')
  const seen=seenSet.has(id),fav=favSet.has(id),isPort=cCfg.portrait&&mMode!=='page'&&!s,open=epUnlocked(id)
  if(!open)return `<div class="card locked${cardSeries==='EW'?' ew':''}${isPort?' portrait':''}" style="--accent:${cCfg.color}"><div class="card-link" aria-disabled="true"><div class="art ${s||mMode==='page'?'paper':''}">${s||!cover?art(id):'<img loading="lazy" src="'+cover+'" alt="">'}<span class="lock-overlay">🔒 即將上映</span></div><div class="info"><div class="meta"><div class="meta-top"><span class="ep-id">${id}</span><small>${c}</small></div><div class="meta-sub"><time class="ep-date">${fmtDate(date)}</time><span class="seen-tag">未開放</span></div></div><strong>${t}</strong></div></div><div class="card-foot"><span class="ep-badge">🔒 即將上映</span><span class="lock-hint">Plus 搶先看</span></div></div>`
  return `<div class="card${cardSeries==='EW'?' ew':''}${isPort?' portrait':''}" style="--accent:${cCfg.color}"><a class="card-link" href="#${id}"><div class="art ${s||mMode==='page'?'paper':''}">${s||!cover?art(id):'<img loading="lazy" src="'+cover+'" alt="">'}</div><div class="info"><div class="meta"><div class="meta-top"><span class="ep-id">${id}</span><small>${c}</small></div><div class="meta-sub"><time class="ep-date">${fmtDate(date)}</time><span class="seen-tag${seen?' is-seen':''}">${seen?'✓ 已看':'未看'}</span></div></div><strong>${t}</strong></div></a><div class="card-foot"><span class="foot-tags"><span class="ep-badge">${badge}</span>${isAdmin()&&isUnpub(id)&&mMode!=='page'?'<span class="pub-tag">待發布</span>':''}</span><button type="button" class="fav-btn${fav?' on':''}" data-fav="${id}" aria-pressed="${fav}">${fav?'★ 已收藏':'☆ 收藏'}</button></div></div>`
 }).join('')
 syncDash();syncHeroLocks()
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
if($('layout'))$('layout').onclick=()=>{layout=layout==='list'?'grid':'list';store.set('reel_layout',layout);$('cards').className=layout==='list'?'grid list':'grid';$('layout').textContent=layout==='list'?'⊞ 卡片':'☰ 清單'}
function syncHideBtn(){if($('hideLockedBtn')){$('hideLockedBtn').textContent=hideLocked?'✓ 已隱藏未上映':'隱藏未上映';$('hideLockedBtn').className=hideLocked?'active':'';$('hideLockedBtn').setAttribute('aria-pressed',String(hideLocked))}}
syncHideBtn()
if($('hideLockedBtn'))$('hideLockedBtn').onclick=()=>{hideLocked=!hideLocked;store.set('reel_hide_locked',hideLocked?'1':'0');syncHideBtn();filter()}
if($('scopeBtn'))$('scopeBtn').onclick=()=>{globalSearch=!globalSearch;$('scopeBtn').textContent=globalSearch?'🌐 全站':'本系列';$('scopeBtn').className=globalSearch?'active':'';$('scopeBtn').setAttribute('aria-pressed',String(globalSearch));filter()}
$('reset').onclick=()=>{$('q').value='';if($('kind'))$('kind').selectedIndex=0;if($('progress'))$('progress').value='all';if($('sort')){$('sort').value='id-asc';store.set('reel_sort','id-asc')}cat='全部';hideLocked=false;store.set('reel_hide_locked','0');syncHideBtn();filter()}
$('lucky').onclick=()=>{const pool=visibleCatalog().filter(x=>(globalSearch||epSeries(x[0])===series)&&epUnlocked(x[0])&&mediaMode(x)!=='brief'&&mediaMode(x)!=='excerpt'&&location.hash!=='#'+x[0]);if(pool.length)location.hash=pool[Math.floor(Math.random()*pool.length)][0]}
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))
function script(name){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=name+'.js';s.onload=resolve;s.onerror=reject;document.head.append(s)})}
const linkHook=`<style>table{max-width:100%}@media(max-width:600px){table{display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}}</style><script>document.addEventListener("click",e=>{const a=e.target.closest('a[href]');if(!a)return;const h=a.getAttribute("href");if(h.startsWith("#")){e.preventDefault();document.getElementById(h.slice(1))?.scrollIntoView();return}if(/^https?:\\/\\//i.test(h)){a.target="_blank";a.rel="noopener noreferrer"}})</script>`
function lesson(s,raw){
 const f=$('frame'),fl=$('frameLoader')
 if(!f||!document.currentScript.src.endsWith(f.dataset.id+'.js'))return
 f.srcdoc=(raw?s:decode(s)).replace(/<\/head>/i,linkHook+'</head>').replace(/<!--(chart|lucide|tailwind)-->/g,(_,k)=>'<script>'+decode(libs[k]).replace(/<\/script/gi,'<\\/script')+'</script>')
 if(fl)fl.hidden=true
}
async function route(){
 if(readTimer){clearTimeout(readTimer);readTimer=null}
 const [key,mode]=location.hash.slice(1).toUpperCase().split('/'),r=catalog.find(a=>a[0]===key),v=$('view')
 const user=authMgr.getUser(),guest=!!r&&!user
 syncAuthUI()
 if(!user&&!r){
  $('home').hidden=true;v.hidden=true;v.replaceChildren();if($('authGate'))$('authGate').hidden=false
  document.body.className='';document.title='登入 · 知識放映室';curCtx={};scrollTo(0,0);return
 }
 if($('authGate'))$('authGate').hidden=true
 const act=activeSeries(),visCodes=new Set(act.map(s=>s.code)),firstCode=act[0]?.code||'K'
 if(user&&key==='LOGIN'){location.hash=firstCode;return}
 const next=r&&visCodes.has(epSeries(r[0]))?epSeries(r[0]):!r&&visCodes.has(key)?key:firstCode
 const cfg=seriesCfg(next),name=cfg.name
 if(user&&series!==next){
  series=next;lastY=0;cat='全部'
  if(!globalSearch)$('q').value=''
  if($('kind'))$('kind').selectedIndex=0
  renderTabs();renderCats()
  $('kHero').hidden=next!=='K';$('ewHero').hidden=next!=='EW'
  if(next!=='K'&&next!=='EW'){renderDynHero(next);if($('dynHero'))$('dynHero').hidden=false}else if($('dynHero'))$('dynHero').hidden=true
  $('q').placeholder='搜尋'+name+'主題或 '+next+' 編號'
  $('label').textContent=globalSearch?'全站搜尋':name
  filter()
 }else if(user&&!$('home').hidden&&r)lastY=scrollY
 $('home').hidden=!!r;v.hidden=!r;v.replaceChildren();document.body.className=''
 document.title=(r?r[1]:name)+' · '+'知識放映室'
 if(!r){curCtx={};if(!$('home').hidden)filter();scrollTo(0,lastY);return}
 scrollTo(0,0)
 if(guest&&!(typeof ytMap!=='undefined'&&ytMap[r[0]])){
  curCtx={};v.innerHTML=`<div class="detail-nav"><a class="btn primary" href="#login">🔐 登入觀看</a></div><article class="locked-view"><span class="tag">🔒 即將上映</span><h1>${r[1]}</h1><p>本集目前僅開放授權會員與 Plus 會員搶先觀看影片與互動圖解筆記。</p><div class="actions" style="justify-content:center"><a class="btn primary" href="#login">🔐 登入觀看</a></div></article>`;return
 }
 if(!guest&&!epUnlocked(r[0])){
  const inVis=visCodes.has(epSeries(r[0])),backCode=inVis?epSeries(r[0]):firstCode,backName=seriesCfg(backCode).name
  curCtx={};v.innerHTML=`<div class="detail-nav"><a class="btn back-link" href="#${backCode}">☷ 回到${backName}</a></div><article class="locked-view"><span class="tag">${inVis?'🔒 即將上映':'🔒 尚未開放'}</span><h1>${inVis?r[1]:'此播放清單尚未開放'}</h1><p>${inVis?'本集目前僅開放 Plus 會員搶先觀看影片與互動圖解筆記。':'您的帳號目前僅能瀏覽管理者指定的播放清單。'}</p><a class="btn primary" href="#${backCode}">回到${backName}</a></article>`;return
 }
 const [id,t,c,desc,date,excerpt,live]=r,mMode=mediaMode(r),s=(mMode==='brief'||mMode==='excerpt')?desc:null
 const hasRead=mMode==='full'||mMode==='page'||mMode==='remix',hasVideo=mMode==='full'||mMode==='video'||mMode==='remix'
 const [prev,nxt]=guest?[null,null]:neighbors(id)
 curCtx={id,prev:prev?.[0]||'',nxt:nxt?.[0]||'',hasRead,reading:hasRead&&mode==='READ'}
 const api='/api/v1/episodes/'+id,poster=live?(live.poster?api+'/poster':''):id+'.jpg',movie=live?api+'/video':id+'.mp4'
 const ytId=!live&&typeof ytMap!=='undefined'&&ytMap[id],rate=store.get('reel_rate','1')
 const speedBar=`<div class="speed-bar" id="speedBar"><small>倍速</small>${['1','1.25','1.5','2'].map(v=>`<button type="button" data-rate="${v}" class="${rate===v?'active':''}">${v}x</button>`).join('')}</div>`
 const player=ytId
  ?`<div class="player-col"><div class="yt-facade" id="ytFacade" role="button" tabindex="0" data-yt-id="${ytId}" data-embed="https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0&playsinline=1" aria-label="播放 YouTube 影片：${t}"><img src="${poster}" alt=""><span class="yt-play">▶ 播放影片</span></div></div>`
  :`<div class="player-col"><video controls playsinline preload="metadata" poster="${poster}" src="${movie}"></video>${speedBar}</div>`
 const ytLink=ytId?`<a class="btn" id="ytExt" href="https://youtube.com/shorts/${ytId}" target="_blank" rel="noopener">在 YouTube 觀看</a>`:''
 const share='<button type="button" id="share">分享單集</button><input hidden readonly id="url" aria-label="單集網址">'
 if(hasRead&&mode==='READ'){
 document.body.className='reading'
 const barNav=guest?'<div class="bar-nav"><a class="btn primary" href="#login">🔐 登入</a></div>':`<div class="bar-nav">${prev?`<a class="btn bar-step" href="#${prev[0]}/read" title="${prev[0]} ${prev[1]}" aria-label="上一集 ${prev[0]}">‹</a>`:''}${nxt?`<a class="btn bar-step" href="#${nxt[0]}/read" title="${nxt[0]} ${nxt[1]}" aria-label="下一集 ${nxt[0]}">›</a>`:''}<a class="btn" href="#${series}">${name}</a></div>`
 v.innerHTML=`<div class="bar"><a class="btn" href="#${id}">回單集</a><b>${id}　${t}</b>${barNav}</div><div class="frame-wrap"><div id="frameLoader" class="frame-loader">載入互動圖解中…</div><iframe id="frame" data-id="${id}" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="${t}"></iframe></div>`
 if(!guest&&typeof setTimeout==='function')readTimer=setTimeout(()=>toggleSeen(id,true),10000)
 const frame=$('frame'),fl=$('frameLoader')
 if(frame)frame.onload=()=>{if(fl)fl.hidden=true}
 if(remix(r)){ frame.src=id+'.html';return }
 if(live){
  try{const res=await fetch(api+'/html');if(!res.ok)throw Error();frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri \'none\'; form-action \'none\'"><meta name="viewport" content="width=device-width,initial-scale=1">'+linkHook+(await res.text())}catch{frame.srcdoc='<p>圖解載入失敗，請重新整理。</p>'}
  if(fl)fl.hidden=true;return
 }
 try{await Promise.all(['chart','tailwind','lucide'].filter(x=>!libs[x]).map(script));await script(id)}catch{if($('frame'))$('frame').srcdoc='<p>載入失敗，請重新整理。</p>';if(fl)fl.hidden=true}
 return
 }
 const fav=favSet.has(id),seen=seenSet.has(id)
 const intro=`<small>${id}　/　${c}　/　${version(r)}${isAdmin()&&!ytId&&hasVideo?'　<span class="pub-tag">待發布</span>':''}</small><h1>${t}</h1><div class="notice">${live?"上架時間":"原始時段"}　${date.replace('--',' ')} 時</div>`
 const topNav=guest?'<a class="btn primary" href="#login">🔐 登入解鎖完整放映室</a>':`<a class="btn back-link" href="#${series}">☷ 回到${name}</a>`
 const guestNote=guest?'<div class="guest-banner">訪客試看模式：目前僅可瀏覽此單集，登入後可解鎖完整放映室。</div>':''
 const stepNav=guest?'':`<div class="nav-pair">${prev?`<a class="btn" href="#${prev[0]}" aria-label="上一集 ${prev[0]}">← ${prev[0]}</a>`:''}${nxt?`<a class="btn" href="#${nxt[0]}" aria-label="下一集 ${nxt[0]}">${nxt[0]} →</a>`:''}</div>`
 const ctrlActions=guest?'':`<button type="button" id="favBtn" aria-pressed="${fav}">${fav?'★ 已收藏':'☆ 加入收藏'}</button><button type="button" id="markSeen" aria-pressed="${seen}">${seen?'✓ 已看過':'標記已看'}</button>`
 const kbHint=guest?'':`<p class="kb-hint">快捷鍵：← / → 切換上下集${hasRead?' · R 開啟圖解':''} · F 收藏</p>`
 const bodyHtml=s
  ?`<article>${intro}<div class="actions">${ctrlActions}${share}</div><p>${s}</p>${excerpt?'<h2>原文節選</h2>'+excerpt.map(x=>'<p>'+x+'</p>').join(''):''}<div class="notice">${excerpt?'本頁節錄原互動文章的部分段落。':'本頁為重新撰寫的科普背景簡介。'}未收錄原影片與互動頁。</div></article>`
  :(!hasVideo
   ?`<article>${intro}<div class="actions"><a class="btn primary" href="#${id}/read">開啟互動圖解</a>${ctrlActions}${share}</div><p class="notice">本集為純互動圖解頁面，點擊上方按鈕即可進入互動體驗。</p></article>`
   :`<div class="detail">${player}<div>${intro}${remix(r)?'<p style="margin-top:16px">'+desc+'</p><p class="notice">影片與互動圖解均為重新製作的科普版，採用合成旁白。</p>':''}<div class="actions">${hasRead?`<a class="btn primary" href="#${id}/read">開啟互動圖解</a>`:''}${ytLink}${ctrlActions}${share}</div>${kbHint}</div></div>`)
 v.innerHTML=`<div class="detail-nav">${topNav}${stepNav}</div>${guestNote}`+bodyHtml
 const markSeenUI=()=>{if(guest)return;if(!seenSet.has(id))toggleSeen(id,true);if($('markSeen')){$('markSeen').textContent='✓ 已看過';$('markSeen').setAttribute('aria-pressed','true')}}
 if($('favBtn'))$('favBtn').onclick=()=>{toggleFav(id);const on=favSet.has(id);$('favBtn').textContent=on?'★ 已收藏':'☆ 加入收藏';$('favBtn').setAttribute('aria-pressed',String(on))}
 if($('markSeen'))$('markSeen').onclick=()=>{const on=toggleSeen(id);$('markSeen').textContent=on?'✓ 已看過':'標記已看';$('markSeen').setAttribute('aria-pressed',String(on))}
 if(typeof bindPlayerEnhancements==='function')bindPlayerEnhancements({root:v,title:t,onMarkSeen:markSeenUI,store})
 $('share').onclick=async e=>{
  const b=e.target
  if(typeof navigator!=='undefined'&&navigator.share){try{await navigator.share({title:t+' · 知識放映室',text:id+' '+t,url:location.href});return}catch(err){if(err&&err.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(location.href);b.textContent='已複製連結'}catch{const u=$('url');u.hidden=false;u.value=location.href;u.select();b.textContent='請複製下方網址'}
 }
}
if(typeof initLoginUI==='function')loginUI=initLoginUI({auth:authMgr,store})
if(typeof initAdminModal==='function')initAdminModal({auth:authMgr,navMgr,getSeriesList:()=>typeof seriesList!=='undefined'?seriesList:[]})
if(typeof initBackupModal==='function')backupCtrl=initBackupModal({store,seenSet,favSet,saveSet,onRestored:()=>{renderTabs();filter()}})
if(typeof initKeyboardShortcuts==='function')initKeyboardShortcuts({getContext:()=>curCtx})
history.scrollRestoration='manual';onhashchange=route
if($('ewArt'))$('ewArt').insertAdjacentHTML('beforeend',art('EW058'))
renderTabs()
if(typeof window!=='undefined'&&typeof fetch==='function'){navMgr?.load();authMgr.restore().finally(()=>{syncAuthUI();route()})}else{syncAuthUI();route()}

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

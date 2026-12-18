function getSeriesCategories(code,rows){
 if(code==='K')return ['全部','自然科學','心理與學習','經濟與決策','數學與統計','工程與資訊']
 const cats=[]
 for(const r of rows)if((r[0].match(/^([A-Z]+)/)||['',''])[1]===code&&r[2]&&!cats.includes(r[2]))cats.push(r[2])
 return cats.length>1?['全部',...cats]:[]
}

function renderDashboard({el,catalog,series,seenSet,favSet,seriesCfg,epSeries,epNum,onOpenBackup}){
 if(!el)return
 const total=catalog.length,seenCount=seenSet.size,pct=total?Math.round(seenCount*100/total):0
 const inS=catalog.filter(r=>epSeries(r[0])===series)
 const sSeen=inS.filter(r=>seenSet.has(r[0])).length,cfg=seriesCfg(series)
 const next=inS.slice().sort((a,b)=>epNum(a[0])-epNum(b[0])).find(r=>!seenSet.has(r[0]))||catalog.find(r=>!seenSet.has(r[0]))
 el.innerHTML=`<div class="dash-main"><div class="dash-stat"><b>總進度 ${seenCount} / ${total} 集（${pct}%）</b><span>${cfg.name} ${sSeen}/${inS.length} · 收藏 ${favSet.size}</span></div><div class="dash-bar" aria-hidden="true"><i style="width:${pct}%"></i></div></div><div class="dash-acts"><button type="button" id="nextUnseen" ${next?'data-go="'+next[0]+'"':'disabled'}>${next?'▶ 接著看 '+next[0]:'✓ 全數已看'}</button><button type="button" id="syncBtn">⇄ 備份進度</button></div>`
 const go=el.querySelector?.('#nextUnseen'),sync=el.querySelector?.('#syncBtn')
 if(go&&next)go.onclick=()=>{location.hash=next[0]}
 if(sync&&onOpenBackup)sync.onclick=onOpenBackup
}

function initBackupModal({store,seenSet,favSet,saveSet,onRestored}){
 const modal=document.getElementById('syncModal'),txt=document.getElementById('syncText'),msg=document.getElementById('syncMsg')
 const exportBackup=()=>JSON.stringify({seen:[...seenSet],favs:[...favSet],rate:store.get('reel_rate','1'),layout:store.get('reel_layout','grid'),sort:store.get('reel_sort','id-asc')},null,2)
 const importBackup=raw=>{
  const data=JSON.parse(raw)
  if(!data||(!Array.isArray(data.seen)&&!Array.isArray(data.favs)))throw Error('格式不正確')
  let addS=0,addF=0
  for(const id of data.seen||[])if(typeof id==='string'&&!seenSet.has(id)){seenSet.add(id);addS++}
  for(const id of data.favs||[])if(typeof id==='string'&&!favSet.has(id)){favSet.add(id);addF++}
  saveSet('reel_seen',seenSet);saveSet('reel_favs',favSet)
  if(['1','1.25','1.5','2'].includes(String(data.rate)))store.set('reel_rate',String(data.rate))
  if(data.layout==='list'||data.layout==='grid')store.set('reel_layout',data.layout)
  if(['id-asc','id-desc','date-desc','date-asc'].includes(data.sort))store.set('reel_sort',data.sort)
  if(onRestored)onRestored()
  return {seen:addS,favs:addF}
 }
 const open=()=>{if(!modal)return;if(txt)txt.value=exportBackup();if(msg)msg.textContent='';modal.hidden=false}
 const close=document.getElementById('syncClose'),copy=document.getElementById('syncCopy'),dl=document.getElementById('syncDownload'),file=document.getElementById('syncFile'),imp=document.getElementById('syncImport')
 if(close)close.onclick=()=>{modal.hidden=true}
 if(modal)modal.onclick=e=>{if(e.target===modal)modal.hidden=true}
 if(copy&&txt)copy.onclick=async()=>{try{await navigator.clipboard.writeText(txt.value);if(msg)msg.textContent='已複製備份 JSON'}catch{txt.select();if(msg)msg.textContent='請手動全選複製'+(typeof document.execCommand==='function'?'':'')+' JSON'}}
 if(dl)dl.onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([exportBackup()],{type:'application/json'}));a.download='reel-lab-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
 if(file&&txt)file.onchange=()=>{const f=file.files?.[0];if(!f)return;f.text().then(v=>{txt.value=v;const res=importBackup(v);if(msg)msg.textContent=`匯入成功：新增 ${res.seen} 筆已看、${res.favs} 筆收藏`}).catch(()=>{if(msg)msg.textContent='檔案格式錯誤，請確認為 JSON 備份檔'})}
 if(imp&&txt)imp.onclick=()=>{try{const res=importBackup(txt.value);if(msg)msg.textContent=`匯入成功：新增 ${res.seen} 筆已看、${res.favs} 筆收藏`}catch{if(msg)msg.textContent='JSON 格式錯誤，無法匯入'}}
 return {open,exportBackup,importBackup}
}

function bindPlayerEnhancements({root,title,onMarkSeen,store}){
 if(!root||!root.querySelector)return
 const vid=root.querySelector('video'),sbar=root.querySelector('#speedBar')
 if(vid){
  let marked=false,rate=parseFloat(store.get('reel_rate','1'))||1
  const applyRate=r=>{rate=r;vid.playbackRate=r;store.set('reel_rate',String(r));sbar?.querySelectorAll('[data-rate]').forEach(b=>b.classList.toggle('active',+b.dataset.rate===r))}
  vid.addEventListener('loadedmetadata',()=>applyRate(rate))
  if(vid.readyState>=1)applyRate(rate)
  sbar?.addEventListener('click',e=>{const b=e.target.closest?.('[data-rate]');if(b)applyRate(+b.dataset.rate)})
  const markOnce=()=>{if(!marked){marked=true;onMarkSeen()}}
  vid.addEventListener('timeupdate',()=>{if(vid.duration>0&&vid.currentTime/vid.duration>=0.5)markOnce()})
  vid.addEventListener('ended',markOnce)
 }
 const facade=root.querySelector('#ytFacade')
 if(facade){
  const loadYT=()=>{
   const f=document.createElement('iframe')
   f.className='yt-frame';f.src=facade.dataset.embed;f.title=title
   f.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
   f.allowFullscreen=true;f.referrerPolicy='strict-origin-when-cross-origin'
   facade.replaceWith(f);onMarkSeen()
  }
  facade.onclick=loadYT
  facade.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();loadYT()}}
 }
 const ytExt=root.querySelector('#ytExt')
 if(ytExt)ytExt.onclick=()=>onMarkSeen()
}

function initKeyboardShortcuts({getContext}){
 if(typeof window==='undefined')return
 window.addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return
  const tag=e.target?.tagName
  if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT')return
  const ctx=getContext()
  if(!ctx.id){if(e.key==='/'){e.preventDefault();document.getElementById('q')?.focus()}return}
  if(e.key==='ArrowLeft'&&ctx.prev){location.hash=ctx.prev+(ctx.reading?'/read':'')}
  else if(e.key==='ArrowRight'&&ctx.nxt){location.hash=ctx.nxt+(ctx.reading?'/read':'')}
  else if((e.key==='r'||e.key==='R')&&ctx.hasRead){location.hash=ctx.id+(ctx.reading?'':'/read')}
  else if((e.key==='f'||e.key==='F')&&!ctx.reading){document.getElementById('favBtn')?.click()}
 })
}

const $=id=>document.getElementById(id),libs={},remix=r=>r[5]==='remix',version=r=>remix(r)?'科普改編版':r[5]?'節選版':r[3]?'簡介版':'完整版',fmtDate=d=>d?d.replace('--',' ')+'時':'',epNum=id=>+id.slice(-3)
let series='',cat='全部',lastY=0,layout='grid'
const categories=['全部','自然科學','心理與學習','經濟與決策','數學與統計','工程與資訊']
$('cats').innerHTML=categories.map(x=>'<button>'+x+'</button>').join('')
$('cats').onclick=e=>{if(e.target.tagName==='BUTTON'){cat=e.target.textContent;filter()}}
function art(id){
 const n=+id.slice(-3)
 return '<svg viewBox="0 0 300 180" fill="none" stroke="'+['#136b64','#c46936','#435e92'][n%3]+'">'+Array.from({length:18},(_,i)=>'<ellipse cx="150" cy="90" rx="'+(48+i*3)+'" ry="'+(24+n%20)+'" transform="rotate('+(i*(3+n%6)+n*7)+' 150 90)" opacity=".65"/>').join('')+'</svg>'
}
function filter(){
 const q=$('q').value.normalize('NFKC').toUpperCase().replace(/[ #第集]/g,''),m=q.match(/^(EW|K)?0*(\d+)$/),sortBy=($('sort')&&$('sort').value)||'id-asc'
 for(const b of $('cats').children){b.className=b.textContent===cat?'active':'';b.setAttribute('aria-pressed',b.className==='active')}
 const list=catalog.filter(r=>r[0].startsWith(series)&&(cat==='全部'||r[2]===cat)&&(!$('kind').selectedIndex||version(r)===$('kind').value)&&(m?(!m[1]||r[0].startsWith(m[1]))&&+r[0].slice(-3)===+m[2]:r.join(' ').toUpperCase().includes(q))).sort((a,b)=>{
  if(sortBy==='date-desc')return (b[4]||'').localeCompare(a[4]||'')||epNum(b[0])-epNum(a[0])
  if(sortBy==='date-asc')return (a[4]||'').localeCompare(b[4]||'')||epNum(a[0])-epNum(b[0])
  if(sortBy==='id-desc')return epNum(b[0])-epNum(a[0])
  return epNum(a[0])-epNum(b[0])
 })
 $('count').textContent=list.length+' 集'
 $('empty').hidden=!!list.length
 $('cards').className=layout==='list'?'grid list':'grid'
 $('cards').innerHTML=list.map(r=>{const [id,t,c,desc,date]=r,s=!remix(r)&&desc,isEW=id.startsWith('EW'),badge=s?version(r):remix(r)?'▶ 科普改編版':'▶ 影片'
 const cover=r[6]?(r[6].poster?'/api/v1/episodes/'+id+'/poster':''):id+'.jpg'
 return `<a class="card${isEW?' ew':''}" href="#${id}"><div class="art ${s?'paper':''}">${s||!cover?art(id):'<img loading="lazy" src="'+cover+'" alt="">'}${isEW?'':'<b>'+id+'</b>'}<i>${badge}</i></div><div class="info"><div class="meta"><span class="ep-id">${id}</span><time class="ep-date">${fmtDate(date)}</time><small>${c}</small><span class="ep-badge">${badge}</span></div><strong>${t}</strong></div></a>`}).join('')
}
$('q').oninput=$('kind').onchange=$('sort').onchange=filter
$('layout').onclick=()=>{layout=layout==='list'?'grid':'list';$('cards').className=layout==='list'?'grid list':'grid';$('layout').textContent=layout==='list'?'⊞ 卡片':'☰ 清單'}
$('reset').onclick=()=>{$('q').value='';$('kind').selectedIndex=0;$('sort').value='id-asc';cat='全部';filter()}
$('lucky').onclick=()=>{const pool=catalog.filter(x=>x[0].startsWith(series)&&(series==='EW'||!x[3])&&location.hash!=='#'+x[0]);location.hash=pool[Math.floor(Math.random()*pool.length)][0]}
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))
function script(name){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=name+'.js';s.onload=resolve;s.onerror=reject;document.head.append(s)})}
function lesson(s,raw){
 const f=$('frame')
 if(!f||!document.currentScript.src.endsWith(f.dataset.id+'.js'))return
 f.srcdoc=(raw?s:decode(s)).replace(/<\/head>/i,`<script>document.addEventListener("click",e=>{const a=e.target.closest('a[href^="#"]');if(a){e.preventDefault();document.getElementById(a.getAttribute("href").slice(1))?.scrollIntoView()}})</script></head>`).replace(/<!--(chart|lucide|tailwind)-->/g,(_,k)=>'<script>'+decode(libs[k]).replace(/<\/script/gi,'<\\/script')+'</script>')
}
async function route(){
 const [key,mode]=location.hash.slice(1).toUpperCase().split('/'),r=catalog.find(a=>a[0]===key),v=$('view')
 const ew=r?r[0].startsWith('EW'):key==='EW'
 const next=ew?'EW':'K',name=ew?'電磁與科技':'綜合科普'
 if(series!==next){
  series=next;lastY=0;cat='全部'
  $('q').value='';$('kind').selectedIndex=0
  $('tabK').className=ew?'':'active';$('tabEW').className=ew?'active':''
  $('kHero').hidden=ew;$('ewHero').hidden=!ew
  $('cats').hidden=$('kind').hidden=ew
  $('q').placeholder=ew?'搜尋電磁主題或 EW 編號':'搜尋科普主題或 K 編號'
  $('label').textContent=name
  filter()
 }else if(!$('home').hidden&&r)lastY=scrollY
 $('home').hidden=!!r;v.hidden=!r;v.replaceChildren();document.body.className=''
 document.title=(r?r[1]:name)+' · '+'知識放映室'
 if(!r){scrollTo(0,lastY);return}
 scrollTo(0,0)
 const [id,t,c,desc,date,excerpt,live]=r,s=remix(r)?null:desc
 const api='/api/v1/episodes/'+id
 const poster=live?(live.poster?api+'/poster':''):id+'.jpg'
 const movie=live?api+'/video':id+'.mp4'
 const ytId=!live&&typeof ytMap!=='undefined'&&ytMap[id]
 const player=ytId?`<iframe class="yt-frame" src="https://www.youtube-nocookie.com/embed/${ytId}?rel=0&playsinline=1" title="${t}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`:`<video controls playsinline preload="metadata" poster="${poster}" src="${movie}"></video>`
 const ytLink=ytId?`<a class="btn" href="https://youtube.com/shorts/${ytId}" target="_blank" rel="noopener">在 YouTube 觀看</a>`:''
 const share='<button id="share">複製單集連結</button><input hidden readonly id="url" aria-label="單集網址">'
 if(!s&&mode==='READ'){
 document.body.className='reading'
 v.innerHTML=`<div class="bar"><a class="btn" href="#${id}">回單集</a><b>${id}　${t}</b><a class="btn" href="#${series}">${name}</a></div><iframe id="frame" data-id="${id}" sandbox="allow-scripts" referrerpolicy="no-referrer" title="${t}"></iframe>`
 if(remix(r)){ $('frame').src=id+'.html';return }
 if(live){
  const frame=$('frame')
  try{
   const res=await fetch(api+'/html')
   if(!res.ok)throw Error()
   const html=await res.text()
   frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri \'none\'; form-action \'none\'"><meta name="viewport" content="width=device-width,initial-scale=1">'+html
  }catch{frame.srcdoc='<p>圖解載入失敗，請重新整理。</p>'}
  return
 }
 try{await Promise.all(['chart','tailwind','lucide'].filter(x=>!libs[x]).map(script));await script(id)}catch{if($('frame'))$('frame').srcdoc='<p>載入失敗，請重新整理。</p>'}
 return
 }
 const intro=`<small>${id}　/　${c}　/　${version(r)}</small><h1>${t}</h1><div class="notice">${live?"上架時間":"原始時段"}　${date.replace('--',' ')} 時</div>`
 v.innerHTML=`<div class="actions"><a href="#${series}">☷　回到${name}</a></div>`+(s?`<article>${intro}<div class="actions">${share}</div><p>${s}</p>${excerpt?'<h2>原文節選</h2>'+excerpt.map(x=>'<p>'+x+'</p>').join(''):''}<div class="notice">${excerpt?'本頁節錄原互動文章的部分段落。':'本頁為重新撰寫的科普背景簡介。'}未收錄原影片與互動頁。</div></article>`:`<div class="detail">${player}<div>${intro}${remix(r)?'<p style="margin-top:16px">'+desc+'</p><p class="notice">影片與互動圖解均為重新製作的科普版，採用合成旁白。</p>':''}<div class="actions"><a class="btn primary" href="#${id}/read">開啟互動圖解</a>${ytLink}${share}</div></div></div>`)
 $('share').onclick=async e=>{const b=e.target;try{await navigator.clipboard.writeText(location.href);b.textContent='已複製連結'}catch{const u=$('url');u.hidden=false;u.value=location.href;u.select();b.textContent='請複製下方網址'}}
}
history.scrollRestoration='manual';onhashchange=route;$('ewHero').insertAdjacentHTML('beforeend',art('EW058'));route()

if(typeof fetch==='function'&&location.protocol!=='file:'&&!(location.hostname||'').endsWith('.github.io')){
 fetch('/api/v1/episodes',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(rows=>{
  if(!rows.length)return
  catalog.unshift(...rows)
  filter()
  if(rows.some(r=>location.hash.toUpperCase().split('/')[0]==='#'+r[0]))route()
 }).catch(()=>{const note=document.createElement('p');note.textContent='暫時無法取得新集數，仍可瀏覽原有內容。';$('home').prepend(note)})
}

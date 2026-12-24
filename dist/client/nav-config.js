function navEsc(s){
 return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
}

function normalizeNavConfig(raw){
 const r=raw&&typeof raw==='object'?raw:{}
 const order=[]
 if(Array.isArray(r.order)){
  for(const x of r.order){
   const c=String(x||'').trim().toUpperCase()
   if(c&&/^[A-Z]{1,6}$/.test(c)&&!order.includes(c))order.push(c)
  }
 }
 const groups=[],seenIds=new Set()
 if(Array.isArray(r.groups)){
  r.groups.forEach((g,i)=>{
   if(!g||typeof g!=='object')return
   const name=String(g.name||'').trim().slice(0,24)
   if(!name)return
   let id=String(g.id||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,24)||('g'+(i+1))
   while(seenIds.has(id))id+='x'
   seenIds.add(id)
   const series=[]
   if(Array.isArray(g.series)){
    for(const x of g.series){
     const c=String(x||'').trim().toUpperCase()
     if(c&&/^[A-Z]{1,6}$/.test(c)&&!series.includes(c))series.push(c)
    }
   }
   groups.push({id,name,series})
  })
 }
 return {order,groups}
}

function applySeriesOrder(list,navCfg){
 const order=Array.isArray(navCfg?.order)?navCfg.order:[]
 if(!order.length)return list.slice()
 const idxMap=new Map(order.map((c,i)=>[c,i]))
 return list.map((item,origIdx)=>({item,origIdx,rank:idxMap.has(item.code)?idxMap.get(item.code):10000+origIdx}))
  .sort((a,b)=>a.rank-b.rank||a.origIdx-b.origIdx)
  .map(x=>x.item)
}

function visibleNavGroups(navCfg,visibleCodes){
 const groups=Array.isArray(navCfg?.groups)?navCfg.groups:[]
 const vis=Array.isArray(visibleCodes)?visibleCodes:[]
 const visSet=new Set(vis)
 const out=[]
 for(const g of groups){
  const gSet=new Set(Array.isArray(g.series)?g.series:[])
  const codes=vis.filter(c=>gSet.has(c)&&visSet.has(c))
  if(codes.length)out.push({id:g.id,name:g.name,series:codes})
 }
 return out
}

function createNavConfigManager({config,auth,fetchFn,storage,onChange}){
 const KEY='reel_nav_cfg'
 let cfg={order:[],groups:[]}
 try{
  const saved=storage?.getItem(KEY)
  if(saved)cfg=normalizeNavConfig(JSON.parse(saved))
 }catch(e){console.warn('nav cache read failed',e)}
 const persist=()=>{
  if(!storage)return
  try{storage.setItem(KEY,JSON.stringify(cfg))}catch(e){console.warn('nav cache write failed',e)}
 }
 const getConfig=()=>({order:cfg.order.slice(),groups:cfg.groups.map(g=>({id:g.id,name:g.name,series:g.series.slice()}))})
 const setConfig=(raw,emit=true)=>{
  const next=normalizeNavConfig(raw)
  const changed=JSON.stringify(next)!==JSON.stringify(cfg)
  cfg=next
  persist()
  if(emit&&changed&&onChange)onChange(getConfig())
  return getConfig()
 }
 const reqJson=async(url,opts={})=>{
  const ctrl=typeof AbortController!=='undefined'?new AbortController():null
  const tid=ctrl?setTimeout(()=>ctrl.abort(),config?.timeoutMs||10000):null
  try{
   const res=await fetchFn(url,ctrl?{...opts,signal:ctrl.signal}:opts)
   const text=await res.text()
   const data=text?JSON.parse(text):null
   if(!res.ok)throw Error(data?.error||('HTTP '+res.status))
   return data
  }finally{if(tid)clearTimeout(tid)}
 }
 const load=async()=>{
  if(!config?.dbUrl||typeof fetchFn!=='function')return getConfig()
  try{
   const data=await reqJson(`${config.dbUrl}/siteConfig/nav.json`,{cache:'no-cache'})
   if(data&&typeof data==='object')setConfig(data,true)
   else setConfig({order:[],groups:[]},true)
  }catch(e){console.warn('nav config load failed',e)}
  return getConfig()
 }
 const save=async nextRaw=>{
  if(!config?.dbUrl||typeof fetchFn!=='function')throw Error('資料庫尚未設定')
  const tok=await auth.getValidToken()
  const norm=normalizeNavConfig(nextRaw)
  await reqJson(`${config.dbUrl}/siteConfig/nav.json?auth=${encodeURIComponent(tok)}`,{
   method:'PUT',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({...norm,updatedAt:Date.now()})
  })
  cfg=norm
  persist()
  if(onChange)onChange(getConfig())
  return getConfig()
 }
 return {getConfig,setConfig,load,save}
}

function initNavAdminUI({container,navMgr,getSeriesList,setMsg}){
 if(!container)return {render(){},sync(){}}
 let draft={order:[],groups:[]}
 const seriesMap=()=>new Map(getSeriesList().map(s=>[s.code,s]))
 const buildDraft=()=>{
  const cur=navMgr.getConfig(),allCodes=getSeriesList().map(s=>s.code)
  const order=cur.order.filter(c=>allCodes.includes(c))
  for(const c of allCodes)if(!order.includes(c))order.push(c)
  const groups=cur.groups.map(g=>({id:g.id,name:g.name,series:g.series.filter(c=>allCodes.includes(c))}))
  draft={order,groups}
 }
 const syncFromDom=()=>{
  container.querySelectorAll('.nav-group-card').forEach((card,gi)=>{
   const g=draft.groups[gi]
   if(!g)return
   const nameInput=card.querySelector('.ng-name')
   if(nameInput)g.name=nameInput.value.trim().slice(0,24)
   g.series=[...card.querySelectorAll('.ng-chk input:checked')].map(i=>i.value)
  })
 }
 const renderBoxes=(checked=[])=>{
  const sm=seriesMap()
  return draft.order.map(code=>{
   const s=sm.get(code)
   return `<label class="chk ng-chk"><input type="checkbox" value="${navEsc(code)}"${checked.includes(code)?' checked':''}>${navEsc(code)}${s?' '+navEsc(s.name):''}</label>`
  }).join('')
 }
 const render=()=>{
  const sm=seriesMap()
  const orderHtml=draft.order.map((code,i)=>{
   const s=sm.get(code)
   return `<div class="nav-order-row" data-idx="${i}"><span class="nav-order-num">${i+1}</span><span class="nav-order-name">${navEsc(code)}　${navEsc(s?.name||code)}</span><div class="nav-acts"><button type="button" data-mv="-1"${i===0?' disabled':''} aria-label="上移">↑</button><button type="button" data-mv="1"${i===draft.order.length-1?' disabled':''} aria-label="下移">↓</button></div></div>`
  }).join('')
  const groupsHtml=draft.groups.length?draft.groups.map((g,gi)=>`<div class="nav-group-card" data-gi="${gi}"><div class="nav-group-head"><input type="text" class="ng-name" value="${navEsc(g.name)}" maxlength="24" placeholder="群組名稱" aria-label="群組名稱"><div class="nav-acts"><button type="button" data-gm="-1"${gi===0?' disabled':''} aria-label="群組上移">↑</button><button type="button" data-gm="1"${gi===draft.groups.length-1?' disabled':''} aria-label="群組下移">↓</button><button type="button" class="ad-kick" data-gdel="${gi}">刪除</button></div></div><div class="admin-series">${renderBoxes(g.series)}</div></div>`).join(''):'<p class="notice" style="margin:6px 0">尚未建立自訂群組（建立後，上排清單左側會自動出現下拉快速選單）。</p>'
  container.innerHTML=`<div class="nav-sec"><div class="detail-nav" style="margin:0 0 8px"><strong>播放清單順序編排</strong><button type="button" id="navResetOrder" style="min-height:34px;padding:4px 10px;font-size:.8rem">重設預設排序</button></div><div class="nav-order-list">${orderHtml}</div></div><div class="nav-sec"><strong style="display:block;margin-bottom:6px">自訂群組（下拉快速選單）</strong><div class="admin-add" style="margin:0 0 10px"><div class="nav-add-row"><input type="text" id="navNewGroupName" maxlength="24" placeholder="例如：軍事與電戰、科普與留學"><button type="button" id="navAddGroup">＋ 新增群組</button></div><div class="admin-series" id="navNewGroupBoxes" style="margin-top:8px">${renderBoxes([])}</div></div>${groupsHtml}</div><div class="detail-nav" style="margin:12px 0 0;justify-content:flex-end"><button type="button" id="navSaveBtn" class="primary">儲存並套用全站</button></div>`
 }
 const swap=(arr,i,j)=>{const t=arr[i];arr[i]=arr[j];arr[j]=t}
 container.onclick=async e=>{
  const mv=e.target?.closest?.('[data-mv]')
  if(mv){
   syncFromDom()
   const i=Number(mv.closest('.nav-order-row')?.dataset.idx),j=i+Number(mv.dataset.mv)
   if(j>=0&&j<draft.order.length){swap(draft.order,i,j);render()}
   return
  }
  const gm=e.target?.closest?.('[data-gm]')
  if(gm){
   syncFromDom()
   const i=Number(gm.closest('.nav-group-card')?.dataset.gi),j=i+Number(gm.dataset.gm)
   if(j>=0&&j<draft.groups.length){swap(draft.groups,i,j);render()}
   return
  }
  const gdel=e.target?.closest?.('[data-gdel]')
  if(gdel){
   syncFromDom()
   draft.groups.splice(Number(gdel.dataset.gdel),1)
   render()
   return
  }
  if(e.target?.id==='navResetOrder'){
   syncFromDom()
   draft.order=getSeriesList().map(s=>s.code)
   render()
   return
  }
  if(e.target?.id==='navAddGroup'){
   syncFromDom()
   const nameEl=container.querySelector('#navNewGroupName')
   const name=nameEl?.value.trim().slice(0,24)||''
   if(!name){setMsg?.('請輸入群組名稱',true);return}
   const series=[...container.querySelectorAll('#navNewGroupBoxes input:checked')].map(i=>i.value)
   if(!series.length){setMsg?.('請至少勾選一個播放清單',true);return}
   draft.groups.push({id:'g'+Date.now().toString(36).slice(-5),name,series})
   setMsg?.('')
   render()
   return
  }
  if(e.target?.id==='navSaveBtn'){
   syncFromDom()
   const btn=e.target
   btn.disabled=true
   try{
    await navMgr.save(draft)
    buildDraft();render()
    setMsg?.('已儲存播放清單順序與群組，全站立即生效')
   }catch(err){
    setMsg?.('儲存失敗：'+(err?.message||err),true)
   }finally{btn.disabled=false}
  }
 }
 return {render(){buildDraft();render()},sync:syncFromDom}
}

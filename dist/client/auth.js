function visibleSeriesCodes(user,allCodes,ytMap){
 if(!user||user.enabled===false)return []
 if(user.role==='admin')return allCodes.slice()
 if(Array.isArray(user.allowedSeries)&&user.allowedSeries.length>0)return allCodes.filter(c=>user.allowedSeries.includes(c))
 if(user.role==='plus')return allCodes.slice()
 const ytCodes=new Set(Object.keys(ytMap||{}).map(id=>(String(id).match(/^([A-Z]+)/)||['',''])[1]).filter(Boolean))
 return ytCodes.size?allCodes.filter(c=>ytCodes.has(c)):allCodes.slice()
}

function canAccessEpisode(user,epId,ytMap){
 if(!user||user.enabled===false)return false
 if(user.role==='admin')return true
 const code=(String(epId||'').match(/^([A-Z]+)/)||['',''])[1]
 if(Array.isArray(user.allowedSeries)&&user.allowedSeries.length>0&&!user.allowedSeries.includes(code))return false
 if(user.role==='plus')return true
 return Boolean(ytMap&&ytMap[epId])
}

function mapAuthError(raw){
 const code=String(raw||'').split(' ')[0]
 const map={
  EMAIL_NOT_FOUND:'電子郵件或密碼錯誤',
  INVALID_PASSWORD:'電子郵件或密碼錯誤',
  INVALID_LOGIN_CREDENTIALS:'電子郵件或密碼錯誤',
  INVALID_EMAIL:'電子郵件格式不正確',
  USER_DISABLED:'此帳號已被停用',
  EMAIL_EXISTS:'此 Email 已被註冊',
  WEAK_PASSWORD:'密碼至少需 6 個字元',
  TOO_MANY_ATTEMPTS_TRY_LATER:'嘗試次數過多，請稍後再試'
 }
 return map[code]||(raw||'驗證失敗，請稍後再試')
}

function countActiveSessions(map,nowMs,activeMs=120000,staleMs=150000){
 const activeKeys=[],staleKeys=[]
 if(!map||typeof map!=='object')return {activeKeys,staleKeys}
 for(const [k,v] of Object.entries(map)){
  const t=v&&typeof v.t==='number'?v.t:NaN
  if(!Number.isFinite(t))continue
  const age=nowMs-t
  if(age<=activeMs&&age>=-60000)activeKeys.push(k)
  else if(age>staleMs)staleKeys.push(k)
 }
 return {activeKeys,staleKeys}
}

function normalizeProfile(uid,email,raw){
 const p=raw&&typeof raw==='object'?raw:{}
 const role=['admin','plus','basic'].includes(p.role)?p.role:'basic'
 const allowedSeries=Array.isArray(p.allowedSeries)?p.allowedSeries.filter(x=>typeof x==='string'):[]
 const maxSessions=Math.max(0,parseInt(p.maxSessions,10)||0)
 return {uid,email:p.email||email||'',name:p.name||(p.email||email||'').split('@')[0]||'會員',role,allowedSeries,maxSessions,enabled:p.enabled!==false}
}

function createAuthManager({config,fetchFn,storage,sessionStore,onChange}){
 const STORE_KEY='reel_auth',EMAIL_KEY='reel_last_email',DEV_KEY='reel_dev_id'
 let session=null,mockUser=null,persist=true,hb=null
 const getDevId=()=>{
  let id=''
  try{id=(storage?.getItem(DEV_KEY)||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,24)}catch(e){console.warn('devId read failed',e)}
  if(!id){id='d'+Math.random().toString(36).slice(2,12)+Date.now().toString(36).slice(-4);try{storage?.setItem(DEV_KEY,id)}catch(e){console.warn('devId write failed',e)}}
  return id
 }
 const devId=getDevId()
 const rm=(s,k)=>{if(!s)return;try{s.removeItem(k)}catch(e){console.warn('auth storage clear failed',e)}}
 const save=()=>{
  try{
   const target=persist?storage:sessionStore,other=persist?sessionStore:storage
   if(session){if(target)target.setItem(STORE_KEY,JSON.stringify(session));rm(other,STORE_KEY)}
   else{rm(storage,STORE_KEY);rm(sessionStore,STORE_KEY)}
  }catch(e){console.warn('auth storage write failed',e)}
 }
 const load=()=>{
  for(const [s,isPersist] of [[sessionStore,false],[storage,true]]){
   if(!s)continue
   try{
    const raw=s.getItem(STORE_KEY)
    if(raw){persist=isPersist;return JSON.parse(raw)}
   }catch(e){console.warn('auth storage parse failed',e)}
  }
  return null
 }
 const emit=reason=>{if(onChange)onChange(getUser(),reason)}
 const getUser=()=>{
  if(mockUser!==undefined&&mockUser!==null)return mockUser
  return session?.profile||null
 }
 const reqJson=async(url,opts={})=>{
  const ctrl=typeof AbortController!=='undefined'?new AbortController():null
  const tid=ctrl?setTimeout(()=>ctrl.abort(),config.timeoutMs||10000):null
  try{
   const res=await fetchFn(url,ctrl?{...opts,signal:ctrl.signal}:opts)
   const text=await res.text()
   const data=text?JSON.parse(text):null
   if(!res.ok){
    const msg=data?.error?.message||('HTTP '+res.status)
    throw Error(mapAuthError(msg))
   }
   return data
  }finally{if(tid)clearTimeout(tid)}
 }
 const fetchProfile=async(uid,idToken)=>{
  const raw=await reqJson(`${config.dbUrl}/users/${encodeURIComponent(uid)}.json?auth=${encodeURIComponent(idToken)}`)
  if(raw&&raw.enabled===false)throw Error('此帳號已被管理者停用，請聯絡管理者。')
  return normalizeProfile(uid,session?.email||'',raw)
 }
 const refreshToken=async rtok=>{
  const data=await reqJson(`${config.tokenApi}/token?key=${encodeURIComponent(config.apiKey)}`,{
   method:'POST',
   headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:`grant_type=refresh_token&refresh_token=${encodeURIComponent(rtok)}`
  })
  return {
   idToken:data.id_token,
   refreshToken:data.refresh_token,
   expiresAt:Date.now()+Number(data.expires_in||3600)*1000,
   uid:data.user_id
  }
 }
 const getValidToken=async()=>{
  if(!session?.idToken)throw Error('尚未登入')
  if(Date.now()<(session.expiresAt||0)-120000)return session.idToken
  const r=await refreshToken(session.refreshToken)
  session={...session,idToken:r.idToken,refreshToken:r.refreshToken,expiresAt:r.expiresAt,uid:r.uid||session.uid}
  save()
  return session.idToken
 }
 const releaseSession=(uid,tok,keepalive=false)=>{
  if(!uid||!tok||!config?.dbUrl||typeof fetchFn!=='function')return
  fetchFn(`${config.dbUrl}/userSessions/${encodeURIComponent(uid)}/${encodeURIComponent(devId)}.json?auth=${encodeURIComponent(tok)}`,{method:'DELETE',keepalive}).catch(e=>console.warn('session release failed',e))
 }
 const claimSession=async(uid,tok,profile)=>{
  if(!config?.dbUrl||typeof fetchFn!=='function')return
  const path=`${config.dbUrl}/userSessions/${encodeURIComponent(uid)}`
  const res=await reqJson(`${path}/${encodeURIComponent(devId)}.json?auth=${encodeURIComponent(tok)}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:{'.sv':'timestamp'}})})
  const nowMs=typeof res?.t==='number'?res.t:Date.now()
  const all=await reqJson(`${path}.json?auth=${encodeURIComponent(tok)}`)
  const {activeKeys,staleKeys}=countActiveSessions(all,nowMs)
  for(const k of staleKeys.slice(0,5))fetchFn(`${path}/${encodeURIComponent(k)}.json?auth=${encodeURIComponent(tok)}`,{method:'DELETE'}).catch(e=>console.warn('stale session prune failed',e))
  if(profile.role!=='admin'&&profile.maxSessions>0){
   const others=activeKeys.filter(k=>k!==devId)
   if(others.length>=profile.maxSessions){
    releaseSession(uid,tok,false)
    throw Error(`此帳號同時在線人數已達上限（最多 ${profile.maxSessions} 人），請先登出其他裝置或稍後再試。`)
   }
  }
 }
 const onHide=()=>{if(session?.uid&&session?.idToken)releaseSession(session.uid,session.idToken,true)}
 const stopBeat=()=>{if(hb){clearInterval(hb);hb=null}if(typeof window!=='undefined')window.removeEventListener('pagehide',onHide)}
 const startBeat=()=>{
  stopBeat()
  if(typeof window==='undefined'||typeof setInterval!=='function'||!session||mockUser)return
  window.addEventListener('pagehide',onHide)
  hb=setInterval(async()=>{
   if(!session||mockUser||(typeof document!=='undefined'&&document.hidden))return
   try{
    const tok=await getValidToken()
    const profile=await fetchProfile(session.uid,tok)
    await claimSession(session.uid,tok,profile)
    session={...session,profile};save()
   }catch(e){
    console.warn('session heartbeat ended',e)
    signOut(e?.message||'登入狀態已失效，請重新登入。')
   }
  },45000)
 }
 const signOut=(reason='')=>{
  stopBeat()
  if(session?.uid&&session?.idToken)releaseSession(session.uid,session.idToken,false)
  mockUser=null;session=null;save();emit(reason)
 }
 const restore=async()=>{
  if(!config?.apiKey||!config?.dbUrl||typeof fetchFn!=='function')return null
  const saved=load()
  if(!saved?.refreshToken)return null
  session=saved
  try{
   const tok=await getValidToken()
   const profile=await fetchProfile(session.uid,tok)
   await claimSession(session.uid,tok,profile)
   session={...session,profile}
   save();startBeat();emit()
   return profile
  }catch(e){
   console.warn('auth restore cleared',e)
   stopBeat();session=null;save();emit(e?.message||'')
   return null
  }
 }
 const signIn=async(email,password,remember=true)=>{
  mockUser=null
  persist=remember!==false
  const cleanEmail=String(email||'').trim()
  if(!cleanEmail||!password)throw Error('請輸入電子郵件與密碼')
  const data=await reqJson(`${config.authApi}/accounts:signInWithPassword?key=${encodeURIComponent(config.apiKey)}`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({email:cleanEmail,password,returnSecureToken:true})
  })
  session={uid:data.localId,email:data.email||cleanEmail,idToken:data.idToken,refreshToken:data.refreshToken,expiresAt:Date.now()+Number(data.expiresIn||3600)*1000,profile:null}
  try{
   const profile=await fetchProfile(session.uid,session.idToken)
   await claimSession(session.uid,session.idToken,profile)
   session.profile=profile
   if(storage){try{if(persist)storage.setItem(EMAIL_KEY,cleanEmail);else storage.removeItem(EMAIL_KEY)}catch(e){console.warn('email remember failed',e)}}
   save();startBeat();emit()
   return profile
  }catch(e){
   stopBeat();session=null;save()
   throw e
  }
 }
 const sendReset=async email=>{
  const cleanEmail=String(email||'').trim()
  if(!cleanEmail)throw Error('請先輸入電子郵件')
  await reqJson(`${config.authApi}/accounts:sendOobCode?key=${encodeURIComponent(config.apiKey)}`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({requestType:'PASSWORD_RESET',email:cleanEmail})
  })
 }
 const adminListUsers=async()=>{
  const tok=await getValidToken()
  const data=await reqJson(`${config.dbUrl}/users.json?auth=${encodeURIComponent(tok)}`)
  if(!data||typeof data!=='object')return []
  return Object.entries(data).map(([uid,raw])=>normalizeProfile(uid,raw?.email||'',raw)).sort((a,b)=>(a.role==='admin'?0:a.role==='plus'?1:2)-(b.role==='admin'?0:b.role==='plus'?1:2)||a.email.localeCompare(b.email))
 }
 const adminSaveUser=async(uid,record)=>{
  const tok=await getValidToken()
  const body={
   email:String(record.email||'').trim(),
   name:String(record.name||'').trim()||String(record.email||'').split('@')[0],
   role:['admin','plus','basic'].includes(record.role)?record.role:'basic',
   allowedSeries:Array.isArray(record.allowedSeries)?record.allowedSeries:[],
   maxSessions:Math.max(0,parseInt(record.maxSessions,10)||0),
   enabled:record.enabled!==false,
   updatedAt:Date.now()
  }
  await reqJson(`${config.dbUrl}/users/${encodeURIComponent(uid)}.json?auth=${encodeURIComponent(tok)}`,{
   method:'PUT',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify(body)
  })
  if(session?.uid===uid){
   session.profile=normalizeProfile(uid,body.email,body)
   save();emit()
  }
  return body
 }
 const adminCreateUser=async({email,password,name,role,allowedSeries,maxSessions=1})=>{
  const cleanEmail=String(email||'').trim()
  if(!cleanEmail||!password||password.length<6)throw Error('請輸入有效 Email 與至少 6 碼密碼')
  const tok=await getValidToken()
  const created=await reqJson(`${config.authApi}/accounts:signUp?key=${encodeURIComponent(config.apiKey)}`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({email:cleanEmail,password,returnSecureToken:false})
  })
  const uid=created.localId
  if(!uid)throw Error('建立帳號失敗')
  const body=await adminSaveUser(uid,{email:cleanEmail,name,role,allowedSeries,maxSessions,enabled:true})
  return normalizeProfile(uid,cleanEmail,body)
 }
 const adminListSessions=async()=>{
  const tok=await getValidToken()
  const data=await reqJson(`${config.dbUrl}/userSessions.json?auth=${encodeURIComponent(tok)}`)
  const out={},nowMs=Date.now()
  if(data&&typeof data==='object')for(const [uid,map] of Object.entries(data))out[uid]=countActiveSessions(map,nowMs).activeKeys.length
  return out
 }
 const adminClearSessions=async uid=>{
  const tok=await getValidToken()
  await reqJson(`${config.dbUrl}/userSessions/${encodeURIComponent(uid)}.json?auth=${encodeURIComponent(tok)}`,{method:'DELETE'})
 }
 const setMockUser=u=>{mockUser=u||null;emit()}
 return {restore,signIn,sendReset,signOut,getUser,getValidToken,adminListUsers,adminSaveUser,adminCreateUser,adminListSessions,adminClearSessions,setMockUser}
}

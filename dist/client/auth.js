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

function normalizeProfile(uid,email,raw){
 const p=raw&&typeof raw==='object'?raw:{}
 const role=['admin','plus','basic'].includes(p.role)?p.role:'basic'
 const allowedSeries=Array.isArray(p.allowedSeries)?p.allowedSeries.filter(x=>typeof x==='string'):[]
 return {uid,email:p.email||email||'',name:p.name||(p.email||email||'').split('@')[0]||'會員',role,allowedSeries,enabled:p.enabled!==false}
}

function createAuthManager({config,fetchFn,storage,sessionStore,onChange}){
 const STORE_KEY='reel_auth',EMAIL_KEY='reel_last_email'
 let session=null,mockUser=null,persist=true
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
 const emit=()=>{if(onChange)onChange(getUser())}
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
 const signOut=()=>{
  mockUser=null;session=null;save();emit()
 }
 const restore=async()=>{
  if(!config?.apiKey||!config?.dbUrl||typeof fetchFn!=='function')return null
  const saved=load()
  if(!saved?.refreshToken)return null
  session=saved
  try{
   const tok=await getValidToken()
   const profile=await fetchProfile(session.uid,tok)
   session={...session,profile}
   save();emit()
   return profile
  }catch(e){
   console.warn('auth restore cleared',e)
   session=null;save();emit()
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
   session.profile=profile
   if(storage){try{if(persist)storage.setItem(EMAIL_KEY,cleanEmail);else storage.removeItem(EMAIL_KEY)}catch(e){console.warn('email remember failed',e)}}
   save();emit()
   return profile
  }catch(e){
   session=null;save()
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
 const adminCreateUser=async({email,password,name,role,allowedSeries})=>{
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
  const body=await adminSaveUser(uid,{email:cleanEmail,name,role,allowedSeries,enabled:true})
  return normalizeProfile(uid,cleanEmail,body)
 }
 const setMockUser=u=>{mockUser=u||null;emit()}
 return {restore,signIn,sendReset,signOut,getUser,getValidToken,adminListUsers,adminSaveUser,adminCreateUser,setMockUser}
}

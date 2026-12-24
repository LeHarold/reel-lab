function escHtml(s){
 return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
}

function randomPassword(len=10){
 const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
 let out=''
 for(let i=0;i<len;i++)out+=chars[Math.floor(Math.random()*chars.length)]
 return out
}

function initAdminModal({auth,getSeriesList}){
 const modal=document.getElementById('adminModal'),btn=document.getElementById('adminBtn')
 const close=document.getElementById('adminClose'),refresh=document.getElementById('adminRefresh')
 const listEl=document.getElementById('adminUsers'),msgEl=document.getElementById('adminMsg')
 const form=document.getElementById('adminAddForm'),genBtn=document.getElementById('adminGenPw')
 const newSeriesEl=document.getElementById('adminNewSeries')
 if(!modal)return {open(){}}
 const setMsg=(t,err)=>{if(msgEl){msgEl.textContent=t||'';msgEl.style.color=err?'#b42318':'#08685c'}}
 const renderSeriesBoxes=(checked=[])=>getSeriesList().map(s=>`<label class="chk"><input type="checkbox" value="${escHtml(s.code)}"${checked.includes(s.code)?' checked':''}>${escHtml(s.code)}</label>`).join('')
 const loadUsers=async()=>{
  if(!listEl)return
  listEl.innerHTML='<p class="notice">載入成員清單中…</p>'
  try{
   const users=await auth.adminListUsers()
   const me=auth.getUser()?.uid
   if(!users.length){listEl.innerHTML='<p class="notice">目前尚無成員資料。</p>';return}
   listEl.innerHTML=users.map(u=>`<div class="admin-row" data-uid="${escHtml(u.uid)}" data-email="${escHtml(u.email)}">
    <div class="admin-meta"><input class="ad-name" type="text" value="${escHtml(u.name)}" aria-label="顯示名稱"><small>${escHtml(u.email)}${u.uid===me?'（目前登入）':''}</small></div>
    <div class="admin-ctrl">
     <select class="ad-role" aria-label="權限等級">
      <option value="basic"${u.role==='basic'?' selected':''}>一般會員（僅 YouTube）</option>
      <option value="plus"${u.role==='plus'?' selected':''}>Plus 會員（全部內容）</option>
      <option value="admin"${u.role==='admin'?' selected':''}>管理者</option>
     </select>
     <label class="chk"><input type="checkbox" class="ad-on"${u.enabled?' checked':''}${u.uid===me?' disabled':''}>啟用</label>
     <button type="button" class="ad-save primary">儲存</button>
    </div>
    <div class="admin-series"><small>指定可見播放清單（一般／Plus 適用；不勾則 Plus 看全站、一般看含 YouTube 系列）：</small>${renderSeriesBoxes(u.allowedSeries)}</div>
   </div>`).join('')
  }catch(e){
   listEl.innerHTML=''
   setMsg('載入失敗：'+(e?.message||e),true)
  }
 }
 const open=()=>{
  setMsg('')
  if(newSeriesEl)newSeriesEl.innerHTML=renderSeriesBoxes([])
  modal.hidden=false
  loadUsers()
 }
 if(btn)btn.onclick=open
 if(close)close.onclick=()=>{modal.hidden=true}
 if(modal)modal.onclick=e=>{if(e.target===modal)modal.hidden=true}
 if(refresh)refresh.onclick=()=>{setMsg('');loadUsers()}
 if(genBtn)genBtn.onclick=()=>{const pw=document.getElementById('adminNewPw');if(pw){pw.value=randomPassword(10);pw.type='text'}}
 if(listEl)listEl.onclick=async e=>{
  const saveBtn=e.target?.closest?.('.ad-save')
  if(!saveBtn)return
  const row=saveBtn.closest('.admin-row')
  if(!row)return
  const uid=row.dataset.uid,email=row.dataset.email
  const name=row.querySelector('.ad-name')?.value.trim()||''
  const role=row.querySelector('.ad-role')?.value||'basic'
  const enabled=row.querySelector('.ad-on')?.checked!==false
  const allowedSeries=[...row.querySelectorAll('.admin-series input:checked')].map(i=>i.value)
  saveBtn.disabled=true
  try{
   await auth.adminSaveUser(uid,{email,name,role,allowedSeries,enabled})
   setMsg(`已更新「${name||email}」權限`)
  }catch(err){
   setMsg('儲存失敗：'+(err?.message||err),true)
  }finally{saveBtn.disabled=false}
 }
 if(form)form.onsubmit=async e=>{
  e.preventDefault()
  const email=document.getElementById('adminNewEmail')?.value.trim()||''
  const name=document.getElementById('adminNewName')?.value.trim()||''
  const password=document.getElementById('adminNewPw')?.value||''
  const role=document.getElementById('adminNewRole')?.value||'basic'
  const allowedSeries=newSeriesEl?[...newSeriesEl.querySelectorAll('input:checked')].map(i=>i.value):[]
  const submit=form.querySelector('button[type="submit"]')
  if(submit)submit.disabled=true
  try{
   await auth.adminCreateUser({email,password,name,role,allowedSeries})
   form.reset()
   setMsg(`已新增帳號：${email}（初始密碼：${password}，請私訊交給對方並建議登入後修改）`)
   await loadUsers()
  }catch(err){
   setMsg('新增失敗：'+(err?.message||err),true)
  }finally{if(submit)submit.disabled=false}
 }
 return {open,loadUsers}
}

const fingerprint='5D40D79C9372572D9F81DD4AB6ABABB2190425A8C44FF6658FCC97A13230E4DB'
const root='/api/v1/episodes'
const categories=['自然科學','心理與學習','經濟與決策','數學與統計','工程與資訊']
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
const fail=(error,status=422)=>reply({error},status)
async function hash(data){
 const digest=await crypto.subtle.digest('SHA-256',typeof data==='string'?new TextEncoder().encode(data):data)
 return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('').toUpperCase()
}
async function authorized(req){
 const key=req.headers.get('X-Reel-Key')||''
 return /^[0-9A-F]{64}$/.test(key)&&await hash(key)===fingerprint
}
function mp4(bytes){
 const view=new DataView(bytes),decoder=new TextDecoder('latin1')
 let video=false,media=false
 for(let i=0;i<bytes.byteLength;){
  if(i+8>bytes.byteLength)return false
  const size=view.getUint32(i),tag=decoder.decode(new Uint8Array(bytes,i+4,4))
  if((!i&&tag!=='ftyp')||size<8||i+size>bytes.byteLength)return false
  if(tag==='mdat'&&size>128)media=true
  if(tag==='moov'&&size<2000000){
   const meta=decoder.decode(new Uint8Array(bytes,i,size))
   video=meta.includes('vide')&&meta.includes('trak')&&meta.includes('avc1')
  }
  i+=size
 }
 return video&&media
}
function parse(obj){
 const {info}=obj.customMetadata
 return JSON.parse(decodeURIComponent(info))
}
async function upload(req,bucket,origin,check){
 if(!await authorized(req))return fail('unauthorized',401)
 if(!req.headers.get('Content-Type')?.startsWith('multipart/form-data'))return fail('multipart_required',415)
 const len=Number(req.headers.get('Content-Length'))
 if(!len||len>22000000)return fail('invalid_body_size',413)
 let form
 try{form=await req.formData()}catch{return fail('invalid_form',400)}
 const id=form.get('id'),title=form.get('title'),category=form.get('category')
 if(typeof id!=='string'||! /^(K|EW)\d{3}$/.test(id))return fail('invalid_id')
 const ew=id.startsWith('EW')
 if(+id.slice(-3)<=(ew?58:54))return fail('reserved_id',409)
 if(typeof title!=='string'||!title.trim()||title.length>60||/[<>&"'\\\u0000-\u001f\u007f]/.test(title))return fail('invalid_title')
 if(ew?category!=='電磁與科技':!categories.includes(category))return fail('invalid_category')
 const video=form.get('video'),html=form.get('html'),poster=form.get('poster')
 if(!video?.size||!html?.size||form.getAll('video').length!==1||form.getAll('html').length!==1)return fail('one_video_and_one_html_required')
 if(video.size>18000000||html.size>2000000||poster?.size>750000)return fail('file_too_large',413)
 if(!/\.mp4$/i.test(video.name)||!/\.html$/i.test(html.name))return fail('invalid_extension')
 const bytes=await video.arrayBuffer()
 if(!mp4(bytes))return fail('invalid_h264_mp4')
 const page=await html.text()
 if(![/<html\b/i,/<\/html>/i,/<script\b/i,/<\/script>/i,/<(input|button|canvas|select|details)\b/i].every(r=>r.test(page))||/<(?:base|iframe|object|embed|form)\b|<script\b[^>]*\bsrc\s*=|<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i.test(page))return fail('self_contained_interactive_html_required')
 const cover=poster?.size?new Uint8Array(await poster.arrayBuffer()):null
 if(cover&&(cover[0]!==255||cover[1]!==216||cover[2]!==255))return fail('invalid_jpeg')
 const digest=await hash(JSON.stringify([id,title,category,await hash(bytes),await hash(page),cover?await hash(cover):'']))
 const record='episodes/'+id,url=origin+'/#'+id
 const conflict=obj=>parse(obj).digest===digest?reply({id,url,status:'unchanged'}):fail('id_conflict',409)
 const existing=await bucket.head(record)
 if(existing)return conflict(existing)
 if(check){
  const key='checks/'+crypto.randomUUID()
  await bucket.put(key,digest)
  try{if(await (await bucket.get(key)).text()!==digest)return fail('storage_check_failed',503)}
  finally{await bucket.delete(key)}
  return reply({id,status:'validated',storage:'ok',published:false})
 }
 if(form.get('approved')!=='public')return fail('publication_approval_required',403)
 const prefix='files/'+digest+'/'
 const data={id,title,category,poster:!!cover,digest,stamp:new Date(Date.now()+28800000).toISOString().slice(0,13).replace('T','--')}
 const info=encodeURIComponent(JSON.stringify(data))
 if(info.length>980)return fail('metadata_too_long')
 await bucket.put(prefix+'video',bytes)
 await bucket.put(prefix+'html',page)
 if(cover)await bucket.put(prefix+'poster',cover)
 const created=await bucket.put(record,'1',{customMetadata:{info},onlyIf:{etagDoesNotMatch:'*'}})
 if(!created)return conflict(await bucket.head(record))
 return reply({id,url,status:'published'},201)
}
async function catalog(bucket){
 const list=[]
 let cursor
 do{
  const batch=await bucket.list({prefix:'episodes/',include:['customMetadata'],cursor})
  for(const obj of batch.objects){
   const {id,title,category,stamp,poster}=parse(obj)
   list.push([id,title,category,'',stamp,null,{poster}])
  }
  cursor=batch.truncated?batch.cursor:undefined
 }while(cursor)
 return reply(list.sort((a,b)=>b[0].localeCompare(a[0])))
}
async function media(req,bucket,id,part){
 const row=await bucket.head('episodes/'+id)
 if(!row)return fail('not_found',404)
 const key='files/'+parse(row).digest+'/'+part
 const headers=new Headers({'Content-Type':{html:'text/plain; charset=utf-8',video:'video/mp4',poster:'image/jpeg'}[part],'X-Content-Type-Options':'nosniff','Cache-Control':'public, max-age=86400','Content-Security-Policy':"default-src 'none'; sandbox"})
 let range
 if(part==='video'){
  headers.set('Accept-Ranges','bytes')
  const raw=req.headers.get('Range')
  if(raw){
   const m=/^bytes=(\d+)-(\d*)$/.exec(raw),{size}=await bucket.head(key)
   if(!m||+m[1]>=size||(m[2]&&+m[2]<+m[1]))return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
   range={offset:+m[1],length:(m[2]?Math.min(+m[2],size-1):size-1)-Number(m[1])+1}
   headers.set('Content-Range','bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+size)
  }
 }
 const file=await bucket.get(key,range?{range}:{})
 if(!file)return fail('not_found',404)
 headers.set('Content-Length',String(range?.length??file.size))
 return new Response(req.method==='HEAD'?null:file.body,{status:range?206:200,headers})
}
export default {async fetch(req,env){
 const {pathname:p,origin}=new URL(req.url)
 if(!p.startsWith('/api/'))return env.ASSETS?env.ASSETS.fetch(req):new Response('Not found',{status:404})
 try{
  if(p==='/api/v1/health')return reply({version:1,storage:!!env.BUCKET})
  if(req.method==='POST'&&(p===root||p===root+'/validate'))return await upload(req,env.BUCKET,origin,p.endsWith('/validate'))
  if(req.method==='GET'&&p===root)return await catalog(env.BUCKET)
  const m=/^\/api\/v1\/episodes\/((?:EW|K)\d{3})\/(video|html|poster)$/.exec(p)
  if(m&&['GET','HEAD'].includes(req.method))return await media(req,env.BUCKET,m[1],m[2])
  return fail('not_found',404)
 }catch{return fail('service_unavailable',503)}
}}


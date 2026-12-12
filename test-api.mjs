import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const token='A'.repeat(64)
const src=readFileSync('dist/server/index.js','utf8').replace(/const fingerprint='[0-9A-F]+'/,"const fingerprint='"+createHash('sha256').update(token).digest('hex').toUpperCase()+"'")
const worker=(await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))).default
const files=new Map()
const BUCKET={
 async put(key,value,opts={}){
  if(opts.onlyIf&&files.has(key))return null
  const body=typeof value==='string'?Buffer.from(value):new Uint8Array(value)
  const record={key,body,size:body.length,customMetadata:opts.customMetadata,text:async()=>String(value)}
  files.set(key,record);return record
 },
 head:k=>files.get(k),
 delete:k=>files.delete(k),
 get(k,{range}={}){let f=files.get(k);return range?{...f,body:f.body.slice(range.offset,range.offset+range.length)}:f},
 list:({prefix})=>({objects:[...files.values()].filter(o=>o.key.startsWith(prefix))})
}
const url='https://test.invalid/api/v1/episodes'
const video=readFileSync('dist/client/K023.mp4')
async function post({id='K055',title='測試',videoOK=true,pageOK=true,auth=true,approve=true,check=false}={}){
 const data=new FormData()
 data.set('id',id);data.set('title',title);data.set('category',id.startsWith('EW')?'電磁與科技':'自然科學')
 if(approve)data.set('approved','public')
 if(videoOK)data.set('video',new Blob([video]),'demo.mp4')
 if(pageOK)data.set('html',new Blob(['<html><button>ok</button><script>void 0</script></html>']),'demo.html')
 const req=new Request(url+(check?'/validate':''),{method:'POST',body:data})
 req.headers.set('Content-Length',String((await req.clone().arrayBuffer()).byteLength))
 if(auth)req.headers.set('X-Reel-Key',token)
 return worker.fetch(req,{BUCKET})
}
for(const [opts,status] of [[{auth:false},401],[{videoOK:false},422],[{pageOK:false},422],[{id:'K023'},409],[{approve:false},403],[{title:'<script>'},422],[{check:true},200]]){
 const r=await post(opts);assert.equal(r.status,status,await r.text());assert.equal(files.size,0)
}
assert.equal((await post()).status,201)
assert.equal((await post()).status,200)
assert.equal((await post({title:'changed'})).status,409)
assert.equal((await post({id:'EW059'})).status,201)
const get=(path,headers={})=>worker.fetch(new Request(url+path,{headers}),{BUCKET})
assert.equal((await (await get('')).json()).length,2)
assert.match(await (await get('/K055/html')).text(),/button/)
const r=await get('/K055/video',{Range:'bytes=0-127'})
assert.equal(r.status,206);assert.deepEqual(Buffer.from(await r.arrayBuffer()),video.subarray(0,128))
console.log('API validation, auth, both series, retry, conflict, retrieval and range tests passed')

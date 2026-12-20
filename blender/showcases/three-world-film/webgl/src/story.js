const shots=[
 [0,0,[5.75,1.77,-6.14],[2.25,1.86,-2.14],[6,1.8,-7.97],[6,1.9,-7.97],46,56],
 [0,80,[9.1,1.62,-3.96],[13.2,1.71,-3.78],[18,1.8,-4.15],[17,1.86,-6.3],53,53],
 [0,146,[14.1,1.76,-4.65],[16.75,1.76,-6.5],[16.8,1.81,-7.97],[17,1.81,-7.97],50,48],
 [1,210,[-6.3,1.6,-2.2],[-3.8,1.92,-3.35],[1,1.98,0],[1,1.9,0],59,56],
 [1,277,[13.75,1.71,2.85],[15.7,1.94,3.8],[17,2.84,0],[17,2.88,0],54,55],
 [1,334,[2.8,1.86,-11.52],[4.05,1.58,-10.65],[8,1.53,-15],[8,1.52,-15],50,54],
 [2,390,[1.9,1.42,6.1],[.19,1.8,4.35],[.5,2.85,-.7],[.5,3.1,-.7],64,68],
 [2,461,[-2.45,5.08,-.7],[.86,5.08,-.7],[5.3,4.85,-.7],[5.3,4.85,-.7],60,60],
 [2,516,[.45,3.1,8.5],[-2.4,5.64,14.9],[0,3,-.5],[0,3.1,-.2],61,57]
]
const $=s=>document.querySelector(s), status=m=>$('#msg').innerText=m
const nativeFetch=window.fetch, packed=new Map()
function pack(k,b) { packed.set(k,Uint8Array.fromBase64?Uint8Array.fromBase64(b):Uint8Array.from(atob(b),c=>c.charCodeAt(0))) }
window.fetch=async (req,init)=>{
 const path=new URL(req.url||req,document.baseURI)
 if(path.protocol==='blob:'||path.protocol==='data:')return nativeFetch(req,init)
 const b=packed.get(path.pathname)
 if(!b)throw Error('Missing local asset '+path.pathname)
 return new Response(b,{headers:{'Content-Length':String(b.length),'Content-Type':path.pathname.endsWith('.webp')?'image/webp':'application/octet-stream'}})
}
async function load(id) {
 const label=['Obsidian','Sculpture Pavilion','Forest Fold House'][id]
 window.progress=n=>n<=93&&status(label+' · Preparing '+n+'%')
 progress(0);packed.clear()
 for(const f of files.filter(x=>x.id===id))await new Promise((ok,fail)=>{let script=document.createElement('script');script.onload=()=>{script.remove();ok()};script.onerror=()=>fail(Error(f.name));script.src=f.name;document.body.appendChild(script)})
 const controller=await window.loadScene(id);packed.clear()
 return controller
}
function draw(k,t,w,h,c) {
 const [id,start,a,b,g,h2,f1,f2]=shots[k]
 const q=t*.67+.33*t*t*(3-2*t)
 const mix=(l,r)=>l.map((n,i)=>n+(r[i]-n)*q)
 return c.draw(w,h,mix(a,b),mix(g,h2),f1+(f2-f1)*q,start/30+t*((shots[k+1]?.[1]??600)-start)/30)
}
function busy(v){$('#inspect').disabled=$('#render').disabled=v}
function fail(e){busy(false);status(String(e)+' '+(e.stack||''))}
window.addEventListener('error',e=>fail(e.error||e.message))
window.addEventListener('unhandledrejection',e=>fail(e.reason))
$('#inspect').onclick=async()=>{
 busy(true);$('#frames').replaceChildren();$('#preview').style.display='none'
 let c
 for(let k=0;k<shots.length;k++) {
  if(!k||shots[k][0]!==shots[k-1][0]) c=await load(shots[k][0])
  for(const t of [0,.5,1]){
   const canvas=document.createElement('canvas');canvas.width=448;canvas.height=252
   canvas.getContext('2d').drawImage(draw(k,t,896,504,c),0,0,448,252)
   $('#frames').append(canvas)
  }
 }
 status('9 shots · Start, middle, end · '+window.support);busy(false)
}
;(async()=>{
 const config={codec:'avc1.640028',width:1920,height:1080,bitrate:3400000,framerate:30,latencyMode:'realtime',avc:{format:'avc'}}
 const avc=window.VideoEncoder&&(await VideoEncoder.isConfigSupported(config)).supported
 window.config=config
 window.support=avc?'H.264 available':'H.264 unavailable'
 status(window.support+' · Standalone · Uses the three local 3D models')
})()
function makeVideo(w,h,rate){
 const canvas=document.createElement('canvas')
 canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d',{alpha:false})
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
 const samples=[]
 let config,error
 const encoder=new VideoEncoder({output:(chunk,meta)=>{
    if(meta.decoderConfig?.description) config=meta.decoderConfig.description
    const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data)
    samples.push({data,key:chunk.type==='key',ts:chunk.timestamp})
 },error:e=>{error=e}})
 encoder.configure({...window.config,width:w,height:h,bitrate:rate})
 return {canvas,encoder,async encode(source,frame,k,keyFrame) {
    ctx.filter=k<3?'brightness(1.055) saturate(1.06)':k<6?'contrast(1.13) saturate(1.14)':'contrast(1.055) saturate(1.08)'
    ctx.drawImage(source,0,0,w,h)
    const ts=n=>Math.round(n*1e6/30)
    const image=new VideoFrame(canvas,{timestamp:ts(frame),duration:ts(frame+1)-ts(frame)})
    encoder.encode(image,{keyFrame});image.close()
    if(error)throw error
 },async finish(){
    await encoder.flush();encoder.close()
    if(error)throw error
    if(samples.length!==600)throw Error('Only '+samples.length+' frames in '+w+'px')
    return mp4(samples,w,h,config)
 }}
}
async function verify(data,width) {
 const movie=document.createElement('video');movie.muted=true
 await new Promise((ok,fail)=>{movie.onloadeddata=ok;movie.onerror=()=>fail(Error(movie.error?.message));movie.src=URL.createObjectURL(new Blob([data],{type:'video/mp4'}))})
 if(movie.videoWidth!==width||movie.duration!==20)throw Error('Invalid MP4 dimensions or timing')
 for(const t of [1.32,3.6,6,8.25,10,12,14,16,19]){
   await new Promise((ok,fail)=>{movie.onseeked=ok;movie.onerror=()=>fail(Error(movie.error?.message));movie.currentTime=t})
   const c=document.createElement('canvas');c.width=384;c.height=216;c.getContext('2d').drawImage(movie,0,0,384,216)
   if(width===1920)$('#frames').append(c)
 }
 URL.revokeObjectURL(movie.src)
}
$('#render').onclick=async()=>{
 busy(true);$('#frames').replaceChildren();$('#files').replaceChildren()
 const preview=$('#preview');preview.width=672;preview.height=378;preview.style.display='block';const sample=preview.getContext('2d')
 const encoders=[makeVideo(1920,1080,3300000),makeVideo(1280,720,1590000)]
 let c,poster
 for(let k=0;k<shots.length;k++) {
  if(!k||shots[k][0]!==shots[k-1][0]) c=await load(shots[k][0])
  const start=shots[k][1],end=shots[k+1]?.[1]??600
  for(let i=start;i<end;i++) {
   const source=draw(k,(i-start)/(end-start-1),2560,1440,c)
   for(const exportSize of encoders)await exportSize.encode(source,i,k,(i-start)%45===0)
   if(i===51)poster=new Promise(resolve=>encoders[0].canvas.toBlob(async blob=>resolve(new Uint8Array(await blob.arrayBuffer())),'image/webp',.9))
   if(i%5===0){status('Shot '+(k+1)+'/9 · '+(i+1)+'/600 · Rendering 1080p and 720p');sample.drawImage(encoders[0].canvas,0,0,672,378)}
   while(encoders.some(e=>e.encoder.encodeQueueSize>3))await new Promise(ok=>setTimeout(ok,8))
   if(i%4===0)await new Promise(ok=>setTimeout(ok,0))
  }
 }
 const [hd,sd]=await Promise.all(encoders.map(e=>e.finish()))
 status('Verifying both encodes at each cut…');preview.style.display='none'
 await verify(hd,1920);await verify(sd,1280)
 let data=archive([['silent-1080.mp4',hd],['silent-720.mp4',sd],['lieuva-three-worlds-poster.webp',await poster]])
 const a=document.createElement('a');a.textContent='Save film package';a.href=URL.createObjectURL(data);a.download='lieuva-three-worlds-masters.zip'
 $('#files').append(a);$('#files').style.margin='22px 0'
 status('20.0 seconds · 600 frames verified · '+hd.length+' + '+sd.length+' bytes')
 busy(false)
}

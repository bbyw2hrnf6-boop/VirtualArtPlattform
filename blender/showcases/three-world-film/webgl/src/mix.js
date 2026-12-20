const hz=48000,frames=hz*20
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const rms=s=>Math.sqrt(s.reduce((a,b)=>a+b*b,0)/s.length)
const peak=s=>s.reduce((a,b)=>Math.max(a,Math.abs(b)),0)
const level=x=>Math.round(20*Math.log10(x)*10)/10
function voiced(samples) {
 let segments=[],last=0
 const span=480
 for(let i=0;i<samples.length;i+=span){
   let a=rms(samples.subarray(i,i+span))
   if(a<.006)continue
   if(!segments.length||i-last>span*24)segments.push([i,i+span])
   else segments.at(-1)[1]=i+span
   last=i
 }
 return segments.filter(([a,b])=>b-a>.04*hz)
}
function toPCM(s) {
 const b=new Uint8Array(44+s.length*2),view=new DataView(b.buffer)
 const text=(i,t)=>b.set(new TextEncoder().encode(t),i),short=(i,n)=>view.setUint16(i,n,true),long=(i,n)=>view.setUint32(i,n,true)
 text(0,'RIFF');long(4,b.length-8);text(8,'WAVEfmt ');long(16,16);short(20,1);short(22,2);long(24,hz);long(28,hz*4);short(32,4);short(34,16);text(36,'data');long(40,b.length-44)
 s.forEach((v,i)=>view.setInt16(44+2*i,Math.round(v*32767),true))
 return b
}
async function encode(input){
 let chunks=[],meta=null,err
 const enc=new AudioEncoder({
  output(chunk,metadata){const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);chunks.push({ts:chunk.timestamp,data});if(metadata.decoderConfig)meta=[...new Uint8Array(metadata.decoderConfig.description||0)]},
  error:e=>{err=e;show(e)}
 })
 enc.configure(settings)
 for(let i=0;i<frames;i+=1024) {
   const d=new Float32Array(2048);d.set(input.subarray(2*i,2*i+2048))
   const a=new AudioData({numberOfFrames:1024,numberOfChannels:2,sampleRate:hz,format:'f32',timestamp:Math.round(i/hz*1e6),data:d})
   enc.encode(a);a.close()
   while(enc.encodeQueueSize>50)await new Promise(ok=>setTimeout(ok,1))
   if(err)throw err
 }
 await enc.flush(); enc.close()
 const packetSizes=chunks.map(c=>c.data.length)
 const raw=new Uint8Array(packetSizes.reduce((a,b)=>a+b,0))
 let off=0
 for(const c of chunks){raw.set(c.data,off);off+=c.data.length}
 return {raw,meta,packets:packetSizes.length,packetSizes,firstTS:chunks[0]?.ts,lastTS:chunks.at(-1)?.ts}
}
$('#mix').onclick=async()=>{
 if(!window.voice){show('No narration has been packed.');return}
 $('#mix').disabled=true;$('#save').replaceChildren()
 const v=await decode(window.voice)
 const source=v.getChannelData(0).slice()
 if(v.numberOfChannels===2){const r=v.getChannelData(1);for(let i=0;i<source.length;i++)source[i]=(source[i]+r[i])*.5}
 const sourceRegions=voiced(source)
 const starts=sourceRegions.map(([a,b])=>[a/hz,b/hz])
 const body=new Float32Array(frames)
 const cues=window.cues||[[sourceRegions[0][0]/hz-.05,Math.min(source.length/hz,sourceRegions.at(-1)[1]/hz+.12),.35]]
 for(const [a,b,t] of cues) {
  const block=source.slice(Math.max(0,Math.round(a*hz)),Math.round(b*hz))
  for(let i=0;i<block.length;i++)block[i]*=Math.min(1,i/360,(block.length-i)/360)
  body.set(block,Math.round(t*hz))
 }
 const finalRegions=voiced(body).map(([a,b])=>[a/hz,b/hz])
 const speechGain=clamp(.142/rms(body),.5,2.4)
 const soft=x=>Math.abs(x)<.68?x:Math.sign(x)*(.68+.19*Math.tanh((Math.abs(x)-.68)/.19))
 const mixed=new Float32Array(frames*2)
 let active=0,bedPower=0,speechPower=0
 const l=music.getChannelData(0),r=music.getChannelData(1)
 for(let i=0;i<frames;i++) {
   const time=i/hz
   const gap=finalRegions.reduce((min,[s,t])=>Math.min(min,Math.max(0,s-time,time-t)),20)
   const musicGain=.2+.2*clamp((gap-.12)/.65,0,1)
   const speech=body[i]*speechGain
   mixed[2*i]=soft(l[i]*musicGain+speech)
   mixed[2*i+1]=soft(r[i]*musicGain+speech)
   if(!gap){speechPower+=speech**2;bedPower+=((l[i]*musicGain)**2+(r[i]*musicGain)**2)/2;active++}
 }
 const stats={sourceSeconds:v.duration,sourceRegions:starts,cues,finalRegions,speechGain,speechDBFS:level(Math.sqrt(speechPower/active)),bedDBFS:level(Math.sqrt(bedPower/active)),peakDBFS:level(peak(mixed)),rmsDBFS:level(rms(mixed))}
 const wav=toPCM(mixed),{raw,...aac}=await encode(mixed)
 const json=new TextEncoder().encode(JSON.stringify({stats,aac},null,2))
 const zip=archive([['master.wav',wav],['narration.raw',raw],['mix.json',json]])
 const save=document.createElement('a');save.download='lieuva-score-and-voice.zip';save.href=URL.createObjectURL(zip);save.textContent='Save audio mix'
 $('#save').append(save);$('#mix').disabled=false
 show('AAC '+aac.meta+' · '+aac.packets+' packets · '+JSON.stringify(stats))
}

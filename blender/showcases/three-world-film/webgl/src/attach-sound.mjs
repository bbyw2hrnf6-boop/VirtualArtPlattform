import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const here=fileURLToPath(new URL('.',import.meta.url))
const audioFile=here+'score.m4a'
const hash=data=>createHash('sha256').update(data).digest('hex')
const zero=n=>Buffer.alloc(n)
function num(...arr){const b=zero(arr.length*4);arr.forEach((v,i)=>b.writeUInt32BE(v,i*4));return b}
function atom(type,...parts){const n=parts.reduce((s,p)=>s+p.length,0);return Buffer.concat([num(8+n),Buffer.from(type,'latin1'),...parts])}
function get(data,name,ordinal=0){
  for(let i=0;i+8<=data.length;){
    const type=data.toString('latin1',i+4,i+8),n=data.readUInt32BE(i)
    const size=n===1?Number(data.readBigUInt64BE(i+8)):n
    assert(size>=8 && i+size<=data.length)
    if(type===name&&ordinal--===0)return data.subarray(i,i+size)
    i+=size
  }
  throw Error('Missing '+name)
}
const part=(box,name,n)=>get(box.subarray(8),name,n)
const read=(box,at)=>box.readUInt32BE(at)
function packets(file,track) {
 const table=part(part(part(track,'mdia'),'minf'),'stbl')
 const stsc=part(table,'stsc'),stsz=part(table,'stsz'),stco=part(table,'stco')
 const out=[]
 let k=0
 for(let j=0;j<read(stco,12);j++) {
  if(k+1<read(stsc,12)&&read(stsc,16+(k+1)*12)===j+1)k++
  let off=read(stco,16+4*j)
  for(let n=0;n<read(stsc,20+12*k);n++){
   const size=read(stsz,12)||read(stsz,20+out.length*4)
   assert(off+size<=file.length)
   out.push(file.subarray(off,off+size));off+=size
  }
 }
 assert.equal(out.length,read(stsz,16));return out
}
function interleave(file,track,scale,chunkSizes){
 const samples=track===atrack&&recorded?recorded:packets(file,track),mdia=part(track,'mdia'),minf=part(mdia,'minf'),table=part(minf,'stbl')
 const isAudio=part(mdia,'hdlr').toString('ascii',16,20)==='soun'
 const tkhd=Buffer.from(part(track,'tkhd')); tkhd.writeUInt32BE(12000,28)
 assert.equal(read(part(mdia,'mdhd'),20),scale)
 const offsets=[],chunks=[],map=[]
 let i=0
 for(const n of chunkSizes) {
  offsets.push(0)
  chunks.push(Buffer.concat(samples.slice(i,i+n)))
  if(map.at(-2)!==n)map.push(chunks.length,n,1)
  i+=n
 }
 assert.equal(i,samples.length)
 const assemble=()=>{
   const stsd=Buffer.from(part(table,'stsd')),mdhd=Buffer.from(part(mdia,'mdhd'))
   let stsz=part(table,'stsz'),stts=part(table,'stts')
   if(isAudio&&recorded){mdhd.writeUInt32BE(samples.length*1024,24);stts=atom('stts',num(0,1,samples.length,1024));stsz=atom('stsz',num(0,0,samples.length,...samples.map(s=>s.length)));const esds=stsd.indexOf('esds');stsd.writeUInt32BE(256000,esds+26);stsd.writeUInt32BE(160000,esds+30)}
   const stbl=atom('stbl',stsd,stts,...isAudio?[]:[part(table,'stss')],atom('stsc',num(0,map.length/3,...map)),stsz,atom('stco',num(0,offsets.length,...offsets)))
   const nested=atom('minf',part(minf,isAudio?'smhd':'vmhd'),part(minf,'dinf'),stbl)
   const edits=isAudio?Buffer.from(part(track,'edts')):null
   // The Core Audio AAC encoder adds 2112 priming samples.
   if(edits&&recorded&&samples.length>=940)edits.writeUInt32BE(2112,28)
   return atom('trak',tkhd,...edits?[edits]:[],atom('mdia',mdhd,part(mdia,'hdlr'),nested))
 }
 return {assemble,offsets,chunks,samples}
}
const music=fs.readFileSync(audioFile)
const atrack=part(get(music,'moov'),'trak',0)
const oldSound=packets(music,atrack)
assert.equal(hash(Buffer.concat(oldSound)),'0bf69564027cd10f4ad95730a870b6597a4144c4001d9b6912d59cf0d4a7383c')

let recorded
if(process.argv.includes('--voice')){
 const payload=fs.readFileSync(here+'narration.raw'),mix=JSON.parse(fs.readFileSync(here+'mix.json'))
 let pos=0
 recorded=mix.aac.packetSizes.map(n=>{const b=payload.subarray(pos,pos+n);pos+=n;return b})
 assert.equal(pos,payload.length)
 assert(recorded.length>=938)
 assert.equal(mix.aac.meta[0],17);assert.equal(mix.aac.meta[1],144)
}
const report=[]
for(const resolution of [1080,720]){
 const film=fs.readFileSync(here+'silent-'+resolution+'.mp4')
 const vmoov=get(film,'moov'),vtrack=part(vmoov,'trak')
 const ftyp=get(film,'ftyp'),header=Buffer.from(part(get(music,'moov'),'mvhd'))
 assert.equal(read(header,20),600);assert.equal(read(header,24),12000)
 const video=interleave(film,vtrack,30000,Array(40).fill(15))
 const audio=interleave(music,atrack,48000,Array.from({length:40},(_,i)=> (i===39?(recorded??oldSound).length:Math.round((i+1)*24000/1024))-Math.round(i*24000/1024)))
 const moov=()=>atom('moov',header,video.assemble(),audio.assemble())
 const data=[]
 let off=ftyp.length+moov().length+8
 for(let i=0;i<40;i++)for(const p of [audio,video]){
  const block=p.chunks[i];p.offsets[i]=off;data.push(block);off+=block.length
 }
 const result=Buffer.concat([ftyp,moov(),atom('mdat',...data)])
 const finalAudio=packets(result,part(get(result,'moov'),'trak',1))
 const finalVideo=packets(result,part(get(result,'moov'),'trak',0))
 assert.equal(finalVideo.length,600)
 assert.equal(hash(Buffer.concat(finalAudio)),hash(Buffer.concat(recorded??oldSound)))
 assert.equal(hash(Buffer.concat(finalVideo)),hash(Buffer.concat(video.samples)))
 const name='lieuva-three-worlds-20s'+(resolution===720?'-720':'')+'.mp4'
 fs.writeFileSync(here+name,result)
 report.push({name,bytes:result.length,sha256:hash(result),height:resolution,width:resolution*16/9,fps:30,durationSeconds:20,frames:600,videoCodec:'H.264',audioCodec:'AAC',audioPacketSha256:hash(Buffer.concat(finalAudio)),audioPackets:finalAudio.length})
}
fs.writeFileSync(here+'report.json',JSON.stringify(report,null,2))
console.log(report)

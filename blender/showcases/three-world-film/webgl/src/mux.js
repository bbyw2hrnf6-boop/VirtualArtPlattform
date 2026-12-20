// Fixed 30 fps ISO BMFF writer for the local Studio capture.
// WebCodecs AVC packets use length-prefixed NAL units. No transcoding here.
function mp4(samples,width,height,description) {
 const z=n=>new Uint8Array(n),txt=s=>new TextEncoder().encode(s)
 const u16=n=>Uint8Array.of(n>>8,n),u=n=>Uint8Array.of(n>>>24,n>>>16,n>>>8,n),row=(...n)=>join(...n.map(u))
 function join(...list){const result=z(list.reduce((a,b)=>a+b.length,0));let i=0;for(const b of list){result.set(b,i);i+=b.length}return result}
 function box(name,...data){const body=join(...data);return join(u(8+body.length),txt(name),body)}
 const full=(name,flags,...data)=>box(name,u(flags),...data)
 const time=30000,duration=samples.length*1000
 const ftyp=box('ftyp',txt('isom'),u(512),txt('isomiso2avc1mp41'))
 const unity=row(65536,0,0,0,65536,0,0,0,1<<30)
 const mvhd=full('mvhd',0,row(0,0,time,duration,65536),u16(256),z(10),unity,z(24),u(2))
 const tkhd=full('tkhd',7,row(0,0,1,0,duration),z(16),unity,row(width*65536,height*65536))
 const mdhd=full('mdhd',0,row(0,0,time,duration),u16(21956),z(2))
 const handler=full('hdlr',0,u(0),txt('vide'),z(12),txt('LIEUVA video\0'))
 const vmhd=full('vmhd',1,z(8)),dinf=box('dinf',full('dref',0,u(1),full('url ',1)))
 const avc=box('avc1',z(6),u16(1),z(16),u16(width),u16(height),row(72<<16,72<<16,0),u16(1),z(32),u16(24),u16(-1),box('avcC',new Uint8Array(description)))
 const stsd=full('stsd',0,u(1),avc)
 const stts=full('stts',0,row(1,samples.length,1000))
 const stsc=full('stsc',0,row(1,1,samples.length,1))
 const sizes=full('stsz',0,row(0,samples.length,...samples.map(s=>s.data.length)))
 const keys=samples.flatMap((s,i)=>s.key?[i+1]:[])
 const sync=full('stss',0,row(keys.length,...keys))
 const offsets=samples.map((s,i)=>Math.round(s.ts*30/1e6)-i)
 if(offsets.some(x=>x!==0))throw Error('Nonlinear sample timestamps: '+offsets.slice(0,30))
 const movie=offset=>box('moov',mvhd,box('trak',tkhd,box('mdia',mdhd,handler,box('minf',vmhd,dinf,box('stbl',stsd,stts,sync,stsc,sizes,full('stco',0,row(1,offset)))))))
 return join(ftyp,movie(ftyp.length+movie(0).length+8),box('mdat',...samples.map(s=>s.data)))
}
// Uncompressed local ZIP so both breakpoints and the poster arrive together.
function archive(entries){
 const word=n=>Uint8Array.of(n,n>>>8),long=n=>Uint8Array.of(n,n>>>8,n>>>16,n>>>24)
 const array=(...values)=>new Uint8Array(values.flatMap(x=>[...x]))
 const body=[],index=[]
 let offset=0
 const table=new Uint32Array(256)
 for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[i]=c}
 for(const [name,data] of entries){
   let crc=-1
   for(const b of data)crc=table[(crc^b)&255]^(crc>>>8)
   const text=new TextEncoder().encode(name)
   const header=array(word(20),word(0),word(0),word(0),word(((2026-1980)<<9)|(12<<5)|20),long(~crc),long(data.length),long(data.length),word(text.length),word(0))
   const file=array(long(0x04034b50),header,text)
   body.push(file,data);index.push(array(long(0x02014b50),word(20),header,word(0),word(0),word(0),long(0),long(offset),text))
   offset+=file.length+data.length
 }
 const end=array(long(0x06054b50),word(0),word(0),word(entries.length),word(entries.length),long(index.reduce((n,x)=>n+x.length,0)),long(offset),word(0))
 return new Blob([...body,...index,end],{type:'application/zip'})
}

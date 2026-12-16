// Run from the repository root with sharp 0.34.5. Reuse exactly the v6 meshopt stream.
const fs=require('node:fs'),sharp=require('sharp'),assert=require('node:assert/strict');
const root='public/assets/showcases/forest-fold-house/',dir=root+'desktop-v6/',stage='artifacts/forest-v7/';
const source=JSON.parse(fs.readFileSync(dir+'forest-fold-house-desktop.gltf'));
const glb=fs.readFileSync(root+'forest-fold-house-mobile.glb'),length=glb.readUInt32LE(12);
const mobile=JSON.parse(glb.subarray(20,20+length)),raw=glb.subarray(28+length);
assert(raw.subarray(-source.buffers[0].byteLength).equals(fs.readFileSync(dir+source.buffers[0].uri)));
const groups=JSON.parse(fs.readFileSync(stage+'groups.json'));
const pixels=fs.readFileSync(stage+'contact.pgm').subarray(-3840*3072);
const night=JSON.parse(fs.readFileSync(root+'night-v1/manifest.json'));
const pack=async tier=>{
 const small=tier==='mobile',doc=structuredClone(source);
 let offset=0,parts=[],bytes=0,area=0,packs=0;
 function flush(){
   const uri=tier+'-v7-'+(packs++)+'.bin';
   fs.writeFileSync(dir+uri,Buffer.concat(parts));
   doc.buffers.push({uri,byteLength:offset});
   bytes+=offset;offset=0;parts=[];
 }
 function add(image,data){
   if(offset+data.length>12582912&&offset)flush();
   delete image.uri;
   image.bufferView=doc.bufferViews.push({buffer:doc.buffers.length,byteOffset:offset,byteLength:data.length})-1;
   const pad=(4-data.length%4)%4;
   parts.push(data,Buffer.alloc(pad));offset+=data.length+pad;
 }
 for(const [i,image] of doc.images.entries()){
   const name=image.name,other=mobile.images[i],view=mobile.bufferViews[other.bufferView];
   assert.equal(other.name,name);
   let data=small?raw.subarray(view.byteOffset||0,(view.byteOffset||0)+view.byteLength):fs.readFileSync(dir+image.uri);
   const meta=await sharp(data).metadata();
   if(groups.includes(name)){
     // Preserve the original RGBM values byte-for-byte, including the multiplier.
     assert.equal(meta.width,night.groups[name][tier].width);
   }else if(image.mimeType==='image/jpeg'){
     const normal=image.uri.startsWith('normal'),rough=image.uri.startsWith('metallic');
     const tiled=/^(surface-|oak_veneer|rock_08_nor|rock_08_rough)/.test(name);
     const chart=/^(W[01]|E[01]|exterior)(_|-)/.test(name);
     // Keep the near-field stone and wood at full resolution. Rebuild the
     // procedural charts from Blender's PNGs instead of recompressing JPEGs.
     const png=__dirname+'/lightmaps/'+name+'.png';
     if((chart||tiled)&&!rough&&fs.existsSync(png))data=fs.readFileSync(png);
     const limit=small?1024:tiled?4096:chart&&!rough?2048:1024;
     if(!data.subarray(0,2).equals(Buffer.from([255,216]))||meta.width>limit){
       const img=sharp(data).resize({width:limit,withoutEnlargement:true,kernel:'lanczos3'});
       if((normal&&chart)||tiled)img.sharpen({sigma:.65,m1:.3,m2:.55});
       data=await img.removeAlpha().jpeg({quality:normal?88:tiled?88:89,chromaSubsampling:normal?'4:4:4':'4:2:0'}).toBuffer();
     }
   }
   const final=await sharp(data).metadata();
   assert.equal('image/'+final.format,image.mimeType);
   area+=final.width*final.height;
   add(image,data);
 }
 const w=small?1920:3840,h=small?1536:3072;
 const ao=await sharp(pixels,{raw:{width:3840,height:3072,channels:1}}).resize(w,h).blur(.65).webp({quality:94,effort:5}).toBuffer();
 fs.writeFileSync(stage+tier+'-contacts.webp',ao);
 const image={name:'Forest contact visibility',mimeType:'image/webp'};
 add(image,ao);flush();
 const index=doc.textures.push({extensions:{EXT_texture_webp:{source:doc.images.push(image)-1}},sampler:doc.samplers.push({wrapS:33071,wrapT:33071,magFilter:9729,minFilter:9987})-1})-1;
 doc.extensionsUsed.push('KHR_texture_transform');doc.extensionsRequired.push('KHR_texture_transform');
 for(const m of doc.materials)if(m.extras?.forest_irradiance){
   const slot=groups.indexOf(m.extras.forest_atlas_group);
   assert(slot>=0&&!m.occlusionTexture);
   m.occlusionTexture={index,texCoord:1,strength:.68,extensions:{KHR_texture_transform:{offset:[slot%5/5,Math.floor(slot/5)/4],scale:[.2,.25]}}};
   // Reinstate surface relief at grazing angles on the two metre-scaled scans.
   if(m.extras.forest_surface_tile_m)m.normalTexture.scale=m.normalTexture.scale>.4?.58:.29;
 }
 const json=JSON.stringify(doc);
 fs.writeFileSync(dir+'forest-'+tier+'-v7.gltf',json);
 console.log({tier,packs,bytes,contact:ao.length,textureMiB:Math.round((area+w*h)*16/3/1048576),total:bytes+Buffer.byteLength(json)+source.buffers[0].byteLength});
};
pack('mobile').then(()=>pack('desktop')).catch(e=>{console.error(e);process.exitCode=1});

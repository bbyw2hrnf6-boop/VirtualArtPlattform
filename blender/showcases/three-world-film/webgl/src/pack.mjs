import fs from 'node:fs';
import {createHash} from 'node:crypto';
const dir='artifacts/film-dec20/'
const roots=['obsidian','sculpture-pavilion','forest-fold-house']
const files=['obsidian/obsidian-desktop.glb','sculpture-pavilion/sculpture-pavilion-desktop-v3.glb','sculpture-pavilion/probes-v1.webp','forest-fold-house/probes-v1.webp']
const forest='forest-fold-house/desktop-v6/'
const manifest=forest+'forest-desktop-v9.gltf'
files.push(manifest,...JSON.parse(fs.readFileSync('public/assets/showcases/'+manifest,'utf8')).buffers.map(b=>b.uri).filter(x=>x).map(u=>forest+u))
const entries=[]
for(const path of files) {
const url='/assets/showcases/'+path
const src='public'+url
const data=fs.readFileSync(src),id=roots.indexOf(path.split('/')[0]),name='media-'+entries.length+'.js'
entries.push({name,id,url,sha256:createHash('sha256').update(data).digest('hex')})
console.log(src,data.length)
fs.writeFileSync(dir+name,'pack('+JSON.stringify(url)+',"'+data.toString('base64')+'");')
}
fs.writeFileSync(dir+'media.js','const files='+JSON.stringify(entries,null,2))

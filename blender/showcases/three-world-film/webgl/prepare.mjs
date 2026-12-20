// Call from the LIEUVA checkout. All generated files stay in ignored artifacts/.
import fs from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const source=fileURLToPath(new URL('.',import.meta.url))
const output=resolve('artifacts/film-dec20')+'/'
fs.mkdirSync(output,{recursive:true})
for (const name of fs.readdirSync(source+'src')) fs.copyFileSync(source+'src/'+name,output+name)
const bytes=file=>JSON.stringify(fs.readFileSync(file).toString('base64'))
fs.copyFileSync(source+'score.m4a',output+'score.m4a')
fs.writeFileSync(output+'score.js','window.score='+bytes(source+'score.m4a'))
const cues=JSON.parse(fs.readFileSync(source+'cues.json','utf8'))
fs.writeFileSync(output+'voice.js','window.voice='+bytes(process.argv[2]||source+'voice.wav')+';window.cues='+JSON.stringify(cues)+';')
await import(pathToFileURL(output+'pack.mjs').href)
await import(pathToFileURL(output+'build.mjs').href)
console.log('Open '+output+'Film.html')

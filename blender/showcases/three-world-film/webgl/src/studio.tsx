import {createRoot} from 'react-dom/client'
import Obsidian from '../../src/features/showcase/ObsidianScene'
import Forest from '../../src/features/showcase/ForestScene'
import Sculpture from '../../src/features/showcase/SculptureScene'
const root=createRoot(document.querySelector('#app'))
window.loadScene=(kind)=>new Promise((resolve,reject)=>{
  const View=[Obsidian,Sculpture,Forest][kind]
  const noop=()=>undefined
  const controlsRef={current:null}
  const attrs={controlsRef,onProgress:value=>window.progress(value),onError:()=>reject(new Error('Could not open scene '+kind)),onReady:()=>resolve(window.controller),onRoom:noop,onMode:noop,onArtwork:noop}
  root.render(<View key={kind} {...attrs}/>)
})

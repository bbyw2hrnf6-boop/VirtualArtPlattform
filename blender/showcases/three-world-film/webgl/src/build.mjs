import {rolldown} from 'rolldown';
const dir='artifacts/film-dec20/';
const bundle=await rolldown({input:dir+'studio.tsx', transform:{define:{'process.env.NODE_ENV':'"production"'},jsx:{runtime:'automatic'}},plugins:[{name:'capture',transform(code,id){
if(!id.endsWith('/ObsidianScene.tsx'))return;
const source=code.replace(/const mobile = config\.sculpture [\s\S]*?\n {4}\)\);/,'const mobile = false;')
.replace('antialias: !retinaForest','antialias: true')
.replace('walk.setEnabled(true); schedule();\n      }).catch(() =>',`
        cancelAnimationFrame(raf);raf=0;paused=true;
        resize.disconnect();
        const glController={renderer,camera,scene,mixer,canvas,
          draw(width,height,from,to,fov,time){
            if(canvas.width!==width||canvas.height!==height){
              renderer.setPixelRatio(1);
              renderer.setSize(width,height);
              renderer.transmissionResolutionScale=1;
            }
            camera.aspect=width/height;
            camera.position.fromArray(from);camera.lookAt(...to);camera.fov=fov;camera.updateProjectionMatrix();camera.updateMatrixWorld();
            if(mixer)mixer.setTime(time);
            settled=true;reusePond=false;
            mirrors?.update(overview.value);
            renderer.render(scene,camera);
            return canvas;
          }
        };
        window.controller=glController;
        onReady();
      }).catch((e) => { console.error(e); throw e }).catch(() =>`)
if (!source.includes('window.controller=glController') || !source.includes('const mobile = false;')) throw Error('Review the current showcase camera hook')
return source
}}]});
await bundle.write({format:'iife',file:dir+'studio.js',minify:true});

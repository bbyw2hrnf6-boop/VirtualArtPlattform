// Camera frames are held only while the sheet is open. No audio, no recording.
const $ = id=>document.getElementById(id);
export function initCamera(count,commit,notice) {
  const dialog=$('captureDialog'), video=$('liveCamera');
  let stream=null, generation=0, frames=[];
  const busy = ()=>dialog.open;
  function refresh() {
    const total=count()+frames.length;
    $('capturedCount').textContent=total+' / 8';
    $('capture').disabled=!stream || video.readyState<2 || total>=8;
    $('retake').disabled=!frames.length;
    $('closeCamera').textContent=frames.length?'Done':'Cancel';
    $('film').replaceChildren(...frames);
  }
  function finish(reason='') {
    generation++;
    const active=stream;
    stream=null;
    active?.getTracks().forEach(t=>t.stop());
    video.pause();
    video.srcObject=null;
    if(dialog.open) dialog.close();
    const images=frames;
    frames=[];
    $('film').replaceChildren();
    if(images.length) void commit(images);
    if(reason)notice(reason);
  }
  async function start() {
    if(busy() || count()>=8)return;
    if(!navigator.mediaDevices?.getUserMedia || !dialog.showModal) {
      $('camera').click();return;
    }
    const token=++generation;
    dialog.showModal();
    $('cameraStatus').textContent='Starting camera…';
    refresh();
    try{
      const source=await navigator.mediaDevices.getUserMedia({ audio:false,video:{
        facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}
      }});
      if(generation!==token){source.getTracks().forEach(t=>t.stop());return;}
      stream=source;
      const lost=()=>{ if(generation===token)finish('Camera disconnected. You can continue with saved photos.'); };
      for(const track of source.getVideoTracks())track.addEventListener('ended',lost,{once:true});
      video.srcObject=source;
      await video.play();
      if(generation!==token)return;
      $('cameraStatus').textContent='Make a slow turn. Keep part of the last view in each photo.';
      refresh();
    }catch{
      if(generation===token)finish('Live camera unavailable. Use the phone camera or choose photos instead.');
    }
  }
  $('snap').onclick=start;
  $('native').onclick=()=>$('camera').click();
  video.onloadeddata=video.onplaying=refresh;
  $('capture').onclick=()=>{
    if(!stream || !video.videoWidth || !video.videoHeight || video.readyState<2)return;
    const frame=document.createElement('canvas'), scale=Math.min(1,1200/Math.max(video.videoWidth,video.videoHeight));
    frame.width=Math.round(video.videoWidth*scale);frame.height=Math.round(video.videoHeight*scale);
    try {
      frame.getContext('2d',{willReadFrequently:true}).drawImage(video,0,0,frame.width,frame.height);
    } catch {finish('Could not capture that frame. Try the phone camera.');return;}
    frames.push(frame);
    refresh();
    if(count()+frames.length===8)finish();
  };
  $('retake').onclick=()=>{frames.pop();refresh();};
  $('closeCamera').onclick=()=>finish();
  dialog.oncancel=e=>{e.preventDefault();finish();};
  addEventListener('pagehide',()=>{if(busy())finish();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && busy())finish();});
  return busy;
}

// Video is live only while a capture surface is open. No audio or recording.
const release = stream => stream?.getTracks().forEach(track=>track.stop());
export function cameraFeed(video, interrupted) {
  let session;
  function stop() {
    session?.abort();
    release(video.srcObject);
    video.pause();
    video.srcObject=null;
  }
  async function start(wide=false) {
    stop();
    session=new AbortController();
    const {signal}=session;
    function end(reason) {
      if(signal.aborted)return;
      stop();
      interrupted(reason);
    }
    const hide=()=>end('');
    addEventListener('pagehide',hide,{signal});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)hide();},{signal});
    if(document.hidden){hide();return false;}
    try {
      const stream=await navigator.mediaDevices.getUserMedia({ audio:false,video:{
        facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}
      }});
      // Permission may have been granted after closing, switching tabs or opening Files.
      if(signal.aborted){release(stream);return false;}
      video.srcObject=stream;
      const [track]=stream.getVideoTracks();
      track.addEventListener('ended',()=>end('Camera disconnected. You can continue with saved photos.'),{signal});
      if(wide) {
        try {
          const zoom=track.getCapabilities?.().zoom?.min;
          if(zoom>0 && zoom<1)await track.applyConstraints({advanced:[{zoom}]});
        } catch { /* Optional lens control varies by browser. Keep the default lens. */ }
      }
      if(signal.aborted)return false;
      await video.play();
      return !signal.aborted;
    } catch {
      end('Live camera unavailable. Use the phone camera or choose photos instead.');
      return false;
    }
  }
  function capture() {
    if(!video.srcObject || !video.videoWidth || !video.videoHeight || video.readyState<2)return;
    const frame=document.createElement('canvas'), scale=Math.min(1,1200/Math.max(video.videoWidth,video.videoHeight));
    frame.width=Math.round(video.videoWidth*scale);frame.height=Math.round(video.videoHeight*scale);
    try {
      frame.getContext('2d',{willReadFrequently:true}).drawImage(video,0,0,frame.width,frame.height);
      return frame;
    } catch {stop();interrupted('Could not capture that frame. Try the phone camera.');}
  }
  return {start,stop,capture};
}

const $ = id=>document.getElementById(id);
export function initCamera(count,commit,notice) {
  const dialog=$('captureDialog'), video=$('liveCamera');
  const feed=cameraFeed(video,finish), frames=[];
  const busy = ()=>dialog.open;
  function refresh() {
    const total=count()+frames.length;
    $('capturedCount').textContent=total+' / 8';
    $('capture').disabled=!video.srcObject || video.readyState<2 || total>=8;
    $('retake').disabled=!frames.length;
    $('closeCamera').textContent=frames.length?'Done':'Cancel';
    $('film').replaceChildren(...frames);
  }
  function finish(reason='') {
    feed.stop();
    if(dialog.open) dialog.close();
    $('film').replaceChildren();
    if(frames.length) void commit(frames.splice(0));
    if(reason)notice(reason);
  }
  async function start() {
    if(busy() || count()>=8)return;
    if(!navigator.mediaDevices?.getUserMedia || !dialog.showModal) {
      $('camera').click();return;
    }
    dialog.showModal();
    $('cameraStatus').textContent='Starting camera…';
    refresh();
    if(await feed.start()) {
      $('cameraStatus').textContent='Make a slow turn. Keep part of the last view in each photo.';
      refresh();
    }
  }
  $('snap').onclick=start;
  $('native').onclick=()=>$('camera').click();
  video.onloadeddata=video.onplaying=refresh;
  $('capture').onclick=()=>{
    const frame=feed.capture();
    if(!frame)return;
    frames.push(frame);
    refresh();
    if(count()+frames.length===8)finish();
  };
  $('retake').onclick=()=>{frames.pop();refresh();};
  $('closeCamera').onclick=()=>finish();
  dialog.oncancel=e=>{e.preventDefault();finish();};
  return busy;
}

"use strict";

// Sandboxed, isolated world. Only observe the site's ordinary HTML media controls.
const {ipcRenderer}=require("electron");
let media=null,last="",volume,lastInfo="";
const send=state=>ipcRenderer.send("web:state",state);

function useMedia(element) {
  if (!element || element===media) return;
  media=element;
  if (volume!==undefined) media.volume=volume;
}
function sample() {
  if (!media || !media.isConnected || media.paused || media.error) {
    const choices=Array.from(document.querySelectorAll("audio,video")).filter(m=>!m.error &&
      Number.isFinite(m.duration) && m.duration>0 && !m.muted);
    useMedia(choices.find(m=>!m.paused) || choices.find(m=>m.tagName==="AUDIO") || choices[0]);
  }
  const meta=navigator.mediaSession?.metadata;
  const tag=name=>document.querySelector('meta[property="'+name+'"]')?.content;
  let cover="";
  const artwork=meta?.artwork || [];
  for (const src of [...artwork.map(item=>item.src).reverse(),tag("og:image:secure_url"),tag("og:image"),tag("twitter:image")]) {
    if (!src || src.length>4096) continue;
    try {
      const url=new URL(src,document.baseURI);
      if (url.protocol==="https:") { cover=url.href; break; }
    } catch { /* Skip malformed metadata. */ }
  }
  const info={
    title:(meta?.title || tag("og:title") || document.title || "").slice(0,200),
    artist:(meta?.artist || tag("music:musician") || "").slice(0,150),
    cover
  };
  if (!media || !Number.isFinite(media.duration) || media.duration<=0) {
    const key=JSON.stringify(info);
    if (key!==lastInfo && (meta?.title || tag("og:title"))) {
      lastInfo=key;
      send({info});
    }
    return;
  }
  const state={...info,
    duration:media.duration,position:media.currentTime,paused:media.paused,ended:media.ended,
    waiting:!media.paused && (media.seeking || media.readyState<3)
  };
  const key=JSON.stringify(state);
  if (last!==key) { last=key; send(state); }
}
for (const name of ["play","playing","pause","waiting","seeked","ended","loadedmetadata"]) {
  document.addEventListener(name,event=>{
    if (!(event.target instanceof HTMLMediaElement)) return;
    if (name==="play" || name==="playing" || !media) useMedia(event.target);
    if (event.target===media) sample();
  },true);
}
setInterval(sample,100);
ipcRenderer.on("web:command",(_,action,value)=>{
  if (action==="volume" && Number.isFinite(value)) {
    volume=Math.min(1,Math.max(0,value));
    if (media) media.volume=volume;
    last="";
    sample();
    return;
  }
  if (!media) return;
  if (action==="play") media.play().catch(()=>send({blocked:true}));
  if (action==="pause") media.pause();
  if (action==="seek" && Number.isFinite(value)) media.currentTime=value;
  sample();
});

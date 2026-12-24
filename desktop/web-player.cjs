"use strict";

// Sandboxed, isolated world. Only observe the site's ordinary HTML media controls.
const {ipcRenderer}=require("electron");
let media=null,last="",volume;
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
  if (!media || !Number.isFinite(media.duration) || media.duration<=0) return;
  const meta=navigator.mediaSession?.metadata;
  const tag=name=>document.querySelector('meta[property="'+name+'"]')?.content;
  const state={
    title:(meta?.title || tag("og:title") || document.title || "").slice(0,200),
    artist:(meta?.artist || tag("music:musician") || "").slice(0,150),
    duration:media.duration,position:media.currentTime,paused:media.paused,ended:media.ended
  };
  const key=JSON.stringify(state);
  if (last!==key) { last=key; send(state); }
}
document.addEventListener("play",event=>{
  if (event.target instanceof HTMLMediaElement) { useMedia(event.target); sample(); }
},true);
setInterval(sample,125);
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

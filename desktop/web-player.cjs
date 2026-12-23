"use strict";

// Sandboxed, isolated world. Only observe the site's ordinary HTML media controls.
const {ipcRenderer}=require("electron");
let media=null,last="";
const send=state=>ipcRenderer.send("web:state",state);

function sample() {
  if (!media || (!media.isConnected && media.paused))
    media=Array.from(document.querySelectorAll("audio,video")).find(m=>m.duration>0 && !m.muted);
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
  if (event.target instanceof HTMLMediaElement) { media=event.target; sample(); }
},true);
setInterval(sample,125);
ipcRenderer.on("web:command",(_,action,value)=>{
  if (!media) return;
  if (action==="play") media.play().catch(()=>send({blocked:true}));
  if (action==="pause") media.pause();
  if (action==="seek" && Number.isFinite(value)) media.currentTime=value;
  sample();
});

"use strict";

const {protocol}=require("electron");

// Remote player code runs on its own origin, without the game's preload.
protocol.registerSchemesAsPrivileged([{
  scheme:"katana-player", privileges:{standard:true,secure:true}
}]);

function youtubeFrame() {
  const id=location.pathname.slice(1);
  const send=state=>parent.postMessage({player:"katana-yt",...state},"*");
  let player,ready=false,last="",failed=false,volume=70;
  function fail(code) {
    if (failed) return;
    failed=true;
    player?.pauseVideo?.();
    send({error:code || -1});
  }
  function report() {
    if (!ready || failed) return;
    const info=player.getVideoData?.() || {};
    if (info.video_id && info.video_id!==id) return fail(-2);
    const state=player.getPlayerState();
    const data={duration:player.getDuration(),position:player.getCurrentTime(),
      paused:state!==1 && state!==3,waiting:state===3,ended:state===0,
      title:info.title || "",artist:info.author || ""};
    const key=JSON.stringify(data);
    if (key!==last) { last=key; send(data); }
  }
  window.addEventListener("message",event=>{
    if (event.source!==parent || event.data?.player!=="katana-yt") return;
    const {action,value}=event.data;
    if (action==="volume" && Number.isFinite(value)) volume=Math.round(Math.max(0,Math.min(1,value))*100);
    if (!ready || failed) return;
    if (action==="volume") player.setVolume(volume);
    if (action==="play") player.playVideo();
    if (action==="pause") player.pauseVideo();
    if (action==="seek" && Number.isFinite(value)) player.seekTo(value,true);
  });
  window.onYouTubeIframeAPIReady=()=>{
    player=new YT.Player("video",{
      width:"100%",height:"100%",videoId:id,
      playerVars:{playsinline:1,controls:1,rel:0},
      events:{
        onReady:()=>{
          ready=true;
          player.setVolume(volume);
          send({ready:true});
          report();
          setInterval(report,100);
        },
        onStateChange:report,
        onError:e=>fail(e.data),
        onAutoplayBlocked:()=>send({blocked:true})
      }
    });
  };
  const script=document.createElement("script");
  script.src="https://www.youtube.com/iframe_api";
  script.onerror=()=>fail(-1);
  document.head.append(script);
}

function installYouTube(storage) {
  storage.protocol.handle("katana-player",request=>{
    if (!/^katana-player:\/\/youtube\/[\w-]{11}$/.test(request.url)) return new Response("",{status:404});
    const html='<!doctype html><meta charset="utf-8"><style>html,body,#video{margin:0;width:100%;height:100%;background:black;border:none;overflow:hidden}</style>'+
      '<div id="video"></div><script>('+youtubeFrame.toString()+')()</script>';
    return new Response(html,{headers:{
      "Content-Type":"text/html;charset=utf-8",
      "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; style-src 'unsafe-inline'; frame-src https://www.youtube.com; base-uri 'none'"
    }});
  });
  // Desktop webviews do not automatically send a web Referer for bundled pages.
  storage.webRequest.onBeforeSendHeaders({urls:["https://www.youtube.com/embed/*"]},(details,done)=>{
    const headers=details.requestHeaders;
    if (details.resourceType==="subFrame" && !/^https?:/i.test(headers.Referer || headers.referer || "")) {
      delete headers.referer;
      headers.Referer="https://io.github.vsepodrugomu.katanatype/";
    }
    done({requestHeaders:headers});
  });
}

module.exports={installYouTube};

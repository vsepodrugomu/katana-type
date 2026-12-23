"use strict";

function openStream(link,ready,fail) {
  const box=$("streamBox");
  let loaded=false;
  const audio=new StreamTrack(link.service,(action,value)=>send(action,value));
  audio.captureId="widget";
  let send=()=>{};
  let warning=setTimeout(()=>fail("Плеер ещё не передал данные трека. Проверьте доступ к нему или выберите MP3."),18000);
  const loadedTrack=(duration,title,artist)=>{
    if (loaded || audio.disposed || !Number.isFinite(duration) || duration<=0 || duration>86400) return;
    loaded=true;
    clearTimeout(warning);
    audio.duration=duration;
    ready(audio,trackNames(title,artist));
  };
  function error(message) {
    if (audio.disposed) return;
    clearTimeout(warning);
    audio.report({error:true});
    fail(message);
  }
  const dispose=audio.dispose.bind(audio);
  audio.dispose=()=>{clearTimeout(warning); dispose();};
  box.hidden=false;
  box.className="";
  box.replaceChildren();

  if (link.service==="SoundCloud") {
    const origin="https://w.soundcloud.com";
    const frame=document.createElement("iframe");
    frame.title="SoundCloud";
    frame.allow="autoplay; encrypted-media";
    frame.sandbox="allow-scripts allow-same-origin";
    frame.referrerPolicy="no-referrer";
    const query=new URLSearchParams({url:link.href,auto_play:"false",show_comments:"false",
      show_reposts:"false",show_related:"false",visual:"false",color:"#ff4856"});
    frame.src=origin+"/player/?"+query;
    const post=(method,value)=>frame.contentWindow?.postMessage(JSON.stringify({method,value}),origin);
    let sound,duration;
    // Widget messages are accepted only from this specific player.
    function receive(event) {
      if (event.origin!==origin || event.source!==frame.contentWindow || audio.disposed) return;
      let message;
      try { message=JSON.parse(event.data); } catch { return; }
      const {method,value}=message || {};
      if (method==="ready") {
        for (const name of ["play","pause","finish","seek","playProgress","error"])
          post("addEventListener",name);
        post("getCurrentSound");
        post("getDuration");
      }
      if (method==="getDuration") duration=value;
      if (method==="getCurrentSound") sound=value;
      if (!loaded && sound && (duration || sound.duration)) {
        if (sound.playable===false || sound.policy==="BLOCK")
          return error("SoundCloud не разрешает воспроизведение этого трека.");
        const artist=sound.publisher_metadata?.artist || sound.user?.username || "";
        loadedTrack((duration || sound.duration)/1000,sound.title || "",artist);
      }
      if (method==="error") return error("SoundCloud не смог открыть трек. Проверьте ссылку и доступность записи.");
      if (method==="finish") audio.report({ended:true,paused:true});
      if (method==="pause") audio.report({paused:true});
      if (method==="play") audio.report({paused:false});
      if (method==="playProgress" || method==="seek" || method==="play") {
        if (value?.soundId && sound?.id && value.soundId!==sound.id)
          return error("Трек сменился. Вставьте новую ссылку.");
        if (Number.isFinite(value?.currentPosition))
          audio.report({position:value.currentPosition/1000});
      }
    }
    send=(action,value)=>{
      if (action==="dispose") {
        window.removeEventListener("message",receive);
        frame.remove();
      } else if (action==="seek") post("seekTo",Math.round(value*1000));
      else post(action);
    };
    window.addEventListener("message",receive);
    box.append(frame);
    // Keep the widget visible during play without recreating its browsing context.
    audio.dock=playing=>{
      const target=playing ? $("playerDock") : box;
      if (!audio.disposed && frame.parentNode!==target && target.moveBefore)
        target.moveBefore(frame,null);
    };
  } else if (link.service==="MP3") {
    const element=document.createElement("audio");
    element.controls=true;
    element.preload="metadata";
    box.append(element);
    let name=new URL(link.href).pathname.split("/").pop();
    try { name=decodeURIComponent(name); } catch { /* Keep malformed filenames readable. */ }
    element.onloadedmetadata=()=>loadedTrack(element.duration,name.replace(/\.mp3$/i,""));
    element.onerror=()=>error("Не удалось воспроизвести MP3. Нужна прямая ссылка на аудиофайл.");
    const update=()=>audio.report({position:element.currentTime,paused:element.paused,ended:element.ended});
    element.onplay=element.onpause=element.onended=element.ontimeupdate=element.onseeked=update;
    send=(action,value)=>{
      if (action==="play") element.play().catch(e=>{if(e.name!=="AbortError") audio.report({blocked:true});});
      if (action==="pause") element.pause();
      if (action==="seek" && element.readyState) element.currentTime=value;
      if (action==="dispose") {
        element.removeAttribute("src");
        element.load();
        element.remove();
      }
    };
    element.src=link.href;
  } else if (window.streamView) {
    box.className="native";
    let id,lastBox="",raf;
    const bridge=window.streamView;
    const off=bridge.listen((source,state)=>{
      if (source!==id || audio.disposed) return;
      if (state.error) return error("Не удалось открыть встроенный плеер. Проверьте доступность трека.");
      if (state.duration) loadedTrack(state.duration,state.title,state.artist);
      audio.report(state);
    });
    function place() {
      if (audio.disposed) return;
      const r=box.getBoundingClientRect(), panel=setup.getBoundingClientRect();
      let bounds=null;
      if (setup.open && linkMode && r.width && r.top>=panel.top && r.bottom<=panel.bottom) {
        bounds={x:Math.round(r.x),y:Math.round(r.y),width:Math.floor(r.width),height:Math.floor(r.height)};
      }
      const key=JSON.stringify(bounds);
      if (key!==lastBox) { lastBox=key; bridge.bounds(id,bounds); }
      if (setup.open) raf=requestAnimationFrame(place);
    }
    audio.place=()=>{if(id){cancelAnimationFrame(raf);place();}};
    send=(action,value)=>{
      if (action==="dispose") { cancelAnimationFrame(raf); off(); }
      if (id) bridge.command(id,action,value);
    };
    bridge.load(link.href).then(token=>{
      if (!token) return error("Не удалось открыть ссылку в игре.");
      id=audio.captureId=token;
      if (audio.disposed) bridge.command(id,"dispose");
      else place();
    }).catch(()=>error("Не удалось открыть плеер."));
  } else {
    box.hidden=true;
    error("Этот плеер доступен в версии для Windows. В браузере используйте SoundCloud или прямую ссылку MP3.");
  }
  return audio;
}

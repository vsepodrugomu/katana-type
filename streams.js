"use strict";

function openStream(link,ready,fail,identify=()=>{}) {
  const box=$("streamBox");
  let loaded=false;
  const audio=new StreamTrack(link.service,(action,value)=>send(action,value));
  audio.captureId="widget";
  let send=()=>{};
  let warning=setTimeout(()=>fail("Нет данных трека. Нажмите ▶ в плеере или «Открыть» для повторной попытки."),20000);
  const loadedTrack=(duration,title,artist)=>{
    if (loaded || audio.disposed || audio.error || !Number.isFinite(duration) || duration<=0 || duration>86400) return;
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

  if (link.service==="YouTube") {
    audio.captureId=null;
    let connected=false,metadataDelay;
    const origin="katana-player://youtube";
    const frame=document.createElement("iframe");
    frame.className="youtube";
    frame.title="Плеер YouTube";
    frame.allow="autoplay; encrypted-media; fullscreen; picture-in-picture";
    frame.sandbox="allow-scripts allow-same-origin allow-presentation";
    frame.referrerPolicy="strict-origin-when-cross-origin";
    updateCover(audio,"https://i.ytimg.com/vi/"+link.id+"/mqdefault.jpg");
    function receive(event) {
      if (event.source!==frame.contentWindow || event.origin!==origin ||
          event.data?.player!=="katana-yt" || audio.disposed || audio.error) return;
      const state=event.data;
      if (state.error) {
        const message={
          2:"Проверьте ссылку на отдельное видео YouTube.",
          5:"Плеер YouTube не смог воспроизвести это видео.",
          100:"Видео YouTube удалено или доступно только автору.",
          101:"Автор запретил просмотр этого видео во встроенном плеере.",
          150:"Автор запретил просмотр этого видео во встроенном плеере.",
          153:"YouTube не принял идентификатор приложения.",
          "-2":"Видео сменилось. Вставьте ссылку на новый ролик."
        }[state.error];
        return error(message || "Плеер YouTube недоступен. Проверьте соединение и повторите попытку.");
      }
      if (state.ready) {
        connected=true;
        send("volume",audio.volume);
        if (!loaded) fail("YouTube подключён. Если длительность не появилась, нажмите ▶ в видео.");
        return;
      }
      if (!loaded && state.duration>0 && typeof state.title==="string" && typeof state.artist==="string") {
        const artist=state.artist.replace(/\s*[-–—]\s*Topic$/i,"");
        if (state.title.trim()) {
          clearTimeout(metadataDelay);
          loadedTrack(state.duration,state.title.trim(),artist);
        } else {
          // Duration sometimes arrives before the title. Do not query lyrics for a placeholder.
          metadataDelay ??= setTimeout(()=>loadedTrack(state.duration,"",artist),2000);
        }
      }
      const starting=audio.paused || audio.waiting;
      audio.report(state);
      if (starting && !audio.paused && !audio.waiting && round.song?.audio===audio &&
          document.activeElement===frame && !document.querySelector("dialog[open]")) focusTyping();
    }
    send=(action,value)=>{
      if (action==="dispose") {
        clearTimeout(metadataDelay);
        window.removeEventListener("message",receive);
        frame.remove();
      } else if (connected) frame.contentWindow?.postMessage({player:"katana-yt",action,value},origin);
    };
    audio.dock=playing=>{
      const target=playing ? $("playerDock") : box;
      if (!audio.disposed && frame.parentNode!==target && frame.isConnected)
        target.moveBefore(frame,null);
    };
    if (window.streamView?.youtube) {
      window.addEventListener("message",receive);
      frame.src=origin+"/"+link.id;
      box.append(frame);
    } else queueMicrotask(()=>error("Для встроенного YouTube откройте настольную версию Katana Type."));
  } else if (link.service==="SoundCloud") {
    const origin="https://w.soundcloud.com";
    const frame=document.createElement("iframe");
    frame.title="SoundCloud";
    frame.allow="autoplay; encrypted-media";
    frame.sandbox="allow-scripts allow-same-origin";
    frame.referrerPolicy="no-referrer";
    const post=(method,value)=>frame.contentWindow?.postMessage(JSON.stringify({method,value}),origin);
    let sound,duration,watchdog,metadataTimer,positionTimer,widgetReady=false,attempt=0,held=false;
    function stopPolling() {
      clearInterval(positionTimer);
      positionTimer=null;
    }
    function pollPosition() {
      if (positionTimer) return;
      positionTimer=setInterval(()=>{
        if (audio.waiting || performance.now()-audio.updated>90) post("getPosition");
      },75);
    }
    function loadWidget(href) {
      if (audio.disposed) return;
      const query=new URLSearchParams({url:href,auto_play:"false",show_comments:"false",
        show_reposts:"false",show_related:"false",visual:"false",color:"#ff4856"});
      frame.src=origin+"/player/?"+query;
      widgetReady=false;
      stopPolling();
      sound=duration=null;
      clearTimeout(watchdog);
      clearInterval(metadataTimer);
      watchdog=setTimeout(()=>{
        if (loaded || audio.disposed) return;
        if (attempt++===0) {
          fail("SoundCloud не передал данные. Повторяем загрузку…");
          loadWidget(href);
        } else error("SoundCloud не ответил. Нажмите «Открыть» или откройте другой трек.");
      },12000);
    }
    const readMetadata=()=>{post("getCurrentSound");post("getDuration");};
    let previousPosition,lastMovement=0,pauseSent=-Infinity;
    function progress(ms) {
      const now=performance.now();
      if (ms!==previousPosition) lastMovement=now;
      previousPosition=ms;
      audio.report({position:ms/1000,paused:false,ended:false,waiting:now-lastMovement>275});
    }
    // Widget messages are accepted only from this specific player.
    function receive(event) {
      if (event.origin!==origin || event.source!==frame.contentWindow || audio.disposed || audio.error) return;
      let message;
      try { message=typeof event.data==="string"?JSON.parse(event.data):event.data; } catch { return; }
      const {method,value}=message || {};
      if (method==="ready") {
        widgetReady=true;
        for (const name of ["play","pause","finish","seek","playProgress","error"])
          post("addEventListener",name);
        post("setVolume",Math.round(audio.volume*100));
        readMetadata();
        clearInterval(metadataTimer);
        if (!loaded) metadataTimer=setInterval(readMetadata,1200);
      }
      if (method==="getDuration" && Number(value)>0) duration=Number(value);
      if (method==="getCurrentSound") sound=value;
      if (!loaded && sound && (duration || Number(sound.duration))>0) {
        clearTimeout(watchdog);
        clearInterval(metadataTimer);
        if (sound.playable===false || sound.policy==="BLOCK")
          return error("SoundCloud не разрешает воспроизведение этого трека.");
        updateCover(audio,sound.artwork_url);
        const artist=sound.publisher_metadata?.artist || sound.user?.username || "";
        loadedTrack((duration || sound.duration)/1000,sound.title || "",artist);
      }
      if (method==="error") {
        if (!loaded && attempt++===0) {
          fail("Повторяем подключение к SoundCloud…");
          loadWidget(new URL(frame.src).searchParams.get("url"));
          return;
        }
        stopPolling();
        clearTimeout(watchdog);
        clearInterval(metadataTimer);
        return error("SoundCloud не смог открыть трек. Проверьте ссылку и доступность записи.");
      }
      // Closing setup can queue pause, seek and play before the first reply.
      // A late pause acknowledgement must not cancel the newer play command.
      if (method==="pause") {
        const superseded=!held && performance.now()-pauseSent<1500;
        pauseSent=-Infinity;
        if (superseded) return;
      }
      if (method==="finish" || method==="pause") {
        held=true;
        stopPolling();
        audio.report({paused:true,ended:method==="finish",position:value?.currentPosition/1000});
      }
      if (method==="getPosition" && Number.isFinite(value) && !held && (!audio.paused || (audio.waiting && value/1000>audio.position+.01)))
        progress(value);
      // Some widgets send the first progress event before (or instead of) play.
      if (method==="play" || (method==="playProgress" && !held && audio.paused)) {
        held=false;
        pauseSent=-Infinity;
        previousPosition=undefined;
        post("setVolume",audio.analyzing?100:Math.round(audio.volume*100));
        audio.report({paused:false,ended:false});
        pollPosition();
      }
      if (held && method==="playProgress") return;
      if (method==="playProgress" || method==="seek" || method==="play") {
        if (value?.soundId && sound?.id && String(value.soundId)!==String(sound.id)) {
          stopPolling();
          audio.pause();
          return error("Трек сменился. Вставьте новую ссылку.");
        }
        if (Number.isFinite(value?.currentPosition)) {
          if (method==="seek") audio.report({position:value.currentPosition/1000,ended:false});
          else progress(value.currentPosition);
        }
      }
    }
    send=(action,value)=>{
      if (action==="dispose") {
        clearTimeout(watchdog);
        clearInterval(metadataTimer);
        stopPolling();
        window.removeEventListener("message",receive);
        frame.remove();
      } else if (action==="volume") {
        if (widgetReady) post("setVolume",Math.round(value*100));
      } else if (action==="seek") post("seekTo",Math.round(value*1000));
      else {
        if (action==="play") { held=false; previousPosition=undefined; pollPosition(); }
        if (action==="pause") { held=true; pauseSent=performance.now(); stopPolling(); }
        post(action);
      }
    };
    window.addEventListener("message",receive);
    box.append(frame);
    if (new URL(link.href).hostname==="on.soundcloud.com" && window.streamView?.resolveSoundCloud) {
      window.streamView.resolveSoundCloud(link.href).then(url=>loadWidget(url||link.href),()=>loadWidget(link.href));
    } else loadWidget(link.href);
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
    const metadata=window.streamView?.trackTag?.(link.href).then(meta=>{
      if (!audio.disposed) updateCover(audio,meta?.cover);
      return meta;
    }).catch(()=>null);
    element.onloadedmetadata=element.ondurationchange=async()=>{
      if (loaded || audio.disposed) return;
      const tags=await Promise.race([metadata,new Promise(resolve=>setTimeout(resolve,700))]);
      loadedTrack(element.duration,tags?.title || name.replace(/\.mp3$/i,""),tags?.artist || "");
    };
    element.onerror=()=>error("Не удалось воспроизвести MP3. Нужна прямая ссылка на аудиофайл.");
    const update=()=>audio.report({position:element.currentTime,paused:element.paused,ended:element.ended,
      waiting:!element.paused && (element.seeking || element.readyState<3)});
    for (const event of ["play","playing","pause","waiting","ended","timeupdate","seeked","seeking"])
      element.addEventListener(event,update);
    // Direct MP3s have a precise native clock even when timeupdate events are sparse.
    audio.readPosition=()=>element.readyState && !element.seeking ? element.currentTime : null;
    send=(action,value)=>{
      if (action==="play") element.play().catch(e=>{if(e.name!=="AbortError") audio.report({blocked:true});});
      if (action==="pause") element.pause();
      if (action==="volume") element.volume=value;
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
      if (state.message) return fail(state.message);
      if (state.info) {
        updateCover(audio,state.info.cover);
        return identify(trackNames(state.info.title,state.info.artist));
      }
      if (state.cover) updateCover(audio,state.cover);
      if (state.duration) loadedTrack(state.duration,state.title,state.artist);
      audio.report(state);
    });
    function place() {
      if (audio.disposed) return;
      const r=box.getBoundingClientRect(), panel=setup.getBoundingClientRect();
      let bounds=null;
      if (setup.open && linkMode && r.width && r.top>=panel.top && r.bottom<=setup.querySelector('.songActions').getBoundingClientRect().top) {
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
      else { send("volume",audio.volume); place(); }
    }).catch(()=>error("Не удалось открыть плеер."));
  } else {
    box.hidden=true;
    error("Этот плеер доступен в приложении для Windows и macOS. В браузере используйте SoundCloud или прямую ссылку MP3.");
  }
  return audio;
}

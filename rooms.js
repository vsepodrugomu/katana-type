"use strict";

const Rooms=(()=>{
  const panel=$("room"), now=()=>performance.now();
  const status=text=>setValue("roomStatus",text);
  const modes=Match.modes;
  let mode="duel",track,room;
  function choose(key) {
    mode=key;
    for (const b of $("modes").children) b.setAttribute("aria-pressed",b.dataset.mode===key);
    $("roomLang").hidden=key==="track";
    $("roomSeconds").hidden=!["duel","party"].includes(key);
    $("pickSong").hidden=key!=="track";
    $("createRoom").disabled=key==="track" && !track;
    setValue("modeHint",{
      duel:"У кого выше WPM за раунд? При равенстве решает точность.",
      party:"Один текст и общий старт. Побеждает самый быстрый и точный.",
      race:"Набери 50 слов первым. Ошибку нужно исправить. Лимит — 10 минут.",
      track:track ? track.title+" · "+track.words.length+" слов · "+size(track.file.size) :
        "Выбери свой MP3 с текстом и нажми «В комнату». У кого больше верных слов, тот победил."
    }[key]);
    status("");
  }
  function size(bytes) { return (bytes/1048576).toFixed(1)+" МБ"; }
  function home() {
    $("roomHome").hidden=false;
    $("roomLobby").hidden=true;
    $("roomLang").value=preferences.lang;
    $("roomSeconds").value=String(preferences.seconds);
    $("joinCode").value="";
    choose(mode);
    showDialog("room");
  }
  $("multiplayer").onclick=home;
  for (const b of $("modes").children) b.onclick=()=>choose(b.dataset.mode);
  $("pickSong").onclick=()=>{
    panel.addEventListener("close",()=>{
      $("music").click();
      if (linkMode) setSource(false);
    },{once:true});
    panel.close();
  };
  function selectSong(item) {
    track=null;
    mode="track";
    home();
    if (item.file.size>Match.maxBytes || item.duration>1200)
      return status("Для комнаты выбери MP3 до 32 МБ и 20 минут.");
    const {words,starts,ends,lower,offset}=item;
    const text={words,starts,ends,lower,offset};
    const bytes=new TextEncoder().encode(JSON.stringify(text));
    if (bytes.length>Match.maxText || !Match.validText(text,item.duration))
      return status("Проверь метки и длину текста.");
    track={...item,text,bytes,title:item.title.slice(0,128)};
    choose(mode);
  }
  function copy(id) {
    const field=$(id),value=field.value || field.textContent;
    if (!value) return;
    const fallback=()=>{
      if (field.select) field.select();
      else window.getSelection().selectAllChildren(field);
      status("Нажми Ctrl+C или ⌘C, чтобы скопировать.");
    };
    if (!navigator.clipboard) return fallback();
    navigator.clipboard.writeText(value).then(()=>status("Скопировано"),fallback);
  }
  $("copyCode").onclick=()=>copy("roomCode");
  $("copyTicket").onclick=()=>copy("ticket");
  $("makeOffer").onclick=()=>{
    $("ticket").value=$("reply").value="";
    status("Создаём приглашение…");
    room.net.invite();
  };
  $("applyReply").onclick=()=>room.net.invite($("reply").value.trim());
  $("joinCode").onkeydown=e=>{ if (e.key==="Enter") $("joinRoom").click(); };
  $("joinRoom").onclick=()=>{
    const str=$("joinCode").value.trim();
    if (!Peers.validCode(str.toUpperCase()) && !str.startsWith("KT1-"))
      return status("Введи код из восьми знаков или приглашение KT1.");
    connect(null,str);
  };
  $("createRoom").onclick=()=>{
    const config={mode,lang:$("roomLang").value,seconds:Number($("roomSeconds").value)};
    if (mode==="track") Object.assign(config,{title:track.title,duration:track.duration,size:track.file.size});
    if (Match.validConfig(config)) connect(config);
  };
  function dispose() {
    if (!room) return;
    room.net.close();
    clearInterval(room.pulse);
    cancelAnimationFrame(room.progressFrame);
    clearTimeout(room.begin);
    if (room.audio) releaseAudio(room.audio);
    room=null;
  }
  function leave() {
    if (room?.phase==="lobby" || !room) return panel.close();
    document.body.classList.remove("inMatch");
    $("matchBar").hidden=true;
    $("liveSeek").disabled=false;
    pausedAt=null;
    $("again").disabled=false;
    document.body.classList.remove("matchCount","matchFinal");
    if (round.match || room.phase==="count") {
      if (room.audio===round.song?.audio) room.audio=null;
      reset();
    }
    dispose();
  }
  $("exitMatch").onclick=leave;
  $("closeRoom").onclick=$("leaveRoom").onclick=()=>panel.close();
  function closed() {
    if (room && room.phase!=="lobby") {
      pausedAt=now();
      return true;
    }
    dispose();
    return false;
  }
  function error(text) {
    if (!room) return;
    if (room.host) $("inviteLine").hidden=true;
    if (!room.host && room.phase==="lobby") {
      dispose();
      $("roomHome").hidden=false;
      $("roomLobby").hidden=true;
    }
    status(text);
  }
  function members(r) { return Array.from(r.net.links.values()).filter(p=>p.member); }
  function broadcast(r,m,reliable=false) { for(const p of members(r)) p.send(m,reliable); }
  function nickname() { return playerLabel(preferences.player).slice(0,16) || "Игрок"; }
  function clean(name) {
    if (typeof name!=="string") throw Error();
    return name.replace(/[\p{Cc}\p{Cf}]/gu,"").trim().slice(0,16) || "Игрок";
  }
  function label(c) {
    if (c.mode==="track") return c.title+" · "+size(c.size);
    return modes[c.mode]+" · "+(c.lang==="ru"?"Русский":"English")+" · "+(c.mode==="race"?"50 слов":c.seconds+" с");
  }
  function connect(config,str) {
    const host=!!config;
    const me={id:host?0:-1,name:nickname(),ready:host,ping:0};
    const r=room={host,me,config,phase:"lobby",clock:new Match.Clock(),players:host?[me]:[],
      serial:0,roundId:0,locked:false,loaded:false,lastSync:-Infinity,boardSeq:0};
    $("roomHome").hidden=true;
    $("roomLobby").hidden=false;
    $("inviteLine").hidden=$("manualJoin").hidden=$("roomAction").hidden=true;
    $("members").replaceChildren();
    $("ticket").value=$("reply").value="";
    $("manualJoin").open=false;
    $("replyLine").hidden=$("makeOffer").hidden=!host;
    setValue("roomSpec",host?label(config):"Подключение…");
    status(host?"Получаем код комнаты…":"Ищем ведущего…");
    r.net=Peers.session(host,host?Match.limit(config.mode)-1:1,{
      code:key=>{
        setValue("roomCode",key);
        $("inviteLine").hidden=false;
        status("Отправь код друзьям. Дождись их готовности.");
      },
      ticket:value=>{
        $("ticket").value=value;
        $("manualJoin").hidden=false;
        $("manualJoin").open=true;
        status(host?"Отправь приглашение другу. Вставь его ответ ниже.":"Скопируй ответ и отправь ведущему.");
      },
      error,
      open:p=>{
        $("manualJoin").open=false;
        p.seen=now();
        r.connectBy=0;
        if (!host) {
          $("manualJoin").hidden=true;
          status("Сверяем часы…");
          p.send({type:"hello",name:me.name});
        }
      },
      drop:(p,reason)=>lost(r,p,reason),
      binary:(p,data)=>receive(r,p,data),
      message:(p,m)=>message(r,p,m)
    });
    r.pulse=setInterval(()=>pulse(r),50);
    if (!host && !str.startsWith("KT1-")) r.connectBy=now()+30000;
    if (host) {
      showLobby(r);
      if ($("noCodes").checked) {
        $("manualJoin").open=true;
        $("makeOffer").click();
      } else r.net.connect(Peers.code());
    } else if (str.startsWith("KT1-")) r.net.invite(str);
    else r.net.connect(str.toUpperCase());
  }
  function showLobby(r) {
    if (!r.config || r.phase!=="lobby") return;
    if (r.host) broadcast(r,{type:"list",players:r.players});
    const song=r.config.mode==="track";
    setValue("roomSpec",label(r.config)+" · "+r.players.length+"/"+Match.limit(r.config.mode));
    $("manualJoin").hidden=!r.host || r.locked || r.players.length===Match.limit(r.config.mode);
    $("members").replaceChildren(...r.players.map(m=>{
      const row=document.createElement("div"),name=document.createElement("b"),state=document.createElement("span");
      row.className="roomLine";
      name.textContent=m.name+(m.id===r.me.id?" · ты":"");
      state.textContent=m.id===0?"Ведущий":(m.ready?"Готов":m.loading?"Загрузка…":"Ожидание")+
        (m.ping!=null?" · "+m.ping+" мс":"");
      row.append(name,state);
      return row;
    }));
    const button=$("roomAction");
    button.hidden=false;
    if (r.host) {
      const offer=song && !r.locked;
      button.disabled=r.players.length<2 || !offer && (!r.players.every(m=>m.ready) || song && !r.loaded);
      button.textContent=offer?"Отправить MP3 и текст":"Начать";
      if (offer && r.players.length>1) status("Отправляй только свой материал. Файл и текст получат участники из списка. После отправки вход закроется.");
    } else {
      button.disabled=!r.clock.ready || song && (!r.offered || r.loading && !r.loaded);
      button.textContent=song && !r.loaded ? r.loading?"Загрузка…":"Принять MP3" : r.me.ready?"Отменить готовность":"Готов";
    }
  }
  function lock(r) {
    r.locked=true;
    $("inviteLine").hidden=$("manualJoin").hidden=true;
    r.net.lock();
  }
  $("roomAction").onclick=()=>{
    const r=room;
    if (r.host) {
      if (r.config.mode==="track" && !r.locked) {
        lock(r);
        broadcast(r,{type:"offerFile",bytes:track.bytes.length});
        status("Ожидаем, пока участники примут MP3 и будут готовы.");
        showLobby(r);
        loadAudio(r,track.file,track.text);
      } else start(r);
    } else if (r.config.mode==="track" && !r.loaded) {
      r.loading=true;
      r.data=new Uint8Array(r.config.size+r.offered);
      r.received=0;
      broadcast(r,{type:"accept"});
      showLobby(r);
    } else ready(r,!r.me.ready);
  };
  function ready(r,value) {
    r.me.ready=value;
    broadcast(r,{type:"ready",value});
    if (r.phase==="lobby") {
      status(value?"Ждём старта от ведущего.":"Нажми «Готов», когда будешь готов.");
      showLobby(r);
    } else draw(r);
  }
  // Backpressure keeps room control packets responsive even during MP3 transfer.
  async function sendTrack(r,p) {
    const blob=new Blob([track.bytes,track.file]);
    let at=0;
    p.dc.bufferedAmountLowThreshold=65536;
    p.dc.onbufferedamountlow=pump;
    async function pump() {
      if (p.busy) return;
      p.busy=true;
      try {
        while (at<blob.size && p.dc.readyState==="open" && p.dc.bufferedAmount<196608) {
          const chunk=await blob.slice(at,at+16384).arrayBuffer();
          at+=chunk.byteLength;
          p.send(chunk);
        }
        if (at===blob.size) p.dc.onbufferedamountlow=null;
      } catch { r.net.drop(p,"Не удалось передать файл"); }
      finally { p.busy=false; }
    }
    await pump();
  }
  function receive(r,p,data) {
    if (r.host || !r.data || !data.byteLength || r.received+data.byteLength>r.data.length) throw Error();
    r.data.set(new Uint8Array(data),r.received);
    p.seen=now();
    r.received+=data.byteLength;
    status("Получаем трек · "+Math.floor(100*r.received/r.data.length)+"%");
    if (r.received<r.data.length) return;
    const text=JSON.parse(new TextDecoder().decode(r.data.subarray(0,r.offered)));
    if (!Match.validText(text,r.config.duration)) throw Error();
    const blob=new Blob([r.data.subarray(r.offered)],{type:"audio/mpeg"});
    r.data=null;
    loadAudio(r,blob,text);
  }
  function loadAudio(r,file,text) {
    const audio=r.audio=new Audio();
    audio.preload="auto";
    audio.onerror=()=>{
      if (r!==room) return;
      if (r.phase!=="lobby") return abort(r,"Ошибка звука");
      r.loaded=false;
      showLobby(r);
      status("Не удалось открыть трек. Выбери другой MP3.");
    };
    audio.oncanplaythrough=()=>{
      if (room!==r || r.loaded) return;
      if (!(Math.abs(audio.duration-r.config.duration)<.25)) return audio.onerror();
      r.loaded=true;
      r.song={...text,title:r.config.title,audio,rate:1};
      if (!r.host) status("Трек загружен. Подтверди готовность.");
      showLobby(r);
    };
    audio.src=URL.createObjectURL(file);
    audio.load();
  }
  function message(r,p,m) {
    const t=now();
    if (room!==r) return;
    p.seen=t;
    if (r.host) {
      if (m.type==="hello" && !p.member && !r.locked) {
        let name=clean(m.name);
        if (r.players.some(x=>x.name===name)) name+=" #"+(r.serial+1);
        p.member={id:++r.serial,name,ready:false};
        r.players.push(p.member);
        p.send({type:"welcome",id:p.member.id,config:r.config});
        return showLobby(r);
      }
      if (!p.member) throw Error();
      const player=p.member;
      switch(m.type) {
        case "ping":
          if (!Number.isFinite(m.sent)) throw Error();
          p.send({type:"pong",sent:m.sent,host:t});
          if (Number.isInteger(m.ping) && m.ping>=0 && m.ping<=3000) {
            const first=player.ping==null;
            player.ping=m.ping;
            if (first) showLobby(r);
          }
          break;
        case "accept":
          if (r.config.mode!=="track" || !r.locked || player.loading || r.phase!=="lobby") throw Error();
          player.loading=true;
          showLobby(r);
          sendTrack(r,p);
          break;
        case "ready":
          if (["lobby","results"].includes(r.phase) && !player.out && player.ping!=null &&
              (r.config.mode!=="track" || player.loading)) {
            player.ready=m.value===true;
            if (r.phase==="results") publish(r);
            else showLobby(r);
          }
          break;
        case "score":
        case "done":
          if (m.id!==r.roundId || !["play","waiting"].includes(r.phase) || player.done) return;
          if (!Match.validScore(m.score) || r.config.mode==="race" && m.score.cuts>50) throw Error();
          if (m.type==="score" && m.score.ms<player.score?.ms) return;
          if (m.score.cuts!==(player.score?.cuts || 0)) r.changedWord=true;
          player.score=m.score;
          if (m.type==="score") scheduleProgress(r,true);
          if (m.type==="done") {
            player.done=true;
            checkEnd(r);
          }
      }
      return;
    }
    if (!p.member) {
      if (m.type!=="welcome" || !Match.validConfig(m.config) || !Number.isInteger(m.id)) throw Error();
      p.member={id:0};
      r.config=m.config;
      r.me.id=m.id;
      return;
    }
    switch(m.type) {
      case "pong":
        if (!r.pending?.delete(m.sent)) return;
        r.clock.add(m.sent,m.host,t);
        if (r.phase==="play" && r.song) r.offset=r.clock.follow(r.offset);
        if (r.phase==="lobby" && r.clock.samples.length<=4) {
          if (r.clock.samples.length===3) {
            p.send({type:"ping",sent:t,ping:r.clock.ping});
            status(r.config.mode==="track"?"Ждём трек ведущего.":"Подтверди готовность к старту.");
          }
          showLobby(r);
        }
        break;
      case "list":
      case "board":
        if (m.type==="list" && r.phase!=="lobby" || m.type==="board" && m.id!==r.roundId) return;
        if (m.type==="board") {
          if (!Number.isSafeInteger(m.seq) || m.seq<=r.boardSeq || r.phase==="count") return;
          r.boardSeq=m.seq;
        }
        if (!Array.isArray(m.players) || m.players.length>Match.limit(r.config.mode)) throw Error();
        r.players=m.players.map(x=>{
          if (!Number.isInteger(x.id) || (x.score && !Match.validScore(x.score))) throw Error();
          return {...x,name:clean(x.name)};
        });
        if (m.type==="list") return showLobby(r);
        if (m.final && r.phase!=="results") {
          if (r.phase==="play") complete(r);
          r.phase="results";
          r.me.ready=false;
        }
        draw(r);
        break;
      case "offerFile":
        if (r.phase!=="lobby" || r.config.mode!=="track" || r.offered || !Number.isInteger(m.bytes) ||
            m.bytes<1 || m.bytes>Match.maxText) throw Error();
        r.offered=m.bytes;
        status("Принять MP3 и текст от ведущего? Файл останется в памяти до выхода из комнаты.");
        showLobby(r);
        break;
      case "go": {
        const start=m.at-r.clock.offset;
        if (!["lobby","results"].includes(r.phase) || !r.me.ready || !r.clock.ready || !Number.isFinite(start) ||
            start<t-500 || start>t+10000 || !Number.isInteger(m.seed) || m.id!==r.roundId+1) throw Error();
        countdown(r,start,m.seed);
        break;
      }
    }
  }
  function lost(r,p,reason) {
    if (room!==r) return;
    if (!r.host) {
      if (r.phase==="lobby") return error(reason);
      if (r.phase==="results") {
        r.ended=true;
        return draw(r);
      }
      return abort(r,"Ведущий отключился");
    }
    if (p.member) {
      if (r.phase==="lobby") r.players=r.players.filter(x=>x!==p.member);
      else if (r.phase!=="results") p.member.out=true;
    }
    if (r.phase==="lobby") {
      showLobby(r);
      if (reason) status(reason+(r.locked?" Для нового приглашения создай комнату заново.":""));
    } else if (!members(r).length && r.phase!=="results") abort(r,"Все соперники вышли");
    else if (r.phase==="results") draw(r);
    else checkEnd(r);
  }
  function start(r) {
    if (members(r).length<1 || !members(r).every(p=>p.member.ready)) return;
    lock(r);
    const seed=crypto.getRandomValues(new Uint32Array(1))[0];
    const at=now()+3300+Math.min(2000,Math.max(...members(r).map(p=>p.member.ping || 0)));
    broadcast(r,{type:"go",at,seed,id:r.roundId+1});
    countdown(r,at,seed);
  }
  function countdown(r,at,seed) {
    r.at=at;
    r.offset=r.initialOffset=r.host?0:r.clock.offset;
    r.lastPublish=-Infinity;
    r.lastScore=null;
    r.changedWord=r.backup=false;
    r.roundId++;
    r.phase="count";
    r.deadline=0;
    r.lastBeatAt=null;
    r.me.ready=false;
    delete r.me.score;
    r.players=r.players.filter(m=>!m.out && (!r.host || m===r.me || members(r).some(p=>p.member===m)));
    for (const m of r.players) {
      m.done=m.out=m.ready=false;
      delete m.score;
    }
    if (panel.open) panel.close();
    cancelAnimationFrame(timer);
    pausedAt=now();
    finished=true;
    if (round.song) stopTrack(round.song.audio);
    $("arena").hidden=$("results").hidden=true;
    $("notice").textContent="";
    $("matchBar").hidden=false;
    document.body.classList.remove("matchFinal");
    document.body.classList.add("inMatch","matchCount");
    $("liveSeek").disabled=true;
    if (r.audio) r.audio.currentTime=0;
    draw(r);
    function begin(){
      if (r!==room || r.phase!=="count") return;
      if (now()<at) { r.begin=setTimeout(begin,Math.max(1,at-now()-2));return; }
      r.phase="play";
      document.body.classList.remove("matchCount");
      const seconds=r.config.mode==="race"?600:r.config.seconds;
      reset(false,r.song || null,null,{...r.config,seconds,seed,start:at});
      draw(r);
    }
    r.begin=setTimeout(begin,Math.max(0,at-now()-3));
  }
  function snapshot(r,stats=round.stats(now())) {
    return {cuts:round.cuts,wpm:stats.wpm,accuracy:stats.accuracy,
      ms:Math.max(0,Math.round((round.finishTime ?? now())-r.at))};
  }
  function draw(r) {
    const {mode}=r.config;
    const final=r.phase==="results", count=r.phase==="count";
    const list=r.players.slice();
    if (final) list.sort((a,b)=>Match.compare(mode,{...a.score,out:a.out},{...b.score,out:b.out}));
    const title=count?"Старт через "+Math.max(1,Math.min(3,Math.ceil((r.at-now())/1000))) :
      r.phase==="waiting"?"Собираем результаты…":final ? label(r.config) : modes[mode];
    setValue("matchLabel",title);
    const worst=Math.max(...r.players.map(m=>Number(m.ping)||0));
    setValue("matchPing",r.host?"Ведущий · "+worst+" мс":(r.clock.ping??"…")+" мс");
    if (final) {
      document.body.classList.add("matchFinal");
      const winners=list.filter(m=>!m.out && Match.compare(mode,list[0].score,m.score)===0);
      setValue("roundTitle",winners.length>1?"Ничья":winners[0]?.id===r.me.id?"Победа!":"Победитель · "+list[0].name);
      const again=$("again");
      const guests=members(r);
      again.disabled=false;
      if (r.ended || !guests.length) again.textContent="К тренировке";
      else if (r.host) {
        again.disabled=guests.some(p=>!p.member.ready);
        again.textContent=again.disabled?"Ждём реванш · "+guests.filter(p=>p.member.ready).length+"/"+guests.length:"Начать реванш";
      } else again.textContent=r.me.ready?"Отменить готовность":"Реванш";
    }
    const el=$("matchScores");
    while (el.children.length>list.length) el.lastChild.remove();
    list.forEach((m,i)=>{
      if (!el.children[i]) {
        const node=document.createElement("div");
        node.append(document.createElement("b"),document.createElement("span"));
        el.append(node);
      }
      const node=el.children[i],mine=m.id===r.me.id;
      node.classList.toggle("myScore",mine);
      const s=mine && !final ? r.me.score:m.score;
      const percent=mode==="race" ? Math.min(100,(s?.cuts || 0)*2) : 0;
      if (node.percent!==percent) {
        node.percent=percent;
        node.style.setProperty("--progress",percent+"%");
      }
      const title=(final?i+1+". ":"")+m.name+(mine?" · ты":"");
      if (node.firstChild.textContent!==title) node.firstChild.textContent=title;
      const progress=s?(mode==="race"?s.cuts+"/50"+(s.cuts===50?" · "+(s.ms/1000).toFixed(2)+" с":""):s.cuts+" сл.")+" · "+s.wpm+" WPM · "+s.accuracy+"%":"На старте";
      const text=m.out?"Вышел":progress;
      if (node.lastChild.textContent!==text) node.lastChild.textContent=text;
    });
  }
  function publish(r,reliable=false) {
    broadcast(r,{type:"board",seq:++r.boardSeq,id:r.roundId,players:r.players,final:r.phase==="results"},reliable);
    draw(r);
  }
  function complete(r) {
    const stats=round.stats(now());
    finish(stats.wpm,stats.accuracy);
  }
  function done(wpm,accuracy) {
    const r=room;
    r.phase="waiting";
    r.me.done=true;
    document.body.classList.add("matchFinal");
    r.me.score=snapshot(r,{wpm,accuracy});
    $("again").disabled=true;
    setValue("again","Ожидание…");
    setValue("roundTitle","Раунд завершён");
    if (r.host) checkEnd(r);
    else broadcast(r,{type:"done",score:r.me.score,id:r.roundId});
  }
  function checkEnd(r) {
    if (!r.host || !["play","waiting"].includes(r.phase)) return;
    const all=r.players.every(m=>m.done || m.out);
    if (!all) {
      if (!r.deadline && r.players.some(m=>m.done)) {
        const race=r.config.mode==="race";
        r.deadline=now()+(race?550:3200)+Math.min(1800,Math.max(...r.players.map(m=>m.ping || 0)));
      }
      if (!r.deadline || now()<r.deadline) return;
      if (!r.me.done) return complete(r);
      if (r.config.mode!=="race") {
        for (const p of members(r)) if (!p.member.done) {
          p.member.out=true;
          // A late guest must not block a rematch for the remaining players.
          p.member.ready=false;
        }
      }
    }
    r.phase="results";
    publish(r);
    for (const p of members(r)) if (p.member.out) r.net.drop(p,"");
  }
  function again() {
    const r=room;
    if (!r || r.phase!=="results") return;
    if (r.ended || !members(r).length) return leave();
    if (r.host) start(r);
    else ready(r,!r.me.ready);
  }
  function abort(r,reason) {
    if (room!==r) return;
    leave();
    setValue("notice",reason);
  }
  // Paint input locally first. Coalesce bursts and relay fresh standings
  // on the next frame, with periodic refreshes for dropped progress packets.
  function scheduleProgress(r=room,relay=false) {
    if (!r || r.phase!=="play") return;
    if (relay) r.dirty=true;
    if (r.progressFrame) return;
    r.progressFrame=requestAnimationFrame(()=>{
      r.progressFrame=0;
      if (room===r && r.phase==="play") progress(r,now());
    });
  }
  function progress(r,t) {
    const score=r.me.score=snapshot(r),prev=r.lastScore;
    if (!r.dirty && prev && prev.cuts===score.cuts && prev.wpm===score.wpm &&
        prev.accuracy===score.accuracy && t-r.lastPublish<(r.backup?35:200)) return;
    // Word changes go over the reliable channel. The next live snapshot
    // can still overtake a delayed retransmission thanks to sequence checks.
    const changed=r.changedWord || score.cuts!==(prev?.cuts || 0);
    r.backup=changed;
    r.changedWord=false;
    r.dirty=false;
    r.lastScore=score;
    r.lastPublish=t;
    if (r.host) publish(r,changed);
    else {
      broadcast(r,{type:"score",id:r.roundId,score},changed);
      draw(r);
    }
  }
  function pulse(r) {
    if (room!==r) return;
    const t=now();
    if (r.connectBy && t>r.connectBy) return error("Нет ответа от ведущего. Проверь код и попробуй снова.");
    for (const p of r.net.links.values()) {
      if (p.seen && t-p.seen>15000) { r.net.drop(p,"Потеряно соединение"); return; }
      if (!r.host && p.member && t-r.lastSync>(r.clock.samples.length<7?95:1800)) {
        r.pending??=new Set();
        r.pending.add(t);
        p.send({type:"ping",sent:t,ping:r.clock.ping});
        r.lastSync=t;
      }
    }
    if (r.phase==="count") return draw(r);
    if (!["play","waiting"].includes(r.phase)) return;
    if (r.phase==="play") {
      if (r.song) {
        const elapsed=t-r.at+(r.offset-r.initialOffset), audio=r.audio;
        if (elapsed>=round.duration) return complete(r);
        if (!audio.seeking && (elapsed-r.lastBeatAt>=200 || r.lastBeatAt==null)) {
          r.lastBeatAt=elapsed;
          const fix=Match.correction(elapsed-audio.currentTime*1000);
          if (fix.seek) audio.currentTime=elapsed/1000;
          if (audio.playbackRate!==fix.rate) audio.playbackRate=fix.rate;
          if (audio.paused && !audio.ended) playTrack(audio);
        }
      } else if (t-r.at>=round.duration) return refresh(t);
      progress(r,t);
    }
    if (r.host) {
      checkEnd(r);
      if (r.phase==="waiting" && t-r.lastPublish>=100) {
        r.lastPublish=t;
        publish(r);
      }
    }
  }
  return {scheduleProgress,closed,track:selectSong,exit:leave,again,finish:done};
})();

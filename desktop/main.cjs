"use strict";

const { app, BrowserWindow, session, ipcMain, dialog, Menu } = require("electron");
const { installYouTube } = require("./youtube.cjs");
const { installStream } = require("./stream.cjs");
const { installDisplay } = require("./display.cjs");
const { installUpdates } = require("./updates.cjs");
const { recognize } = require("./transcribe.cjs");
const path = require("node:path");
const fs = require("node:fs");
const check = process.argv.includes("--self-test");
if (check) app.setPath("userData", fs.mkdtempSync(path.join(app.getPath("temp"), "katana-test-")));

let window;
app.on("window-all-closed", () => app.quit());

async function start() {
  await app.whenReady();
  installYouTube(session.defaultSession);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  window = new BrowserWindow({
    title: "Katana Type",
    icon:path.join(__dirname,"..","assets","keyboard.png"),
    width: 1280, height: 800, minWidth: 720, minHeight: 540,
    show: false, backgroundColor: "#000000", autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname,"preload.cjs"),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      devTools: !app.isPackaged, backgroundThrottling: !check
    }
  });
  if (process.platform==="darwin") {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {role:"appMenu"}, {role:"editMenu"}, {role:"windowMenu"},
      {label:"Вид",submenu:[{role:"togglefullscreen"}]}
    ]));
  } else window.removeMenu();
  window.on("page-title-updated",event=>event.preventDefault());
  const page = window.webContents;
  let choosing=false;
  ipcMain.handle("song:choose",async event=>{
    if (choosing || event.sender!==page || event.senderFrame!==page.mainFrame) return null;
    choosing=true;
    try {
      const selection=check && process.env.KATANA_TEST_MP3;
      const {canceled,filePaths}=selection ? {filePaths:[selection]} : await dialog.showOpenDialog(window,{
        title:"Выберите песню",properties:process.platform==="win32" ? ["openFile","dontAddToRecent"] : ["openFile"],
        filters:[{name:"Музыка MP3",extensions:["mp3"]}]
      });
      if (canceled || !filePaths.length) return null;
      const file=filePaths[0];
      if (path.extname(file).toLowerCase()!==".mp3") return {error:"Выберите файл MP3."};
      const stat=await fs.promises.stat(file);
      if (!stat.isFile() || !stat.size) return {error:"Файл пуст или недоступен."};
      if (stat.size>128*1024*1024) return {error:"Для файлов больше 128 МБ перетащите MP3 на кнопку выбора."};
      return {name:path.basename(file),bytes:await fs.promises.readFile(file)};
    } catch { return {error:"Не удалось открыть файл. Можно перетащить MP3 в окно игры."}; }
    finally { choosing=false; }
  });
  const voiceDir = app.isPackaged ? path.join(process.resourcesPath,"voice") :
    path.join(__dirname,"..","build-cache","runtime");
  installStream(window);
  installDisplay(window);
  installUpdates(window,check);
  require("./cloud.cjs").installCloud(window,check);
  let task;
  const cancel = () => { task?.cancel(); task = null; };
  page.on("destroyed",cancel);
  page.on("render-process-gone",cancel);
  app.on("before-quit",cancel);
  ipcMain.on("vocal:cancel",event => {
    if (event.sender === page) cancel();
  });
  ipcMain.handle("vocal:start",async (event,bytes,lang,fast,leadMs) => {
    if (event.sender !== page || event.senderFrame !== page.mainFrame) return "";
    cancel();
    const active = task = recognize(voiceDir,bytes,lang,n=>{
      if (task === active && !page.isDestroyed()) page.send("vocal:progress",n);
    },fast===true,leadMs);
    try { return await active.result; }
    catch { return task === active ? null : ""; }
    finally { if (task === active) task = null; }
  });
  page.setWindowOpenHandler(() => ({action:"deny"}));
  page.on("will-navigate", event => event.preventDefault());
  if (check) page.setAudioMuted(true);
  await window.loadFile(path.join(__dirname, "..", "index.html"));
  if (!check) {
    window.maximize();
    window.show();
    return;
  }
  const sample = process.env.KATANA_TEST_MP3;
  const fixture = sample ? fs.readFileSync(sample).toString("base64") : "";
  if (fixture) {
    session.fromPartition("vk-player").protocol.handle("https",()=>new Response(
      '<!doctype html><title>Band - Test</title><meta property="og:image" content="https://test.userapi.com/vk.png"><audio controls src="data:audio/mpeg;base64,'+fixture+'"></audio>',
      {headers:{"Content-Type":"text/html"}}));
    session.fromPartition("direct-audio").protocol.handle("https",()=>new Response(
      Buffer.from(fixture,"base64"),{headers:{"Content-Type":"audio/mpeg"}}));
  }
  // A widget can confirm a previous pause after play has already been sent,
  // and start reporting progress without a separate play notification.
  session.defaultSession.protocol.handle("https",request=>{
    const url=new URL(request.url);
    if (["i.ytimg.com","test.userapi.com","i1.sndcdn.com"].includes(url.hostname))
      return new Response(fs.readFileSync(path.join(__dirname,"..","assets","keyboard.png")),
        {headers:{"Content-Type":"image/png"}});
    if (url.pathname==="/oembed" && ["www.youtube.com","soundcloud.com"].includes(url.hostname))
      return Response.json({title:"Band - Example (Official Audio)",author_name:"Uploader"});
    if (url.hostname==="www.youtube.com" && url.pathname==="/iframe_api")
      return new Response(`window.YT={Player:class {
        constructor(id,cfg){this.state=5; this.pos=0; setTimeout(()=>cfg.events.onReady(),0)}
        getVideoData(){return {video_id:"KatanaTest1",title:"Artist - Video"}}
        getCurrentTime(){return this.pos}
        getDuration(){return 120}
        getPlayerState(){return this.state}
        playVideo(){this.state=1; this.pos+=.1}
        pauseVideo(){this.state=2}
        seekTo(v){this.pos=v}
        setVolume(v){this.volume=v}
      }};window.onYouTubeIframeAPIReady()`,{headers:{"Content-Type":"application/javascript"}});
    if (url.hostname!=="w.soundcloud.com") return new Response("",{status:404});
    return new Response(`<!doctype html><script>
      const emit=(method,value)=>parent.postMessage(JSON.stringify({method,value}),"*");
      onmessage=event=>{
        const {method}=JSON.parse(event.data);
        if (method==="getCurrentSound") emit(method,{id:5,title:"Example",artwork_url:"https://i1.sndcdn.com/sc.png",user:{username:"test"}});
        if (method==="getDuration") emit(method,12000);
        if (method==="pause") setTimeout(()=>emit("pause"),25);
        if (method==="play") setTimeout(()=>emit("playProgress",{currentPosition:100,soundId:5}),160);
      };
      emit("ready");
    </script>`,{headers:{"Content-Type":"text/html"}});
  });
  // Exercise the real sandbox and reader without sending test queries online.
  session.fromPartition("lyrics-reader").protocol.handle("https",request=>{
    const search=new URL(request.url).pathname==="/search";
    const html=search ? '<a href="https://genius.com/Band-test-lyrics">Test<br>Band</a>' :
      '<div data-lyrics-container="true"><div data-exclude-from-selection="true">Title</div>'+
      '[Verse]<br>North <a>wind</a><br></div><div data-lyrics-container="true">Bright sun!</div>';
    return new Response(html,{headers:{"Content-Type":"text/html"}});
  });
  const passed = await page.executeJavaScript(`
    (async () => {
      await document.fonts.ready;
      if(preferences.pack!=="common") throw Error("Common words not enabled");
      preferences.pack="mixed";
      reset(true);
      if (typeof require !== "undefined" || dictionary.ru.length < 50000 || dictionary.en.length < 50000) return false;
      for (const face of ["Fira","PTMono","Rubik","Slab","Comfort","Exo","Oswald","Hand","Manrope","Golos","Ubuntu","Russo","Play","Lora","Mono","Jura","Yanone","Unbounded","Neucha","Merri"]) {
        const fonts = await document.fonts.load("20px " + face, "Ёж Hello");
        if (fonts.length < 2) throw Error("Missing font subset for " + face);
      }
      for (const button of $("durations").children) {
        button.click();
        if (document.querySelectorAll("#weaponBar .timeMarks i").length !== Number(button.textContent))
          throw Error("Time scale failed");
      }
      $("durations").children[1].click();
      $("settings").click();
      if (!await TypingSound.warm()) throw Error("Missing typing samples");
      const originalVolume=preferences.volume;
      for (const button of $("petThemes").children) {
        button.click();
        const pet=preferences.pet;
        const picker=$(pet+"Fur");
        picker.value="#3485ac";
        picker.dispatchEvent(new Event("input"));
        if ($("petColors").hidden || picker.parentElement.hidden ||
            $("petBody").getAttribute("href")!=="#pet-"+pet ||
            document.documentElement.style.getPropertyValue("--"+pet+"-coat")!=="#3485ac")
          throw Error("Companion color");
        $("showPet").click();
        if (!$("petCorner").hidden || preferences.pet!==pet || preferences[pet+"Fur"]!=="#3485ac")
          throw Error("Hide pet and preserve color");
        $("showPet").click();
        $("resetFur").click();
        if (preferences[pet+"Fur"]!==defaults[pet+"Fur"]) throw Error("Companion color reset");
        if ($("petCorner").hidden || button.getAttribute("aria-pressed")!=="true" ||
            preferences.keySound!=="mechanical") throw Error("Companion theme");
      }
      $("themes").firstElementChild.click();
      if (!$("petCorner").hidden) throw Error("Pet not cleared");
      $("tabs").querySelector('[data-panel="soundPanel"]').click();
      const setKeys=(key,value)=>{
        $(key).value=value;
        $(key).dispatchEvent(new Event("input"));
      };
      setKeys("keyVolume",0);
      if (!$("listenKeys").disabled || preferences.volume!==originalVolume) throw Error("Mute typing");
      setKeys("keyVolume",37);
      setKeys("keySound","honey");
      if ($("listenKeys").disabled || JSON.parse(localStorage.getItem("katana-type-v1")).keyVolume!==37 ||
          preferences.keySound!=="honey" || preferences.volume!==originalVolume) throw Error("Typing preferences");
      $("tabs").querySelector('[data-panel="sword"]').click();
      for (const button of $("weaponList").children) {
        button.click();
        if (preferences.weapon !== button.dataset.kind || !button.matches('[aria-pressed="true"]'))
          throw Error("Weapon selection failed");
      }
      $("weaponList").querySelector('[data-kind="axe"]').click();
      $("showWeapon").click();
      if (!$("timerWeapon").hidden || Arsenal.effect() !== "split") throw Error("Hidden weapon failed");
      $("showWeapon").click();
      await new Promise(resolve => {
        $("options").addEventListener("close", resolve, {once:true});
        $("done").click();
      });
      reset(true);
      Arsenal.update(15000, 30000);
      if ($("timeLabel").textContent !== "00:15" || document.querySelector("#weaponBar .weaponTime").style.transform !== "scaleX(0.5)")
        throw Error("Weapon timer failed");
      const key=key=>input.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}));
      for (const char of round.target) key(char);
      $("audio").focus();
      const press=new KeyboardEvent("keydown",{key:"Unidentified",code:"Space",bubbles:true,cancelable:true});
      $("audio").dispatchEvent(press);
      if (!press.defaultPrevented || round.index!==1 || round.cuts!==1) throw Error("Space on focused control");
      for (const char of round.target) key(char);
      input.dispatchEvent(new InputEvent("beforeinput",{inputType:"insertText",data:" ",bubbles:true,cancelable:true}));
      if (round.cuts!==2 || round.index!==2) throw Error("Space via beforeinput");
      reset(true);
      preferences.pet="cat";
      preferences.showPet=true;
      applyAppearance();
      key("к");
      if (!reducedMotion.matches && !$("pawLeft").getAnimations().length) throw Error("Left paw");
      const glyph=current.querySelector(".glyph");
      // Chromium can serialize animated colors in OKLab. Compare the rendered RGB.
      const probe=document.createElement("canvas").getContext("2d");
      probe.fillStyle=getComputedStyle(glyph).color;
      probe.fillRect(0,0,1,1);
      const rgb=probe.getImageData(0,0,1,1).data;
      if (!glyph.matches(".typed") || rgb[0]!==255 || Math.abs(rgb[1]-211)>1 || Math.abs(rgb[2]-162)>1 ||
          !glyph.nextElementSibling.matches(".caret")) throw Error("Immediate keyboard feedback");
      const nodes=Array.from(current.childNodes);
      key("ф");
      if (!reducedMotion.matches && !$("pawRight").getAnimations().length) throw Error("Right paw");
      const bad=current.querySelector(".bad");
      if (!bad || bad.textContent!=="ф") throw Error("Mistake feedback");
      for (const mode of ["underline","red","hint"]) {
        $("errorStyle").value=mode;
        $("errorStyle").dispatchEvent(new Event("input"));
        const style=getComputedStyle(bad.parentElement);
        if ((getComputedStyle(bad).display==="none")!==(mode!=="hint") ||
            (mode==="underline" && style.textDecorationLine!=="underline") ||
            (mode==="red" && (style.color!=="rgb(255, 69, 79)" || style.textDecorationLine!=="none")) ||
            round.entry!=="кф" || round.misses!==1) throw Error("Error style "+mode);
      }
      key("Backspace");
      if (!reducedMotion.matches && !$("keyErase").getAnimations().length) throw Error("Erase key");
      if (current.querySelector(".bad") || nodes.some((node,i)=>current.childNodes[i]!==node)) throw Error("Edit glyph");
      for (const c of "ата в") key(c);
      if (!reducedMotion.matches && !$("keySpace").getAnimations().length) throw Error("Space key");
      preferences.showPet=false;
      applyAppearance();
      if (!blade) await new Promise(resolve=>setTimeout(resolve,500));
      enter("Backspace");
      enter("Backspace");
      if (round.entry!=="ката" || current.dataset.text!=="катана" || current.classList.contains("skipped"))
        throw Error("Return to previous word");
      for (const c of "ша ветер ") enter(c);
      if (round.credit !== 6 || round.cuts !== 1 || !blade) return false;
      round.start -= round.duration;
      refresh();
      $("records").click();
      if ($("results").hidden || !$("scores").open || !$("ranking").rows.length) return false;
      const row = $("ranking").rows[0];
      if (row.cells[1].textContent !== "Игрок" || row.cells[4].textContent !== "1") return false;
      $("showCloud").click();
      if ($("cloudPanel").hidden || !$("boardPanel").hidden || !$("profilePanel").hidden ||
          (await window.cloudAccount.action("status")).status?.configured!==false) throw Error("Account tab");
      $("accountNick").value="!bad";
      $("accountNickForm").requestSubmit();
      if ($("accountNickNote").dataset.error!=="true" || $("player").textContent!=="Игрок")
        throw Error("Invalid account nickname");
      $("accountNick").value="Заяц_9";
      $("accountNickForm").requestSubmit();
      if ($("player").textContent!=="Заяц_9" || preferences.player!=="Игрок" ||
          CloudData.snapshot(preferences,preferences.player).nickname!=="Заяц_9" ||
          $("ranking").rows[0].cells[1].textContent!=="Заяц_9") throw Error("Account nickname");
      $("showProfile").click();
      if ($("profilePanel").hidden || $("recordCup").hasAttribute("hidden") ||
          $("dayCount").textContent!=="1" || $("averageWpm").textContent!=="2" ||
          $("peakWpm").textContent!=="2" || !$("trend").querySelector("circle"))
        throw Error("Profile after first game");
      if ($("days").children.length!==365 || $("days").lastElementChild.dataset.level!=="1")
        throw Error("Calendar activity");
      $("changeNick").click();
      $("nickname").value="Луна";
      $("playerForm").requestSubmit();
      if ($("player").textContent!=="Луна" || $("dayCount").textContent!=="1" ||
          $("ranking").rows[0].cells[1].textContent!=="Луна") throw Error("Change nickname");
      $("editPlayer").click();
      $("nickname").value = "Ронин";
      $("playerForm").requestSubmit();
      if (preferences.player !== "Ронин" || $("dayCount").textContent!=="0" ||
          $("averageWpm").textContent!=="—") throw Error("Switch player");
      const closed = el => new Promise(resolve => el.addEventListener("close", resolve, {once:true}));
      const scoresClosed = closed($("scores"));
      $("scores").close();
      await scoresClosed;
      $("numbers").click();
      if (!round.numbers || !preferences.numbers) throw Error("Numbers toggle");
      const first=round.words.findIndex(w=>/^[0-9]/.test(w));
      if (first<2 || first>3 || !round.phraseStarts.has(first+2) ||
          words.querySelector(".quantity")?.children.length!==2) throw Error("Numbers phrase");
      for (const text of round.words.slice(0,first+1)) {
        for (const c of text+" ") enter(c);
      }
      if (round.cuts!==first+1 || !$("numbers").disabled) throw Error("Numbers input");
      round.start-=round.duration;
      refresh();
      $("roundRank").click();
      if ($("ranking").rows[0].cells[1].textContent!=="Ронин") throw Error("Numbers leaderboard");
      $("boardNumbers").click();
      if ($("ranking").rows[0].cells[1].textContent!=="Луна") throw Error("Classic leaderboard");
      const boardClosed=closed($("scores"));
      $("scores").close();
      await boardClosed;
      $("numbers").click();
      $("music").click();
      $("lookup").checked = false;
      $("urlMode").click();
      if (!window.streamView || $("linkPanel").hidden || await window.streamView.load("file:///invalid")) return false;
      $("fileMode").click();
      // MPEG-1 Layer III frames with silent granules, no external audio or network.
      const data = new Uint8Array(417 * 400);
      for (let i=0; i<data.length; i+=417) data.set([255,251,144,0],i);
      await selectTrack(new File([data],"test.mp3"));
      const waitFor = async predicate => {
        for (let i=0; i<2000 && !predicate(); i++) await new Promise(done=>setTimeout(done,30));
        if (!predicate()) throw new Error("Music self-test timed out");
      };
      await waitFor(()=>draft.ready);
      if (!window.vocal || $("vocalTools").hidden) return false;
      await waitFor(()=>!recognizing);
      if (!$("lyricStatus").textContent.includes("тишина")) return false;
      const vocalProbe=Float32Array.from({length:16000},(_,i)=>i<3500?0:Math.sin(.19*i)*.12);
      const isolated=await processVoice(vocalProbe,null,true,new AbortController().signal,true);
      if (!$("cleanVoice").checked || isolated?.method!=="umxhq" ||
          isolated.leadMs!==18 || !isolated.bands?.length)
        throw Error("Offline vocal separator failed: "+isolated?.method);
      $("artist").value="Band";
      $("title").value="Test";
      loadText("[00:02]north wind\\n[00:04]bright sun\\n[00:06]","");
      $("genius").click();
      await waitFor(()=>$("geniusPanel").hidden && !request);
      if (editor.value!=="North wind\\nBright sun!" || draft.data.starts[0]!==2000 ||
          draft.data.starts[2]!==4000 || draft.data.ends[3]!==6000 || $("startSong").disabled) return false;
      $("genius").click();
      $("backSong").click();
      if (!$("geniusPanel").hidden || request || !draft.data.timed) return false;
      if (${fixture.length}) {
        $("chooseTrack").click();
        await waitFor(()=>draft?.file?.name!=="test.mp3");
        await waitFor(()=>draft.ready && !recognizing);
        if (!draft.data.timed || draft.data.words.length < 3) return false;
        const plain=draft.data.words.join(" ");
        loadText(plain,"");
        await recognizeVocal(true);
        if (draft.data.syncSource!=="Whisper" || editor.value!==plain || $("startSong").disabled) return false;
        if (!(await window.vocal.directMP3("https://example.org/song.mp3"))?.length ||
            await window.vocal.directMP3("file:///song.mp3")) throw new Error("Direct MP3");
        $("urlMode").click();
        const description=await window.streamView.metadata("https://youtu.be/KatanaTest1");
        if (description?.title!=="Example" || description.artist!=="Band") throw Error("Link metadata");
        $("vocalLanguage").value="off";
        $("trackURL").value="https://example.org/song.mp3";
        await loadLink();
        await waitFor(()=>draft?.ready);
        if (!draft.file || draft.audio.external || $("markTools").hidden ||
            !draft.audio.src.startsWith("blob:")) throw Error("Native link player");
        loadText(plain,"");
        if ($("songRoom").disabled || $("startSong").disabled) throw Error("Native link room");
        $("trackURL").value="https://open.spotify.com/track/1AbCdEfGhIjKlMnOpQrStU";
        await loadLink();
        $("pairMP3").click();
        await waitFor(()=>draft?.ready);
        if (!draft.file || $("unpairMP3").hidden || draft.audio.external) throw Error("Local audio binding");
        $("trackURL").value="";
        $("trackURL").dispatchEvent(new Event("input"));
        $("trackURL").value=paired.href;
        await loadLink();
        await waitFor(()=>draft?.ready);
        if (draft.file!==paired.file) throw Error("Local binding reuse");
        $("unpairMP3").click();
        if (draft || paired || !$("unpairMP3").hidden) throw Error("Binding removal");
        $("vocalLanguage").value="auto";
        $("trackURL").value="https://vk.com/audio-1_2";
        loadLink();
        await waitFor(()=>draft?.ready);
        await waitFor(()=>!$("setupCover").hidden && $("setupCover").src.endsWith("/vk.png"));
        $("trackVolume").value="27";
        $("trackVolume").dispatchEvent(new Event("input"));
        if (draft.audio.volume!==.27 || $("liveVolume").value!=="27") throw Error("Link volume");
        loadText(plain,"");
        await syncGenius("Test","Band",null);
        if (draft.data.syncSource!=="Whisper" || editor.value!==plain || $("startSong").disabled)
          throw new Error("Player alignment failed: "+$("lyricStatus").textContent);
        if (!draft.audio.bands?.length) throw Error("Missing audio levels");
        $("fileMode").click();
        if (!draft.audio.cover && !$("setupCover").hidden) throw Error("Stale artwork");
      } else {
        if (await window.vocal.recognize(data,"en") === null) return false;
      }
      $("rhythm").value = "water";
      $("rhythm").dispatchEvent(new Event("input"));
      $("weather").value = "sakura";
      $("weather").dispatchEvent(new Event("input"));
      if (preferences.rhythm!=="water" || preferences.weather!=="sakura") throw Error("Visual settings");
      loadText("[00:00.00] Мир! Ветер", "");
      const setupClosed = closed($("songSetup"));
      $("startSong").click();
      await setupClosed;
      await waitFor(()=>round.song && round.elapsed() > 0);
      $("liveVolume").value="37";
      $("liveVolume").dispatchEvent(new Event("input"));
      if (round.song.audio.volume!==.37 || $("trackVolume").value!=="37") throw Error("Local volume");
      moveSongCursor(1,(round.song.starts[1]+round.song.ends[1])/2,true);
      if (!words.children[1].classList.contains("songMark") ||
          $("cueWord").style.getPropertyValue("--song-x")!=="50.00%") throw Error("Cursor position");
      preferences.songCursor=false;
      moveSongCursor(1,round.song.starts[1],true);
      if (document.querySelector(".songMark")) throw Error("Cursor preference");
      for (const c of "мир ") key(c);
      if (round.cuts !== 1 || round.target !== "ветер") return false;
      if (!$("gameWave").querySelector("path").getAttribute("d")) throw Error("No waveform");
      $("lead").click();
      if (round.offset!==100) throw Error("Lyrics shift");
      $("shift").click();
      $("liveRate").value="0.75";
      $("liveRate").dispatchEvent(new Event("change"));
      if (round.song.audio.playbackRate!==.75 || round.offset!==0) throw Error("Live rate");
      $("liveSeek").value=round.duration/1000*.8;
      $("liveSeek").dispatchEvent(new Event("input"));
      $("liveSeek").dispatchEvent(new Event("change"));
      if (round.index!==1 || round.cuts || round.entry) throw Error("Practice seek");
      $("liveAutoType").click();
      if (!round.autoTyping || !round.entry || !current.querySelector(".glyph.typed") ||
          $("liveAutoType").getAttribute("aria-pressed")!=="true") throw Error("Auto typing");
      const autoEntry=round.entry;
      key("ф");
      if (round.entry!==autoEntry || round.cuts || round.hits) throw Error("Automatic input isolation");
      $("liveAutoType").click();
      if (round.autoTyping || !round.assisted || round.entry) throw Error("Return to practice");
      $("leave").click();
      if (round.song || !draft.audio.paused) return false;
      $("music").click();
      $("urlMode").click();
      $("trackURL").value="https://soundcloud.com/test/fixture";
      loadLink();
      await waitFor(()=>draft?.ready);
      loadText("hello friends","");
      loadLink();
      await waitFor(()=>draft?.ready);
      await waitFor(()=>!$("setupCover").hidden && $("setupCover").src.endsWith("/sc.png"));
      if (editor.value!=="hello friends") throw Error("Retry lost text");
      const linked=closed($("songSetup"));
      $("startSong").click();
      await linked;
      await waitFor(()=>round.song && !round.song.audio.paused && round.elapsed()>0);
      key("h");
      if (round.entry!=="h") throw Error("Delayed widget startup");
      $("leave").click();
      if (round.song || !draft.audio.paused || !$("liveCover").hidden) throw Error("Stop widget");
      $("music").click();
      $("trackURL").value="https://youtu.be/KatanaTest1";
      loadLink();
      await waitFor(()=>draft?.ready && !$("setupCover").hidden && $("setupCover").src.includes("/vi/KatanaTest1/"));
      if (canAnalyze() || !$("vocalTools").hidden || $("title").value!=="Video") throw Error("YouTube metadata");
      loadText("first second","");
      const videoClosed=closed($("songSetup"));
      $("startSong").click();
      await videoClosed;
      await waitFor(()=>round.song && !round.song.audio.paused && !$("liveCover").hidden);
      if (!document.querySelector("#playerDock .youtube")) throw Error("YouTube player docking");
      round.song.audio.currentTime=41;
      await waitFor(()=>round.song.audio.position===41);
      $("leave").click();
      return !round.song && draft.audio.paused &&
        JSON.parse(localStorage.getItem("katana-type-v1")).boards.ru30.length === 1;
    })()
  `, true);
  app.exit(passed ? 0 : 1);
}

start().catch(error => {
  console.error(error);
  app.exit(1);
});

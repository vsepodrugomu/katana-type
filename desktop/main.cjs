"use strict";

const { app, BrowserWindow, session, ipcMain, dialog, Menu } = require("electron");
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
  ipcMain.handle("vocal:start",async (event,bytes,lang) => {
    if (event.sender !== page || event.senderFrame !== page.mainFrame) return "";
    cancel();
    const active = task = recognize(voiceDir,bytes,lang,n=>{
      if (task === active && !page.isDestroyed()) page.send("vocal:progress",n);
    });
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
      '<!doctype html><title>Band - Test</title><audio controls src="data:audio/mpeg;base64,'+fixture+'"></audio>',
      {headers:{"Content-Type":"text/html"}}));
    session.fromPartition("direct-audio").protocol.handle("https",()=>new Response(
      Buffer.from(fixture,"base64"),{headers:{"Content-Type":"audio/mpeg"}}));
  }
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
      for (const face of ["Fira","PTMono","Rubik","Slab","Comfort","Exo","Oswald","Hand"]) {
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
      key("к");
      const glyph=current.firstElementChild;
      if (!glyph.matches(".typed") || getComputedStyle(glyph).color!=="rgb(255, 211, 162)" ||
          glyph.nextElementSibling!==entryView.caret) throw Error("Immediate keyboard feedback");
      key("ф");
      if (!current.querySelector(".bad")) throw Error("Mistake feedback");
      key("Backspace");
      if (current.querySelector(".bad") || current.firstElementChild!==glyph) throw Error("Edit glyph");
      for (const c of "ата в") key(c);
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
        $("trackURL").value="https://vk.com/audio-1_2";
        loadLink();
        await waitFor(()=>draft?.ready);
        $("trackVolume").value="27";
        $("trackVolume").dispatchEvent(new Event("input"));
        if (draft.audio.volume!==.27 || $("liveVolume").value!=="27") throw Error("Link volume");
        loadText(plain,"");
        await syncGenius("Test","Band",null);
        if (draft.data.syncSource!=="Whisper" || editor.value!==plain || $("startSong").disabled)
          throw new Error("Player alignment failed: "+$("lyricStatus").textContent);
        $("fileMode").click();
      } else {
        if (await window.vocal.recognize(data,"en") === null) return false;
      }
      $("rhythm").value = "ripple";
      $("rhythm").dispatchEvent(new Event("input"));
      $("weather").value = "snow";
      $("weather").dispatchEvent(new Event("input"));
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

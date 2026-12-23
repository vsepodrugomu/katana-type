"use strict";

const { app, BrowserWindow, session, ipcMain, shell } = require("electron");
const { installMediaControls } = require("./media.cjs");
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
    width: 1280, height: 800, minWidth: 720, minHeight: 540,
    show: false, backgroundColor: "#000000", autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname,"preload.cjs"),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      devTools: !app.isPackaged, backgroundThrottling: !check
    }
  });
  window.removeMenu();
  const page = window.webContents;
  const voiceDir = app.isPackaged ? path.join(process.resourcesPath,"voice") :
    path.join(__dirname,"..","build-cache","runtime");
  installMediaControls(page,path.join(voiceDir,"MediaSession.exe"),ipcMain,shell);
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
  const passed = await page.executeJavaScript(`
    (async () => {
      await document.fonts.ready;
      reset(true);
      if (typeof require !== "undefined" || dictionary.ru.length < 50000 || dictionary.en.length < 50000) return false;
      for (const c of "каташа ветер ") enter(c);
      if (round.credit !== 6 || round.cuts !== 1 || !blade) return false;
      round.start -= round.duration;
      refresh();
      $("records").click();
      if ($("results").hidden || !$("scores").open || !$("ranking").rows.length) return false;
      const row = $("ranking").rows[0];
      if (row.cells[1].textContent !== "Игрок" || row.cells[4].textContent !== "1") return false;
      $("nickname").value = "Ронин";
      $("playerForm").requestSubmit();
      if (preferences.player !== "Ронин") return false;
      const closed = el => new Promise(resolve => el.addEventListener("close", resolve, {once:true}));
      const scoresClosed = closed($("scores"));
      $("scores").close();
      await scoresClosed;
      $("music").click();
      $("lookup").checked = false;
      $("urlMode").click();
      if (!window.mediaBridge || $("linkPanel").hidden || await window.mediaBridge.open("file:///invalid")) return false;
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
      if (${fixture.length}) {
        const speech = Uint8Array.from(atob("${fixture}"),c=>c.charCodeAt(0));
        await selectTrack(new File([speech],"voice.mp3"));
        await waitFor(()=>draft.ready && !recognizing);
        if (!draft.data.timed || draft.data.words.length < 3) return false;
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
      for (const c of "мир ") enter(c);
      if (round.cuts !== 1 || round.target !== "ветер") return false;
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

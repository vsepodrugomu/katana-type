"use strict";

const { app, BrowserWindow, session } = require("electron");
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
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      devTools: !app.isPackaged, backgroundThrottling: !check
    }
  });
  window.removeMenu();
  const page = window.webContents;
  page.setWindowOpenHandler(() => ({action:"deny"}));
  page.on("will-navigate", event => event.preventDefault());
  if (check) page.setAudioMuted(true);
  await window.loadFile(path.join(__dirname, "..", "index.html"));
  if (!check) {
    window.maximize();
    window.show();
    return;
  }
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
      return preferences.player === "Ронин" && JSON.parse(localStorage.getItem("katana-type-v1")).boards.ru30.length === 1;
    })()
  `, true);
  app.exit(passed ? 0 : 1);
}

start().catch(error => {
  console.error(error);
  app.exit(1);
});

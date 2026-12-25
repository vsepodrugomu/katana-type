"use strict";

const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {spawn}=require("node:child_process");
const {pipeline}=require("node:stream/promises");
const {Transform}=require("node:stream");

const releases="https://github.com/vsepodrugomu/katana-type/releases/";
const stable=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

function readRelease(data,current) {
  const {version,size,sha256}=data || {};
  if (typeof version!=="string" || !stable.test(version) || !stable.test(current) ||
      typeof sha256!=="string" || !/^[a-f0-9]{64}$/.test(sha256) ||
      !Number.isSafeInteger(size) || size<=0 || size>1024**3)
    throw new Error("Invalid release metadata");
  const previous=current.split(".").map(Number);
  const delta=version.split(".").map((n,i)=>Number(n)-previous[i]).find(n=>n!==0);
  if (!(delta>0)) return null;
  const release={version,size,sha256};
  if (Array.isArray(data.notes))
    release.notes=data.notes.filter(s=>typeof s==="string" && s.trim()).slice(0,8).map(s=>s.trim().slice(0,240));
  return release;
}

// Neither the renderer nor the manifest can supply an executable URL.
async function github(asset,signal) {
  let url=new URL(asset,releases);
  for (let i=0;i<5;i++) {
    if (url.protocol!=="https:" || url.port || url.username || url.password ||
        !(url.href.startsWith(releases) || url.hostname==="release-assets.githubusercontent.com"))
      throw new Error("Unexpected release host");
    const response=await fetch(url,{signal,redirect:"manual",credentials:"omit",
      headers:{"User-Agent":"Katana-Type","Cache-Control":"no-cache","Accept-Encoding":"identity"}});
    if (response.status===200) return response;
    await response.body?.cancel();
    const next=response.headers.get("location");
    if (response.status<300 || response.status>=400 || !next) break;
    url=new URL(next,url);
  }
  throw new Error("Release unavailable");
}

async function checkRelease(current,signal,request=github) {
  const response=await request("latest/download/update.json",signal);
  const parts=[];
  let size=0;
  for await (const chunk of response.body) {
    if ((size+=chunk.length)>4096) throw new Error("Oversized metadata");
    parts.push(chunk);
  }
  return readRelease(JSON.parse(Buffer.concat(parts).toString("utf8")),current);
}

async function downloadRelease(release,file,signal,progress,request=github,opened=()=>{}) {
  const response=await request("download/v"+release.version+"/KatanaType.exe",signal);
  const hash=crypto.createHash("sha256");
  let received=0,last=-1,created=false;
  const output=fs.createWriteStream(file,{flags:"wx"});
  output.once("open",()=>{created=true;opened(file);});
  try {
    await pipeline(response.body,new Transform({
      transform(chunk,encoding,next) {
        received+=chunk.length;
        if (received>release.size) return next(new Error("Oversized executable"));
        hash.update(chunk);
        const percent=Math.floor(100*received/release.size);
        if (percent!==last) progress(last=percent);
        next(null,chunk);
      }
    }),output,{signal});
    if (received!==release.size || hash.digest("hex")!==release.sha256)
      throw new Error("Download integrity check failed");
  } catch (e) {
    if (created) await fs.promises.unlink(file).catch(()=>{});
    throw e;
  }
}

// Wait for the helper to confirm it has opened the portable launcher
// and verified the downloaded file before closing the game.
function launchHelper(helper,pid,target,file,digest) {
  return new Promise((resolve,reject)=>{
    const child=spawn(helper,[String(pid),target,file,digest],{
      cwd:path.dirname(target),detached:true,windowsHide:true,stdio:["ignore","pipe","ignore"]
    });
    const timer=setTimeout(()=>{child.kill();fail();},30000);
    function fail() {
      clearTimeout(timer);
      reject(new Error("Could not start update helper"));
    }
    child.once("error",fail);
    child.once("exit",fail);
    child.stdout.once("data",chunk=>{
      if (chunk[0]!==1) return fail();
      clearTimeout(timer);
      child.removeListener("exit",fail);
      child.stdout.destroy();
      child.unref();
      resolve();
    });
  });
}

function installUpdates(win,selfTest) {
  const {app,ipcMain,shell}=require("electron");
  const page=win.webContents;
  const target=process.env.PORTABLE_EXECUTABLE_FILE;
  const mac=process.platform==="darwin" && app.isPackaged && !selfTest;
  const portable=!!(process.platform==="win32" && app.isPackaged && target && path.isAbsolute(target) &&
    path.extname(target).toLowerCase()===".exe" && !selfTest);
  const current=app.getVersion();
  let state={current,portable,mac,phase:"idle"},job,release,staged,partial;
  function show(phase,extra={}) {
    state={current,portable,mac,phase,version:release?.version,size:release?.size,notes:release?.notes,...extra};
    if (!page.isDestroyed()) page.send("update:state",state);
  }
  function discard() {
    job?.abort();
    for (const file of [partial,staged]) {
      if (file) try { fs.unlinkSync(file); } catch { /* The download may have already cleaned up. */ }
    }
    staged=partial=null;
  }
  app.once("before-quit",discard);
  page.on("render-process-gone",discard);
  ipcMain.handle("update:action",async(event,action)=>{
    if (event.sender!==page || event.senderFrame!==page.mainFrame) return;
    if (action==="state") return state;
    if (mac && action==="releases" && release && state.phase==="available") {
      try { await shell.openExternal(releases+"tag/v"+release.version); }
      catch { show("error",{message:"Не удалось открыть страницу выпуска на GitHub."}); }
      return;
    }
    if (!portable && !(mac && action==="check")) return;
    if (action==="cancel" && state.phase==="downloading") { job?.abort(); return; }
    if (job || state.phase==="installing") return;
    const controller=job=new AbortController();
    try {
      if (action==="check" && !staged) {
        release=null;
        show("checking");
        release=await checkRelease(current,AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]));
        show(release?"available":"current");
      } else if (action==="download" && release && !staged) {
        show("downloading",{percent:0});
        const file=path.join(path.dirname(target),".katana-"+crypto.randomUUID()+".tmp");
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30*60*1000)]);
        try {
          await downloadRelease(release,file,signal,percent=>show("downloading",{percent}),github,
            opened=>{partial=opened;});
        } finally { partial=null; }
        staged=file;
        show("ready");
      } else if (action==="install" && staged && state.phase==="ready") {
        show("installing");
        // The portable launcher removes its extraction directory on exit.
        // Keep a small, replaceable helper in the game's own profile.
        const helper=path.join(app.getPath("userData"),"KatanaApply.exe");
        const copy=helper+"."+crypto.randomUUID();
        try {
          await fs.promises.copyFile(path.join(process.resourcesPath,"KatanaApply.exe"),copy,fs.constants.COPYFILE_EXCL);
          await fs.promises.rename(copy,helper);
        } finally { await fs.promises.unlink(copy).catch(()=>{}); }
        await launchHelper(helper,process.ppid,target,staged,release.sha256);
        staged=null;
        app.quit();
      }
    } catch (e) {
      if (controller.signal.aborted) show("available");
      else if (action==="check") show("error",{message:"Не удалось проверить версию. Проверьте подключение к GitHub."});
      else {
        discard();
        show("available",{message:e.code==="ENOSPC" ? "Недостаточно места на диске." :
          ["EPERM","EACCES","EROFS"].includes(e.code) ? "Перенесите EXE в папку с правом записи и запустите снова." :
          "Не удалось получить или проверить обновление. Текущая версия сохранена."});
      }
    } finally { job=null; }
  });
}

module.exports={installUpdates,readRelease,checkRelease,downloadRelease,launchHelper};

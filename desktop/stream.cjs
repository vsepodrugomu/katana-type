"use strict";

const {WebContentsView,ipcMain,session}=require("electron");
const path=require("node:path");
const {trackLink,resolveSoundCloud,linkMetadata}=require("../links.js");
const {readSong}=require("./genius.cjs");

// Keep remote pages away from the game's preload, files, storage and permissions.
function installStream(win) {
  const page=win.webContents;
  const trusted=e=>e.sender===page && e.senderFrame===page.mainFrame;
  ipcMain.handle("stream:resolve",(event,href)=>trusted(event) ? resolveSoundCloud(href).catch(()=>null) : null);
  ipcMain.handle("stream:metadata",(event,href)=>trusted(event) ?
    linkMetadata(href,(url,options)=>page.session.fetch(url,options)).catch(()=>null) : null);
  let active,sequence=0;
  // Electron checks tab audio permission on the source session. Authorize
  // only our local renderer, once, for an audio-only request on this player.
  let grant;
  function restrictCapture(storage) {
    storage.setPermissionRequestHandler((source,permission,reply,details)=>{
      const allowed=permission==="display-capture" && grant?.source===source &&
        !page.isDestroyed() && details.isMainFrame && details.securityOrigin==="file:///" &&
        details.requestingUrl===source.getURL() &&
        details.mediaTypes?.length===1 && details.mediaTypes[0]==="audio" && grant.until>Date.now();
      if (allowed) grant=null;
      reply(!!allowed);
    });
  }
  restrictCapture(page.session);
  ipcMain.handle("stream:audio", (event,id)=>{
    if (!trusted(event)) return "";
    const source=id==="widget" ? page : active?.id===id && active.view.webContents;
    if (!source || source.isDestroyed()) return "";
    const token=source.getMediaSourceId(page);
    grant={source,until:Date.now()+5000};
    return token;
  });
  // Read only the ID3 header and its bounded tag. Stop before audio frames,
  // even when a server ignores the range request.
  let readingTag;
  page.on("destroyed",()=>readingTag?.abort());
  page.on("render-process-gone",()=>readingTag?.abort());
  ipcMain.handle("stream:tag",async(event,href)=>{
    if (!trusted(event) || trackLink(href)?.service!=="MP3") return null;
    readingTag?.abort();
    const job=readingTag=new AbortController();
    const limit=12*1024*1024;
    try {
      const response=await session.fromPartition("direct-audio").fetch(href,{
        credentials:"omit",redirect:"error",cache:"no-store",headers:{Range:"bytes=0-"+(limit-1)},
        signal:AbortSignal.any([job.signal,AbortSignal.timeout(10000)])
      });
      if (!response.ok || !response.body) return null;
      let header=Buffer.alloc(10),size=0;
      for await (const chunk of response.body) {
        const part=Buffer.from(chunk.buffer,chunk.byteOffset,chunk.byteLength);
        part.copy(header,size);
        if (header.length===10 && size+part.length>=10) {
          if (header.toString("ascii",0,3)!=="ID3" || header.subarray(6).some(b=>b>=128)) return null;
          const n=10+header.subarray(6).reduce((a,b)=>a*128+b,0);
          if (n>limit || n<=10) return null;
          const tag=Buffer.alloc(n);
          header.copy(tag);
          part.copy(tag,10,10-size);
          header=tag;
        }
        size+=part.length;
        if (size>=header.length) return require("../mp3.js").read(new Blob([header]));
      }
      return null;
    } catch { return null; }
    finally { job.abort(); if (readingTag===job) readingTag=null; }
  });
  let download;
  const cancelDownload=()=>download?.abort();
  page.on("destroyed",cancelDownload);
  page.on("render-process-gone",cancelDownload);
  ipcMain.on("vocal:cancel",event=>{ if (trusted(event)) cancelDownload(); });
  ipcMain.handle("stream:mp3",async(event,href)=>{
    if (!trusted(event) || trackLink(href)?.service!=="MP3") return null;
    cancelDownload();
    const job=download=new AbortController();
    const deadline=setTimeout(()=>job.abort(),30000);
    const limit=128*1024*1024;
    try {
      const response=await session.fromPartition("direct-audio").fetch(href,{
        credentials:"omit",redirect:"error",cache:"no-store",signal:job.signal
      });
      if (!response.ok || Number(response.headers.get("content-length"))>limit ||
          !/^(audio\/|application\/octet-stream)/i.test(response.headers.get("content-type")||"")) return null;
      const parts=[];
      let size=0;
      for await (const chunk of response.body) {
        size+=chunk.byteLength;
        if (size>limit || job.signal.aborted) return null;
        parts.push(chunk);
      }
      const bytes=Buffer.concat(parts,size);
      return bytes.toString("ascii",0,3)==="ID3" || (bytes[0]===255 && (bytes[1]&224)===224) ? bytes : null;
    } catch { return null; }
    finally {
      clearTimeout(deadline);
      job.abort();
      if (download===job) download=null;
    }
  });
  function close() {
    if (!active) return;
    const {view}=active;
    clearTimeout(active.retry);
    active=null;
    if (!win.isDestroyed()) win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }
  let reader;
  function closeReader() {
    if (!reader) return;
    const view=reader;
    reader=null;
    if (!win.isDestroyed()) win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }
  page.on("destroyed",()=>{closeReader();close();});
  page.on("render-process-gone",()=>{closeReader();close();});
  ipcMain.handle("genius:search",async (event,query)=>{
    if (!trusted(event) || !query || typeof query.interactive!=="boolean" ||
        ![query.artist,query.title].every(s=>typeof s==="string" && s.length<=160) ||
        !(query.artist.trim() || query.title.trim())) return "";
    closeReader();
    const storage=session.fromPartition("lyrics-reader");
    storage.setPermissionRequestHandler((_contents,_permission,answer)=>answer(false));
    storage.setPermissionCheckHandler(()=>false);
    if (!storage.listenerCount("will-download")) storage.on("will-download",e=>e.preventDefault());
    const view=reader=new WebContentsView({webPreferences:{
      session:storage,nodeIntegration:false,contextIsolation:true,sandbox:true,
      webSecurity:true,disableDialogs:true,devTools:false,backgroundThrottling:false
    }});
    const wc=view.webContents;
    wc.setWindowOpenHandler(()=>({action:"deny"}));
    wc.setAudioMuted(true);
    const guard=e=>{
      if (e.isMainFrame!==false && !/^https:\/\/(www\.)?genius\.com\//i.test(e.url)) e.preventDefault();
    };
    wc.on("will-navigate",guard);
    wc.on("will-redirect",guard);
    win.contentView.addChildView(view);
    view.setVisible(false);
    try {
      return await readSong(wc,query,()=>reader===view && !wc.isDestroyed());
    } catch { return ""; }
    finally { if (reader===view) closeReader(); }
  });
  ipcMain.on("genius:close",event=>{ if (trusted(event)) closeReader(); });
  ipcMain.handle("stream:load",(event,raw)=>{
    if (!trusted(event)) return false;
    const link=trackLink(raw);
    if (!link || !["VK Музыка","Яндекс Музыка"].includes(link.service)) return false;
    close();
    const id=++sequence;
    const vk=link.service==="VK Музыка";
    const storage=session.fromPartition(vk?"vk-player":"ya-player");
    restrictCapture(storage);
    storage.setPermissionCheckHandler(()=>false);
    if (!storage.listenerCount("will-download"))
      storage.on("will-download",e=>e.preventDefault());
    const view=new WebContentsView({webPreferences:{
      session:storage,preload:path.join(__dirname,"web-player.cjs"),
      nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,
      disableDialogs:true,backgroundThrottling:false,devTools:false
    }});
    const wc=view.webContents;
    active={view,id,volume:1};
    win.contentView.addChildView(view);
    view.setVisible(false);
    wc.setWindowOpenHandler(()=>({action:"deny"}));
    function navigate(event,href) {
      const url=new URL(event.url || href);
      const allowed=vk ? /^(?:(?:m|www|id|login)\.)?vk\.(ru|com)$/ :
        /^(music|passport|id)\.yandex\.(ru|com|kz|by|uz|net)$/;
      if (url.protocol!=="https:" || url.port || !allowed.test(url.hostname)) event.preventDefault();
    }
    wc.on("will-navigate",navigate);
    wc.on("will-redirect",(e,url,inPlace,main)=>{ if (e.isMainFrame ?? main) navigate(e,url); });
    wc.on("dom-ready",()=>{
      if (active?.id===id) wc.send("web:command","volume",active.volume);
    });
    const fail=()=>{
      if (active?.id===id && !page.isDestroyed()) page.send("stream:state",id,{error:true});
    };
    wc.on("render-process-gone",fail);
    const url=new URL(link.href);
    const album=url.pathname.match(/^\/album\/(\d+)\/track\/(\d+)/);
    const vkAudio=url.pathname.match(/^\/(audio-?\d+_\d+(?:_[\w-]+)?)\/?$/);
    let alternative;
    if (!vk && album) {
      alternative=link.href;
      url.pathname="/iframe/album/"+album[1]+"/track/"+album[2];
      url.search="";
    } else if (vk && vkAudio) {
      const music=new URL("/music",url);
      music.searchParams.set("z",vkAudio[1]);
      alternative=music.href;
    }
    function retry() {
      if (active?.id!==id || active.ready || !alternative || page.isDestroyed()) return;
      const loaded=wc.getURL();
      if (loaded && loaded!=="about:blank" && loaded!==url.href && !loaded.startsWith("chrome-error:")) return;
      const href=alternative;
      alternative=null;
      clearTimeout(active.retry);
      page.send("stream:state",id,{message:"Пробуем открыть трек на странице сервиса…"});
      wc.loadURL(href).catch(e=>{ if (e.code!=="ERR_ABORTED") fail(); });
    }
    if (alternative) active.retry=setTimeout(retry,6500);
    wc.loadURL(url.href).catch(e=>{
      if (active?.id!==id || e.code==="ERR_ABORTED") return;
      if (alternative) retry(); else fail();
    });
    return id;
  });
  ipcMain.on("stream:bounds",(event,id,box)=>{
    if (!trusted(event)) return;
    const view=id==="genius" ? reader : active?.id===id && active?.view;
    if (!view) return;
    if (!box) return view.setVisible(false);
    const zoom=page.getZoomFactor();
    const [x,y,width,height]=[box.x,box.y,box.width,box.height].map(v=>Math.round(v*zoom));
    const [w,h]=win.getContentSize();
    if (![x,y,width,height].every(Number.isInteger) || x<0 || y<0 ||
        width<80 || height<60 || x+width>w+1 || y+height>h+1) return view.setVisible(false);
    view.setBounds({x,y,width,height});
    view.setVisible(true);
  });
  ipcMain.on("stream:command",(event,id,action,value)=>{
    if (!trusted(event) || !active || active.id!==id) return;
    if (action==="dispose") return close();
    if (action==="volume") {
      if (!Number.isFinite(value) || value<0 || value>1) return;
      active.volume=value;
    }
    if (["play","pause","seek","volume"].includes(action))
      active.view.webContents.send("web:command",action,Number(value));
  });
  ipcMain.on("web:state",(event,state)=>{
    if (!active || active.view.webContents!==event.sender || event.senderFrame!==event.sender.mainFrame) return;
    if (state?.duration>0) {
      active.ready=true;
      clearTimeout(active.retry);
    }
    page.send("stream:state",active.id,state);
  });
}

module.exports={installStream};

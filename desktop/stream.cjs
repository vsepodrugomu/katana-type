"use strict";

const {WebContentsView,ipcMain,session}=require("electron");
const path=require("node:path");
const {trackLink}=require("../links.js");

// Keep remote pages away from the game's preload, files, storage and permissions.
function installStream(win) {
  const page=win.webContents;
  const trusted=e=>e.sender===page && e.senderFrame===page.mainFrame;
  let active,sequence=0;
  function close() {
    if (!active) return;
    const {view}=active;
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
    if (!trusted(event) || typeof query!=="string" || !query.trim() || query.length>350) return false;
    closeReader();
    const storage=session.fromPartition("lyrics-reader");
    storage.setPermissionRequestHandler((_contents,_permission,answer)=>answer(false));
    storage.setPermissionCheckHandler(()=>false);
    if (!storage.listenerCount("will-download")) storage.on("will-download",e=>e.preventDefault());
    const view=reader=new WebContentsView({webPreferences:{
      session:storage,nodeIntegration:false,contextIsolation:true,sandbox:true,
      webSecurity:true,disableDialogs:true,devTools:false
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
      await wc.loadURL("https://genius.com/search?"+new URLSearchParams({q:query}));
      return reader===view;
    } catch { return false; }
  });
  ipcMain.handle("genius:selection",async event=>{
    if (!trusted(event) || !reader) return "";
    try {
      return await reader.webContents.executeJavaScriptInIsolatedWorld(32,[
        {code:"String(window.getSelection()).slice(0,150000)"}
      ]);
    } catch { return ""; }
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
    storage.setPermissionRequestHandler((_contents,_permission,answer)=>answer(false));
    storage.setPermissionCheckHandler(()=>false);
    if (!storage.listenerCount("will-download"))
      storage.on("will-download",e=>e.preventDefault());
    const view=new WebContentsView({webPreferences:{
      session:storage,preload:path.join(__dirname,"web-player.cjs"),
      nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,
      disableDialogs:true,backgroundThrottling:false,devTools:false
    }});
    const wc=view.webContents;
    active={view,id};
    win.contentView.addChildView(view);
    view.setVisible(false);
    wc.setWindowOpenHandler(()=>({action:"deny"}));
    function navigate(event,href) {
      const url=new URL(href);
      const allowed=vk ? /^(?:(?:m|www|id|login)\.)?vk\.(ru|com)$/ :
        /^(music|passport|id)\.yandex\.(ru|com|kz|by|uz|net)$/;
      if (url.protocol!=="https:" || url.port || !allowed.test(url.hostname)) event.preventDefault();
    }
    wc.on("will-navigate",navigate);
    wc.on("will-redirect",(e,url,inPlace,main)=>{ if (main) navigate(e,url); });
    const fail=()=>{
      if (active?.id===id && !page.isDestroyed()) page.send("stream:state",id,{error:true});
    };
    wc.on("render-process-gone",fail);
    const url=new URL(link.href);
    const album=url.pathname.match(/^\/album\/(\d+)\/track\/(\d+)/);
    if (!vk && album) {
      url.pathname="/iframe/album/"+album[1]+"/track/"+album[2];
      url.search="";
    }
    wc.loadURL(url.href).catch(()=>{
      if (active?.id!==id) return;
      if (!vk && album) wc.loadURL(link.href).catch(fail);
      else fail();
    });
    return id;
  });
  ipcMain.on("stream:bounds",(event,id,box)=>{
    if (!trusted(event)) return;
    const view=id==="genius" ? reader : active?.id===id && active?.view;
    if (!view) return;
    if (!box) return view.setVisible(false);
    const {x,y,width,height}=box;
    const [w,h]=win.getContentSize();
    if (![x,y,width,height].every(Number.isInteger) || x<0 || y<0 ||
        width<80 || height<60 || x+width>w+1 || y+height>h+1) return view.setVisible(false);
    view.setBounds({x,y,width,height});
    view.setVisible(true);
  });
  ipcMain.on("stream:command",(event,id,action,value)=>{
    if (!trusted(event) || !active || active.id!==id) return;
    if (action==="dispose") return close();
    if (["play","pause","seek"].includes(action))
      active.view.webContents.send("web:command",action,Number(value));
  });
  ipcMain.on("web:state",(event,state)=>{
    if (!active || active.view.webContents!==event.sender || event.senderFrame!==event.sender.mainFrame) return;
    page.send("stream:state",active.id,state);
  });
}

module.exports={installStream};

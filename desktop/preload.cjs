"use strict";
const {contextBridge, ipcRenderer} = require("electron");

contextBridge.exposeInMainWorld("cloudAccount",{
  action:(name,payload)=>ipcRenderer.invoke("cloud:action",name,payload)
});

contextBridge.exposeInMainWorld("gameUpdates",{
  action:name=>ipcRenderer.invoke("update:action",name),
  listen:callback=>{ ipcRenderer.on("update:state",(_,state)=>callback(state)); }
});

contextBridge.exposeInMainWorld("gameDisplay",{
  fullScreen: full=>ipcRenderer.send("display:full",full),
  listen: callback=>{
    ipcRenderer.on("display:state",(_,state)=>callback(state));
    ipcRenderer.send("display:refresh");
  }
});

contextBridge.exposeInMainWorld("streamView", {
  chooseMP3: () => ipcRenderer.invoke("song:choose"),
  metadata: href => ipcRenderer.invoke("stream:metadata",href),
  trackTag: href => ipcRenderer.invoke("stream:tag",href),
  youtube:true,
  resolveSoundCloud: url => ipcRenderer.invoke("stream:resolve",url),
  searchGenius: query => ipcRenderer.invoke("genius:search",query),
  closeGenius: () => ipcRenderer.send("genius:close"),
  load: url => ipcRenderer.invoke("stream:load",url),
  bounds: (id,box) => ipcRenderer.send("stream:bounds",id,box),
  command: (id,action,value) => ipcRenderer.send("stream:command",id,action,value),
  listen: callback => {
    const fn=(_,id,state)=>callback(id,state);
    ipcRenderer.on("stream:state",fn);
    return ()=>{ ipcRenderer.removeListener("stream:state",fn); };
  }
});

contextBridge.exposeInMainWorld("vocal", {
  playerAudio: id => ipcRenderer.invoke("stream:audio",id),
  directMP3: href => ipcRenderer.invoke("stream:mp3",href),
  recognize: (bytes,language,fast,leadMs=0) => ipcRenderer.invoke("vocal:start",bytes,language,fast===true,leadMs),
  cancel: () => ipcRenderer.send("vocal:cancel"),
  progress: listener => { ipcRenderer.on("vocal:progress", (_event,n) => listener(n)); }
});

"use strict";
const {contextBridge, ipcRenderer} = require("electron");

contextBridge.exposeInMainWorld("streamView", {
  searchGenius: query => ipcRenderer.invoke("genius:search",query),
  selection: () => ipcRenderer.invoke("genius:selection"),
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
  recognize: (bytes,language) => ipcRenderer.invoke("vocal:start",bytes,language),
  cancel: () => ipcRenderer.send("vocal:cancel"),
  progress: listener => { ipcRenderer.on("vocal:progress", (_event,n) => listener(n)); }
});

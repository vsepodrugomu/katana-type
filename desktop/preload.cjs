"use strict";
const {contextBridge, ipcRenderer} = require("electron");

contextBridge.exposeInMainWorld("mediaBridge", {
  open: url => ipcRenderer.invoke("media:open",url),
  attach: () => ipcRenderer.invoke("media:attach"),
  control: (id,command) => ipcRenderer.invoke("media:control",id,command),
  disconnect: id => ipcRenderer.send("media:disconnect",id)
});

contextBridge.exposeInMainWorld("vocal", {
  recognize: (bytes,language) => ipcRenderer.invoke("vocal:start",bytes,language),
  cancel: () => ipcRenderer.send("vocal:cancel"),
  progress: listener => { ipcRenderer.on("vocal:progress", (_event,n) => listener(n)); }
});

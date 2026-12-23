"use strict";

const {ipcMain,screen}=require("electron");

function installDisplay(win) {
  const page=win.webContents;
  const trusted=e=>e.sender===page && e.senderFrame===page.mainFrame;
  function resize() {
    if (win.isDestroyed() || win.isMinimized() || page.isDestroyed()) return;
    const [width,height]=win.getContentSize();
    const display=screen.getDisplayMatching(win.getBounds());
    // Electron already applies Windows DPI. Only enlarge the logical layout
    // on large desktops, leaving text and vector graphics at native density.
    const factor=Math.max(1,Math.min(width/1760,height/960));
    if (Math.abs(page.getZoomFactor()-factor)>.001) page.setZoomFactor(factor);
    page.send("display:state",{full:win.isFullScreen(),
      width:Math.round(width*display.scaleFactor),height:Math.round(height*display.scaleFactor)});
  }
  for (const event of ["resize","move","enter-full-screen","leave-full-screen","restore"]) win.on(event,resize);
  screen.on("display-metrics-changed",resize);
  win.once("closed",()=>screen.removeListener("display-metrics-changed",resize));
  ipcMain.on("display:refresh",e=>{ if (trusted(e)) resize(); });
  ipcMain.on("display:full",(e,full)=>{
    if (trusted(e) && typeof full==="boolean") win.setFullScreen(full);
  });
  page.on("before-input-event",(event,input)=>{
    if (input.type==="keyDown" && input.key==="F11" && !input.isAutoRepeat) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
}

module.exports={installDisplay};

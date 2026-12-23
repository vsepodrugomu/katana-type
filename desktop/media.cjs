"use strict";

const {spawn}=require("node:child_process");
const {createInterface}=require("node:readline");
const {trackLink}=require("../links.js");

function installMediaControls(page,filename,ipcMain,shell) {
  let active, serial=0;
  function close(session) {
    if (!session || active!==session) return;
    active=null;
    session.pending?.(null);
    session.process.kill();
  }
  function query(session,command) {
    if (session.pending) return Promise.resolve(null);
    return new Promise(resolve=>{
      const timer=setTimeout(()=>close(session),5000);
      session.pending=data=>{
        session.pending=null;
        clearTimeout(timer);
        resolve(data);
      };
      if (command) session.process.stdin.write(command+"\n");
    });
  }
  const trusted=e=>e.sender===page && e.senderFrame===page.mainFrame;
  ipcMain.handle("media:open",async (event,raw)=>{
    const link=trackLink(raw);
    if (!trusted(event) || !link) return false;
    try { await shell.openExternal(link.href); return true; }
    catch { return false; }
  });
  ipcMain.handle("media:attach",async event=>{
    if (!trusted(event)) return null;
    close(active);
    const child=spawn(filename,[],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
    const session=active={id:++serial,process:child};
    child.once("error",()=>close(session));
    child.once("close",()=>close(session));
    child.stdin.on("error",()=>close(session));
    createInterface({input:child.stdout}).on("line",line=>{
      try {
        const data=JSON.parse(line);
        if (!data.title || !Number.isFinite(data.duration) || !Number.isFinite(data.position))
          return close(session);
        session.pending?.({...data,id:session.id});
      } catch { close(session); }
    });
    return query(session);
  });
  ipcMain.handle("media:control",(event,id,command)=>{
    if (!trusted(event) || !active || active.id!==id || typeof command!=="string" ||
        !/^(read|play|pause|seek [0-9]{1,9})$/.test(command)) return null;
    return query(active,command);
  });
  ipcMain.on("media:disconnect",(event,id)=>{
    if (trusted(event) && active?.id===id) close(active);
  });
  page.on("destroyed",()=>close(active));
  page.on("render-process-gone",()=>close(active));
}

module.exports={installMediaControls};

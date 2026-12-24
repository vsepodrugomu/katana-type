"use strict";

const fs=require("node:fs/promises");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {CloudError,clientConfig,login,token,driveFiles}=require("./google.cjs");
const {clean,decide,same}=require("../cloud-data.js");

async function atomic(file,bytes) {
  const temp=file+"."+randomUUID();
  await fs.writeFile(temp,bytes,{mode:0o600});
  try { await fs.rename(temp,file); }
  finally { await fs.rm(temp,{force:true}); }
}

async function readClient(file) {
  try {
    if ((await fs.stat(file)).size>32768) throw Error();
    return clientConfig(JSON.parse(await fs.readFile(file,"utf8")));
  } catch (e) {
    if (e.code==="ENOENT") return null;
    throw new CloudError("Выберите корректный JSON клиента типа Desktop app из Google Cloud.");
  }
}

async function sync(files,account,local,choice,expected) {
  local=clean(local);
  if (account.player.toLowerCase()!==local.name.toLowerCase())
    throw new CloudError("Выберите профиль "+account.player+".");
  const remote=await files.read();
  let action=decide(local,remote.data,account.base);
  const review={action,remote:remote.data,modified:remote.file?.modifiedTime};
  if (choice) {
    if (!same(local,expected?.local) || !same(remote.data,expected?.remote))
      throw new CloudError("Прогресс изменился. Нажмите «Сверить», чтобы сравнить ещё раз.");
    if (choice==="push" || (choice==="pull" && remote.data)) action=choice;
  }
  if (action==="choose" || action==="missing") return review;
  if (action==="push") await files.write(remote,local);
  return {action,data:action==="pull" ? remote.data : local};
}

function installCloud(win,check=false) {
  const {app,safeStorage,ipcMain,dialog,shell}=require("electron");
  const root=app.getPath("userData");
  const userFile=path.join(root,"google-session.bin");
  const configFile=path.join(root,"google-desktop.json");
  const bundled=path.join(__dirname,"google-client.json");
  let customizable=false,client,account,busy=false,controller,pending,access;
  const status=()=>({configured:!!client,customizable,email:account?.email,player:account?.player,last:account?.last});
  async function persist(value) {
    const bytes=await safeStorage.encryptStringAsync(JSON.stringify(value));
    await atomic(userFile,bytes);
    account=value;
  }
  async function initialize() {
    client=check ? null : await readClient(bundled);
    customizable=!client && !check;
    if (customizable) client=await readClient(configFile);
    if (!client) return;
    try {
      const session=await safeStorage.decryptStringAsync(await fs.readFile(userFile));
      const saved=JSON.parse(session.result);
      if (saved.clientId!==client.client_id) return;
      if (saved.base) saved.base=clean(saved.base);
      account=saved;
      if (session.shouldReEncrypt) await persist(saved);
    } catch (e) {
      if (e.code!=="ENOENT") throw new CloudError("Не удалось открыть сохранённый сеанс. Войдите заново.");
    }
  }
  function stop() { controller?.abort(); }
  win.once("closed",stop);
  async function dispatch(action,payload) {
    if (action==="status") {
      if (client===undefined) await initialize();
    } else if (action==="configure" && customizable && !account) {
      const result=await dialog.showOpenDialog(win,{title:"OAuth-клиент Google для Katana Type",
        properties:["openFile"],filters:[{name:"Desktop app",extensions:["json"]}]});
      if (!result.canceled) {
        const config=await readClient(result.filePaths[0]);
        if (!config) throw new CloudError("Файл не найден.");
        await atomic(configFile,JSON.stringify({installed:config}));
        client=config;
      }
    } else if (action==="login" && client && !account) {
      const {name}=clean(payload);
      if (!await safeStorage.isAsyncEncryptionAvailable())
        throw new CloudError("Защищённое хранилище Windows недоступно.");
      controller=new AbortController();
      const session=await login(client,url=>shell.openExternal(url),controller.signal);
      controller.signal.throwIfAborted();
      await persist({...session,player:name});
      if (!win.isDestroyed()) win.focus();
    } else if (action==="logout") {
      await fs.rm(userFile,{force:true});
      account=access=pending=null;
    } else if (action==="sync" && account) {
      pending=null;
      if (!access || Date.now()>=access.expires) {
        const grant=await token(client,{grant_type:"refresh_token",refresh_token:account.refresh});
        if (grant.refresh_token) await persist({...account,refresh:grant.refresh_token});
        access={value:grant.access_token,expires:Date.now()+1000*(grant.expires_in-60)};
      }
      const result=await sync(driveFiles(access.value),account,payload.local,payload.choice,payload.expected);
      if (result.action==="pull") pending=result.data;
      else if (result.data) await persist({...account,base:result.data,last:Date.now()});
      return {status:status(),result};
    } else if (action==="accept" && account && pending && same(pending,clean(payload))) {
      await persist({...account,base:pending,player:pending.name,last:Date.now()});
      pending=null;
    } else throw new CloudError("Проверьте подключение Google.");
    return {status:status()};
  }
  ipcMain.handle("cloud:action",async(event,action,payload)=>{
    if (event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame) return null;
    if (action==="cancel") { stop(); return {}; }
    if (busy) return {error:"Дождитесь завершения операции."};
    busy=true;
    try { return await dispatch(action,payload); }
    catch (error) {
      access=null;
      return {status:status(),error:error instanceof CloudError ? error.message :
        "Не удалось синхронизировать. Проверьте сеть и доступ к хранилищу Windows."};
    } finally { busy=false; controller=null; }
  });
}

module.exports={installCloud,sync};

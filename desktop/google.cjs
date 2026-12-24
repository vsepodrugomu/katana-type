"use strict";

const http=require("node:http");
const {randomBytes,createHash}=require("node:crypto");
const {clean}=require("../cloud-data.js");

const scope="https://www.googleapis.com/auth/drive.appdata";
const fileName="katana-profile-v1.json";
const limit=512*1024;
const drive="https://www.googleapis.com/drive/v3/files";
const upload="https://www.googleapis.com/upload/drive/v3/files";

class CloudError extends Error {}
function clientConfig(data) {
  const {client_id,client_secret}=data?.installed || {};
  if (typeof client_id!=="string" || !/^[a-z0-9-]{5,200}\.apps\.googleusercontent\.com$/.test(client_id) ||
      typeof client_secret!=="string" || !/^[a-zA-Z0-9_-]{8,256}$/.test(client_secret))
    throw new CloudError("Выберите JSON клиента Google типа Desktop app.");
  return {client_id,client_secret};
}

// Only a loopback socket is open while the system browser is requesting consent.
async function authorize(client,openBrowser,signal,timeout=150000) {
  const verifier=randomBytes(48).toString("base64url");
  const challenge=createHash("sha256").update(verifier).digest("base64url");
  const state=randomBytes(32).toString("base64url");
  const server=http.createServer({maxHeaderSize:16384});
  const result=await new Promise((resolve,reject)=>{
    let done=false;
    const finish=(error,value)=>{
      if (done) return;
      done=true;
      clearTimeout(timer);
      signal.removeEventListener("abort",cancel);
      server.close();
      server.closeAllConnections();
      if (error) reject(error);
      else resolve(value);
    };
    const cancel=()=>finish(new CloudError("Вход отменён."));
    const timer=setTimeout(()=>finish(new CloudError("Время для входа истекло. Попробуйте ещё раз.")),timeout);
    if (signal.aborted) return cancel();
    signal.addEventListener("abort",cancel,{once:true});
    server.on("error",()=>finish(new CloudError("Не удалось открыть локальный порт для входа.")));
    server.listen(0,"127.0.0.1",()=>{
      const host="127.0.0.1:"+server.address().port;
      const redirect_uri="http://"+host+"/";
      server.on("request",(req,res)=>{
        const headers={"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store",
          "Content-Security-Policy":"default-src 'none'","Referrer-Policy":"no-referrer",Connection:"close"};
        let url;
        try { url=new URL(req.url,redirect_uri); } catch { /* reject below */ }
        if (req.method!=="GET" || req.headers.host!==host || url?.origin!=="http://"+host ||
            url.pathname!=="/" || url.searchParams.get("state")!==state) {
          res.writeHead(400,headers).end("Invalid request");
          return;
        }
        const code=url.searchParams.get("code");
        res.writeHead(200,headers).end(code ? "Вернитесь в Katana Type для завершения входа. Эту вкладку можно закрыть." :
          "Вход отменён. Вернитесь в Katana Type.",()=>finish(code ? null : new CloudError("Вход отменён."),
          {code,redirect_uri,code_verifier:verifier}));
      });
      const query=new URLSearchParams({client_id:client.client_id,redirect_uri,response_type:"code",
        scope:"openid email "+scope,access_type:"offline",prompt:"consent select_account",state,
        code_challenge:challenge,code_challenge_method:"S256"});
      Promise.resolve().then(()=>openBrowser("https://accounts.google.com/o/oauth2/v2/auth?"+query))
        .catch(()=>finish(new CloudError("Не удалось открыть браузер.")));
    });
  });
  return result;
}

async function request(url,options={}) {
  const response=await fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(20000)});
  if (!response.ok) {
    const info=await response.json().catch(()=>({}));
    if (response.status===401 || info.error==="invalid_grant")
      throw new CloudError("Сеанс Google истёк. Выйдите и войдите снова.");
    if (response.status===403) throw new CloudError("Нет доступа к Диску. Проверьте разрешение и Google Drive API.");
    if (response.status===412 || response.status===404) throw changed();
    if (info.error==="invalid_client") throw new CloudError("Google отклонил настройки клиента.");
    throw new CloudError("Ошибка Google ("+response.status+"). Повторите попытку позже.");
  }
  return response;
}
async function token(client,params) {
  const response=await request("https://oauth2.googleapis.com/token",{
    method:"POST",body:new URLSearchParams({...client,...params})
  });
  const result=await response.json();
  if (!result.access_token || (result.scope && !result.scope.split(" ").includes(scope)))
    throw new CloudError("Разрешите сохранение данных игры на Google Диске.");
  return result;
}

async function login(client,openBrowser,signal) {
  const auth=await authorize(client,openBrowser,signal);
  const grant=await token(client,{...auth,grant_type:"authorization_code"});
  const info=await (await request("https://openidconnect.googleapis.com/v1/userinfo",{
    headers:{Authorization:"Bearer "+grant.access_token}
  })).json();
  if (!grant.refresh_token || !info.sub || !info.email || !info.email_verified)
    throw new CloudError("Не удалось подтвердить аккаунт Google. Повторите вход.");
  return {clientId:client.client_id,email:info.email,refresh:grant.refresh_token,base:null,last:0};
}

const changed=()=>new CloudError("Сохранение на Диске изменилось. Нажмите «Сверить», чтобы проверить его заново.");

function driveFiles(access) {
  const headers={Authorization:"Bearer "+access};
  async function latest() {
    const query=new URLSearchParams({spaces:"appDataFolder",q:"name = '"+fileName+"' and trashed = false",
      orderBy:"modifiedTime desc",fields:"nextPageToken,files(id,version,size,modifiedTime)",pageSize:"2"});
    const data=await (await request(drive+"?"+query,{headers})).json();
    if (!Array.isArray(data.files) || data.nextPageToken || data.files.length>1)
      throw new CloudError("На Диске найдено несколько копий. Автозапись остановлена.");
    const file=data.files[0];
    if (!file) return null;
    if (!/^[\w-]{1,256}$/.test(file.id) || !file.version || !(Number(file.size)<=limit))
      throw new CloudError("Не удалось проверить файл сохранения на Диске.");
    return file;
  }
  async function read() {
    const file=await latest();
    if (!file) return {data:null,file:null};
    const reply=await request(drive+"/"+file.id+"?alt=media",{headers});
    let data;
    try {
      const chunks=[];
      let size=0;
      for await (const chunk of reply.body) {
        size+=chunk.length;
        if (size>limit) throw Error();
        chunks.push(chunk);
      }
      data=clean(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    } catch { throw new CloudError("Сохранение на Диске повреждено или создано более новой версией. Запись остановлена."); }
    return {data,file,etag:reply.headers.get("etag")};
  }
  async function write(previous,data) {
    const body=JSON.stringify(clean(data));
    if (Buffer.byteLength(body)>limit) throw new CloudError("Сохранение слишком большое.");
    const current=await latest();
    if (current?.id!==previous.file?.id || current?.version!==previous.file?.version) throw changed();
    if (current) {
      const meta={"Content-Type":"application/json",...headers};
      if (previous.etag) meta["If-Match"]=previous.etag;
      await request(upload+"/"+current.id+"?uploadType=media",{method:"PATCH",headers:meta,body});
    } else {
      const boundary="kt_"+randomBytes(18).toString("hex");
      const part="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n";
      const metadata=JSON.stringify({name:fileName,parents:["appDataFolder"],mimeType:"application/json"});
      await request(upload+"?uploadType=multipart",{method:"POST",
        headers:{...headers,"Content-Type":"multipart/related; boundary="+boundary},
        body:part+metadata+"\r\n"+part+body+"\r\n--"+boundary+"--\r\n"});
    }
  }
  return {read,write};
}

module.exports={CloudError,clientConfig,authorize,login,token,driveFiles};

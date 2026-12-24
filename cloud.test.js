"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {clean,restore,snapshot,decide}=require("./cloud-data.js");
const {sync}=require("./desktop/cloud.cjs");
const {authorize,clientConfig,driveFiles,login,token}=require("./desktop/google.cjs");
const stats=require("./profile.js");
const client={client_id:"desktop-test.apps.googleusercontent.com",client_secret:"fake123456"};

function example(name="Ронин",n=1) {
  const store={boards:{"ru30-numbers":[
    {name,wpm:72,accuracy:95,cuts:38,time:1440},
    {name:"Друг",wpm:25,accuracy:80,cuts:18,time:1234}
  ]},records:{ru15:92},song:"private",player:name};
  const p=stats.profile(store,name);
  for (let i=0;i<n;i++) stats.log(p,{hits:15,duration:30000,lang:"ru",numbers:true,cuts:38},72,95,i===0,new Date(1734540000000+i));
  stats.log(p,{hits:1,song:true},0,0,false,new Date(1734626400000));
  return snapshot(store,name);
}

test("single-player format preserves streak, 30 rounds, legacy and Numbers, without songs or other players",()=>{
  const data=example("Ронин",33);
  assert.equal(data.stats.recent.length,30);
  assert.equal(data.stats.songs,1);
  assert.equal(data.stats.recent[0].numbers,true);
  assert.deepEqual(data.legacy,{});
  assert.equal(example("Игрок").legacy.ru15,92);
  assert.equal(JSON.stringify(data).includes("private"),false);
  assert.equal(JSON.stringify(data).includes("Друг"),false);
  const local={boards:{"ru30-numbers":[{name:"Друг",wpm:41}],en60:[{name:"ронин",wpm:90}]},records:{ru15:12},theme:"local"};
  restore(local,data);
  assert.deepEqual(snapshot(local,"Ронин"),data);
  assert.equal(stats.best(local,"Друг","ru",30,true),41);
  assert.equal(stats.best(local,"Игрок","ru",15),12);
  assert.equal(local.theme,"local");
  assert.equal(stats.summary(stats.profile(local,"Ронин"),30000).longest,2);
});

test("malformed saves never replace local data and extra properties are discarded",()=>{
  for (const change of [s=>s.name="../",s=>s.version++,s=>s.stats.days.x=2,s=>s.stats.recent[0].wpm=-1,
    s=>s.stats.recent[0].accuracy=101,s=>s.stats.count=null,s=>s.bests.en60={},s=>s.stats.recent.length=31]) {
    const data=example(), local={boards:{},records:{}};
    change(data);
    assert.throws(()=>restore(local,data));
    assert.deepEqual(local,{boards:{},records:{}});
  }
  assert.deepEqual(clean({...example(),password:"ignored"}),example());
});

test("sync compares against the last successful save and pauses on a conflict or removal",()=>{
  const a=example(),b=example("Ронин",2),c=example("Ронин",3);
  assert.equal(decide(a,null,null),"push");
  assert.equal(decide(a,b,null),"choose");
  assert.equal(decide(a,a,null),"equal");
  assert.equal(decide(a,b,a),"pull");
  assert.equal(decide(b,a,a),"push");
  assert.equal(decide(b,c,a),"choose");
  assert.equal(decide(b,null,a),"missing");
  assert.equal(decide(a,example("Новый"),a),"choose");
});

test("confirmation rechecks both saves and protects unrelated player",async()=>{
  const local=example(), account={player:local.name,base:null};
  let remote=example("Новый",2);
  const files={read:async()=>({data:remote}),write:async(_,data)=>{remote=data;}};
  const expected={local,remote};
  assert.equal((await sync(files,account,local)).action,"choose");
  assert.deepEqual((await sync(files,account,local,"pull",expected)).data,remote);
  await assert.rejects(sync(files,account,example("Новый")),/профиль/);
  await assert.rejects(sync(files,account,example("Ронин",3),"push",expected),/изменился/);
  const old=remote;
  remote=example("Новый",4);
  await assert.rejects(sync(files,account,local,"push",expected),/изменился/);
  remote=old;
  await sync(files,account,local,"push",expected);
  assert.deepEqual(remote,local);
});

test("only installed OAuth clients accepted, config cannot change endpoints",()=>{
  assert.throws(()=>clientConfig({web:client}));
  assert.throws(()=>clientConfig({installed:{...client,client_id:"not.google.com"}}));
  assert.deepEqual(clientConfig({installed:{...client,token_uri:"https://invalid/"}}),client);
});

test("loopback checks state, uses PKCE, closes listener and sends a code only to Google",async t=>{
  const network=fetch;
  let callback,challenge;
  const open=async url=>{
    const location=new URL(url),q=location.searchParams;
    assert.equal(location.origin,"https://accounts.google.com");
    assert.equal(q.get("scope"),"openid email https://www.googleapis.com/auth/drive.appdata");
    assert.equal(q.get("code_challenge_method"),"S256");
    challenge=q.get("code_challenge");
    callback=q.get("redirect_uri");
    assert.equal(new URL(callback).hostname,"127.0.0.1");
    assert.equal((await network(callback+"?state=wrong&code=x")).status,400);
    await network(callback+"?state="+q.get("state")+"&code=testcode");
  };
  t.mock.method(global,"fetch",async(url,params)=>{
    if (url==="https://oauth2.googleapis.com/token") {
      assert.equal(params.body.get("code"),"testcode");
      assert.equal(params.body.get("redirect_uri"),callback);
      assert.equal(crypto.createHash("sha256").update(params.body.get("code_verifier")).digest("base64url"),challenge);
      return Response.json({refresh_token:"test-refresh",access_token:"test-access"});
    }
    assert.equal(url,"https://openidconnect.googleapis.com/v1/userinfo");
    assert.equal(params.headers.Authorization,"Bearer test-access");
    return Response.json({email:"user@example.org",sub:"user",email_verified:true});
  });
  const result=await login(client,open,new AbortController().signal);
  assert.equal(result.email,"user@example.org");
  await assert.rejects(network(callback));
});

test("cancellation, timeout and expired Google authorization are recoverable",async t=>{
  const controller=new AbortController();
  await assert.rejects(authorize(client,()=>controller.abort(),controller.signal),/отменён/);
  await assert.rejects(authorize(client,()=>{},new AbortController().signal,40),/истекло/);
  t.mock.method(global,"fetch",async()=>Response.json({error:"invalid_grant"},{status:400}));
  await assert.rejects(token(client,{}),/истёк/);
});

test("Drive creates a private app data file, checks versions and refuses corrupt data",async t=>{
  let stored=null,version=0,patches=0;
  t.mock.method(global,"fetch",async(url,opts)=>{
    const u=new URL(url);
    assert.equal(opts.headers.Authorization,"Bearer test");
    assert.equal(u.origin,"https://www.googleapis.com");
    if (u.searchParams.get("uploadType")==="multipart") {
      assert.equal(opts.method,"POST");
      const lines=opts.body.split("\r\n");
      assert.deepEqual(JSON.parse(lines[3]).parents,["appDataFolder"]);
      stored=JSON.parse(lines[7]); version++;
      return Response.json({id:"test"});
    }
    if (u.searchParams.get("uploadType")==="media") {
      assert.equal(opts.method,"PATCH");
      assert.equal(opts.headers["If-Match"],"test-tag");
      patches++;
      stored=JSON.parse(opts.body);version++;
      return Response.json({id:"test"});
    }
    if (u.searchParams.get("alt")==="media") return Response.json(stored,{headers:{etag:"test-tag"}});
    assert.equal(u.searchParams.get("spaces"),"appDataFolder");
    return Response.json({files:stored ? [{id:"test",size:"3200",version:String(version)}] : []});
  });
  const files=driveFiles("test");
  const empty=await files.read();
  await files.write(empty,example());
  const first=await files.read();
  assert.deepEqual(first.data,example());
  await files.write(first,example("Ронин",2));
  await assert.rejects(files.write(first,example()),/изменилось/);
  assert.equal(patches,1);
  stored={version:2};
  await assert.rejects(files.read(),/повреждено/);
});

test("nicknames preserve profile identity, legacy records and local players",()=>{
  const data={...example("Игрок"),nickname:"Ветер_5"};
  const local={records:{},boards:{}};
  restore(local,data);
  assert.equal(local.player,"Игрок");
  assert.equal(stats.nickname(local,"Игрок"),"Ветер_5");
  assert.equal(stats.findPlayer(local,"ветер_5"),"игрок");
  assert.deepEqual(snapshot(local,"Игрок"),data);
  assert.equal(stats.best(local,"Игрок","ru",15),92);
  assert.throws(()=>restore(local,{...example("Ронин"),nickname:"Ветер_5"}));
  assert.throws(()=>clean({...data,nickname:"<bad>"}));
  assert.deepEqual(snapshot(local,"Игрок"),data);
});

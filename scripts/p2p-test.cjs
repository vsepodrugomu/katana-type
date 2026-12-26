"use strict";
// Run with Electron from the project root. Only ephemeral room codes and
// connection descriptions go to the deployed rendezvous service.
const {app,BrowserWindow}=require("electron");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
app.setPath("userData",fs.mkdtempSync(path.join(app.getPath("temp"),"katana-p2p-")));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const clients=[],errors=[];
async function client(i) {
  const w=new BrowserWindow({width:i?800:1120,height:i?610:760,show:false,
    webPreferences:{partition:"room"+i,backgroundThrottling:false,offscreen:true,sandbox:true}});
  const wc=w.webContents;
  wc.setAudioMuted(true);
  wc.on("console-message",e=>{
    if (e.level==="error") errors.push(e.message.slice(0,200));
    if (e.level==="error" || process.env.ROOM_DEBUG) console.log(i,e.message.slice(0,200));
  });
  const run=s=>wc.executeJavaScript(s,true);
  clients.push(run);
  run.shot=async name=>{
    if(!process.env.ROOM_DEBUG) return;
    await wait(340);
    fs.writeFileSync("build-cache/room-"+name+".png",(await wc.capturePage()).toPNG());
  };
  await wc.loadFile(path.resolve("index.html"));
  if(process.env.ROOM_LAG) await run(`{
    const original=RTCDataChannel.prototype.send;
    let sent=0;
    RTCDataChannel.prototype.send=function(data){
      const live=this.label==="progress";
      if(live && ++sent%4===0) return;
      const delay=live && sent%3===0 ? 190:70;
      setTimeout(()=>{if(this.readyState==="open")original.call(this,data);},delay);
    };
  } true`);
  await run('preferences.player="Player'+i+'";preferences.sounds=false;updatePlayerLabel();true');
}
async function until(run,cond,ms=20000) {
  const end=Date.now()+ms;
  while(Date.now()<end) {if(await run(cond))return; await wait(80);}
  throw Error("Timeout: "+cond);
}
async function test(mode,n,manual) {
  const group=clients.slice(0,n),[host,...guests]=group;
  const all=s=>Promise.all(group.map(run=>run(s)));
  console.log("Testing",mode,n,manual?"manual":"code");
  await all('$("multiplayer").click()');
  await host('document.querySelector(\'[data-mode="'+mode+'"]\').click();$("roomSeconds").value="15"');
  await host('$("noCodes").checked='+manual);
  if(mode==="party") await host('$("roomLang").value="en"');
  await host.shot("home");
  if(mode==="track") {
    const bytes=fs.readFileSync(process.env.KATANA_TEST_MP3).toString("base64");
    await host('$("pickSong").click()');
    await until(host,'setup.open');
    await host('$("lookup").checked=false;selectTrack(new File([Uint8Array.from(atob("'+bytes+'"),c=>c.charCodeAt(0))],"Test.mp3",{type:"audio/mpeg"}))');
    await until(host,"draft?.ready");
    await host('editor.value="раз два три четыре пять шесть";preview();$("songRoom").click()');
    await until(host,'$("room").open');
  }
  await host('$("createRoom").click()');
  if (manual) {
    await until(host,'$("ticket").value.startsWith("KT1-")');
    const offer=await host('$("ticket").value');
    await guests[0]('$("joinCode").value='+JSON.stringify(offer)+';$("joinRoom").click()');
    await until(guests[0],'$("ticket").value.startsWith("OK1-")');
    const ans=await guests[0]('$("ticket").value');
    await host('$("reply").value='+JSON.stringify(ans)+';$("applyReply").click()');
  } else {
    await until(host,'!$("inviteLine").hidden');
    const code=await host('$("roomCode").textContent');
    await Promise.all(guests.map(g=>g('$("joinCode").value="'+code+'";$("joinRoom").click()')));
  }
  await until(host,'$("members").children.length==='+n);
  if (mode==="track") await host('$("roomAction").click()');
  for(const g of guests) {
    await until(g,'!$("roomAction").disabled && !$("roomAction").hidden');
    if(mode==="track") {
      await g('$("roomAction").click()');
      await until(g,'$("roomAction").textContent==="Готов"');
    }
    await g('$("roomAction").click()');
  }
  await until(host,'!$("roomAction").disabled');
  await host.shot("lobby");
  await host('$("roomAction").click()');
  await Promise.all(group.map(g=>until(g,"!!round.match && !finished",7000)));
  const words=await all("round.words.slice(0,50).join(' ')");
  assert.ok(words.every(x=>x===words[0]));
  const starts=await all("performance.timeOrigin+round.match.start");
  console.log("start spread (ms)",Math.max(...starts)-Math.min(...starts));
  assert.ok(Math.max(...starts)-Math.min(...starts)<150);
  if (mode==="track") {
    await guests[0]('round.song.audio.currentTime+=.48');
    await wait(1450);
    const positions=await all("performance.timeOrigin+performance.now()-round.song.audio.currentTime*1000");
    console.log("playback spread (ms)",Math.max(...positions)-Math.min(...positions));
    assert.ok(Math.max(...positions)-Math.min(...positions)<250);
    assert.ok((await all("!round.song.audio.paused")).every(Boolean));
    await guests[0]('for(const c of round.target+" ") enter(c)');
    await until(host,'$("matchScores").innerText.includes("1 сл.")');
    await host.shot("music");
    await guests[0].shot("smallMusic");
  } else {
    const probe=mode==="party" && group.length>2 ? group[2] : host;
    const painted=probe(`new Promise(resolve=>{
      const observer=new MutationObserver(()=>{
        if($("matchScores").innerText.includes("1${mode==="race"?"/50":" сл."}")){
          observer.disconnect();
          resolve(performance.timeOrigin+performance.now());
        }
      });
      observer.observe($("matchScores"),{childList:true,subtree:true});
      setTimeout(()=>{observer.disconnect();resolve(null);},4000);
    })`);
    const sent=await guests[0]('for(const c of round.target+" ") enter(c);performance.timeOrigin+performance.now()');
    const seen=await painted;
    assert.ok(seen,"missing remote progress");
    console.log("progress to "+(probe===host?"host":"other guest")+" (ms)",Math.round(seen-sent));
    await guests[0].shot("play");
    if(mode==="race") {
      assert.equal(await host('enter("я");enter(" ");round.index'),0);
      await guests[0]('for(let i=1;i<50;i++)for(const c of round.target+" ")enter(c)');
    }
  }
  await Promise.all(group.map(g=>until(g,'finished && $("roundTitle").innerText!=="Раунд завершён"',30000)));
  console.log("results",await all('$("roundTitle").innerText'));
  assert.equal(await guests[0]('$("roundTitle").innerText'),"Победа!");
  if(mode==="race") {
    await guests[0].shot("results");
    await guests[0]('$("again").click()');
    await until(host,'!$("again").disabled');
    await host('$("again").click()');
    await until(host,'!finished');
    assert.equal(await host("round.cuts"),0);
    await host("Rooms.exit()");
    await until(guests[0],"!round.match");
    assert.equal(await guests[0]('$("notice").textContent'),"Ведущий отключился");
  }
  await all('Rooms.exit()');
  await wait(300);
  assert.ok((await all('!round.match && !$("arena").hidden && pausedAt===null')).every(Boolean));
}
app.whenReady().then(async()=>{
  const seats=Number(process.env.ROOM_SEATS || 3);
  assert.ok(Number.isInteger(seats) && seats>=2 && seats<=6);
  for(let i=0;i<seats;i++) await client(i);
  for(const key of (process.env.ROOM_MODES || "race,party,duel,track").split(",")) {
    if(key==="track" && !process.env.KATANA_TEST_MP3) continue;
    await test(key,key==="party" || key==="track"?seats:2,key==="duel");
  }
  assert.deepEqual(errors,[]);
  console.log("P2P passed");
  app.exit(0);
}).catch(async e=>{
  console.error(e);
  for (const run of clients) console.log(await run('[$("roomStatus").textContent,$("roomAction").textContent,$("members").innerText,$("matchLabel").textContent,$("roundTitle").textContent,$("notice").textContent]'));
  app.exit(1);
});

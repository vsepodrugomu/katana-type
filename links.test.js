"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {trackLink,LinkClock}=require("./links.js");
const VoiceFilter=require("./vocal-filter.js");

test("public song links accept known paths including mobile shares",()=>{
  for (const [service,path] of [
    ["Spotify","open.spotify.com/intl-ru/track/1AbCdEfGhIjKlMnOpQrStU?si=123"],
    ["Spotify","spotify.link/123Abc"],
    ["SoundCloud","soundcloud.com/artist/track?si=abc"],
    ["SoundCloud","on.soundcloud.com/AbC123"],
    ["Яндекс Музыка","music.yandex.ru/album/42/track/123?utm_source=web"],
    ["Яндекс Музыка","music.yandex.kz/track/45"],
    ["VK Музыка","vk.ru/audio-12_123456"],
    ["VK Музыка","m.vk.com/music?z=audio1_234"],
    ["VK Музыка","vk.com/music/track/id_AB-33"]
  ]) assert.equal(trackLink("https://"+path)?.service,service,path);
});

test("reject arbitrary hosts, other protocols, credentials, albums and playlists",()=>{
  for (const value of [
    "https://soundcloud.com.bad.org/aa/bb","file:///song.mp3","https://vk.com@other.test/audio1_2",
    "https://login@vk.ru/audio1_2","https://vk.com:9090/audio1_2","https://music.yandex.ru/album/5",
    "https://open.spotify.com/playlist/playlist","https://soundcloud.com/artist/sets/playlist",
    "http://vk.com/audio1_2","not a URL",{},null
  ]) assert.equal(trackLink(value),null);
});

test("external player serializes seek, play, pause, and disconnect",async()=>{
  const actions=[];
  const clock=new LinkClock("Test",60,{id:5,seek:true},{
    async control(id,cmd) { assert.equal(id,5); actions.push(cmd); return {ok:true,playing:true,position:23}; },
    disconnect(id) { actions.push("close "+id); }
  });
  clock.currentTime=12;
  await clock.play();
  await clock.command("read");
  assert.ok(clock.currentTime>=23 && clock.currentTime<24);
  clock.pause();
  await clock.pending;
  assert.ok(clock.paused);
  clock.dispose();
  assert.deepEqual(actions,["seek 12000","play","read","pause","close 5"]);
});

test("manual timer supports correction and respects track boundaries",async()=>{
  const clock=new LinkClock("Test",10);
  clock.adjust(-.5);
  assert.equal(clock.currentTime,0);
  clock.adjust(.5);
  assert.equal(clock.currentTime,.5);
  await clock.play();
  clock.pause();
  clock.adjust(15);
  assert.ok(clock.ended);
  assert.equal(clock.currentTime,10);
});

test("a missing session pauses the song instead of driving a different player",async()=>{
  const clock=new LinkClock("Test",15,{id:1},{control:async()=>null});
  await clock.play();
  assert.ok(clock.error && clock.paused);
});

test("recognition filter attenuates bass and wide accompaniment without shifting the voice",async()=>{
  const n=16000;
  const tone=(i,hz)=>Math.sin(i*2*Math.PI*hz/n);
  const a=Float32Array.from({length:n},(_,i)=>.3*tone(i,500)+.4*tone(i,62.5)+.2*tone(i,1500));
  const b=Float32Array.from(a,(v,i)=>v-.3*tone(i,1500));
  const saved=a.slice();
  const voice=await VoiceFilter.isolate(a,b);
  const strength=(hz)=>voice.reduce((s,v,i)=>s+v*tone(i,hz),0)*2/n;
  assert.deepEqual(a,saved);
  assert.equal(voice.length,n);
  assert.ok(strength(500)>.12);
  assert.ok(strength(500)>strength(62.5)*5);
  assert.ok(strength(500)>strength(1500)*5);
  const bytes=VoiceFilter.wav(voice);
  assert.equal(Buffer.from(bytes.slice(0,4)).toString(),"RIFF");
  assert.equal(new DataView(bytes.buffer).getUint32(40,true),n*2);
  assert.equal(new DataView(bytes.buffer).getUint32(24,true),16000);
});

test("mono silence stays silent through filtering",async()=>{
  const data=await VoiceFilter.isolate(new Float32Array(4000));
  assert.ok(data.every(value=>value===0));
});

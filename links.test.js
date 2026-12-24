"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {trackLink,StreamTrack,trackNames,sharedLink,resolveSoundCloud}=require("./links.js");
const VoiceFilter=require("./vocal-filter.js");
const {Timeline}=require("./link-voice.js");

test("the player sample clock removes startup delay and re-anchors after buffering",()=>{
  const timeline=new Timeline(6);
  const chunk=(seconds,value)=>({at:Math.round(seconds*16000),data:Float32Array.of(value)});
  timeline.append(chunk(.2,7));
  timeline.append(chunk(1.1,1));
  timeline.report(.25,1.25);
  assert.equal(timeline.samples[1600],1);
  assert.equal(timeline.samples.includes(7),false);
  timeline.append(chunk(1.28,2));
  timeline.report(.5,1.5);
  timeline.append(chunk(3.2,0));
  timeline.append(chunk(4.6,3));
  timeline.report(.75,4.75);
  assert.equal(timeline.samples[4480],2);
  assert.equal(timeline.samples[9600],3);
  assert.equal(timeline.samples.length,96000);
  assert.throws(()=>timeline.report(4,4.9),/перемотан/);
  assert.throws(()=>timeline.report(.1,5),/перемотан/);
});

test("a link scan limits samples to the actual song, including at a fractional end",()=>{
  for (const invalid of [0,Infinity,NaN,1801]) assert.throws(()=>new Timeline(invalid));
  const timeline=new Timeline(1.25);
  timeline.report(1.2,1.2);
  timeline.append({at:19999,data:Float32Array.of(.25,.5)});
  assert.equal(timeline.samples.at(-1),.25);
  assert.equal(timeline.samples.length,20000);
});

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

test("the clock follows playback reports and freezes on pause or buffering",async()=>{
  const commands=[];
  const track=new StreamTrack("SoundCloud",(action,time)=>commands.push([action,time]));
  track.duration=90;
  track.currentTime=5;
  await track.play();
  assert.equal(track.currentTime,5);
  track.report({paused:false,position:11.5});
  track.updated-=4000;
  assert.equal(track.currentTime,11.75);
  track.pause();
  track.report({position:11.61});
  assert.equal(track.currentTime,11.61);
  assert.equal(track.paused,true);
  track.adjust(.5);
  assert.equal(track.currentTime,12.11);
  track.dispose();
  assert.deepEqual(commands.map(c=>c[0]),["seek","play","pause","pause","dispose"]);
});

test("a stalled or failed stream cannot finish the round by itself",async()=>{
  const track=new StreamTrack("MP3",()=>{});
  track.duration=5;
  await track.play();
  track.report({position:2,paused:false});
  track.report({error:true});
  assert.equal(track.currentTime,2);
  assert.equal(track.paused,true);
  assert.equal(track.ended,false);
  track.dispose();
});

test("direct audio links and artist-title metadata",()=>{
  assert.equal(trackLink("https://cdn.example.org/path/test.MP3?download=1").service,"MP3");
  assert.deepEqual(trackNames("Артист — Песня","Uploader"),{artist:"Артист",title:"Песня"});
  assert.deepEqual(trackNames("Песня","Артист"),{artist:"Артист",title:"Песня"});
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

test("shares, mobile hostnames and short links keep only the track",async()=>{
  assert.equal(trackLink(sharedLink("Song (https://m.soundcloud.com/u/t/?si=7&secret_token=s-abc).")).href,
    "https://soundcloud.com/u/t?secret_token=s-abc");
  assert.equal(trackLink("m.vk.ru/audio-2_18").href,"https://vk.ru/audio-2_18");
  const short="https://on.soundcloud.com/abc";
  const redirect=location=>async(url,options)=>{
    assert.equal(url,short);
    assert.equal(options.redirect,"manual");
    return new Response(null,{status:302,headers:{location}});
  };
  assert.equal(await resolveSoundCloud(short,redirect("https://soundcloud.com/test/song?si=42")),
    "https://soundcloud.com/test/song");
  assert.equal(await resolveSoundCloud(short,redirect("https://other.example/song.mp3")),null);
  assert.equal(await resolveSoundCloud(short,redirect(short)),null);
});

test("stream volume is bounded and restored after a vocal scan",()=>{
  const changes=[];
  const track=new StreamTrack("VK Музыка",(action,value)=>{if(action==="volume") changes.push(value);});
  track.volume=3;
  track.volume=-1;
  track.analysisMode(true);
  track.volume=.37;
  track.analysisMode(false);
  track.volume=NaN;
  assert.equal(track.volume,.37);
  track.dispose();
  track.volume=.7;
  assert.deepEqual(changes,[1,0,1,.37]);
});

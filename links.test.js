"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {trackLink,StreamTrack,trackNames,sharedLink,resolveSoundCloud}=require("./links.js");
test("YouTube links select a single validated video, without playlist or tracking data",()=>{
  const id="aBcd0123-_X";
  for (const link of ["https://www.youtube.com/watch?v="+id+"&list=abc","music.youtube.com/watch?v="+id,
    "https://youtu.be/"+id+"?si=share","https://m.youtube.com/shorts/"+id,"https://www.youtube.com/embed/"+id,
    "https://www.youtube-nocookie.com/embed/"+id,"youtube.com/live/"+id])
    assert.deepEqual(trackLink(link),{id,service:"YouTube",href:"https://www.youtube.com/watch?v="+id});
  for (const link of ["https://youtube.com/playlist?list="+id,"https://youtu.be/"+id+"/extra",
    "https://youtube.com/watch?v=short","https://youtube.com.example.org/watch?v="+id,
    "https://youtu.be/abcd%2F123456","https://youtube.com/watch?v="+id+"x"])
    assert.equal(trackLink(link),null);
});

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

test("shared widget and mobile player URLs resolve only to supported track pages",()=>{
  assert.equal(trackLink("https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack%3Fsi%3D1").href,
    "https://soundcloud.com/artist/track");
  assert.equal(trackLink("https://w.soundcloud.com/player/?url=https://other.example/file.mp3"),null);
  assert.equal(trackLink("https://music.yandex.ru/iframe/album/22/track/33").href,
    "https://music.yandex.ru/album/22/track/33");
  assert.equal(trackLink("https://m.vk.com/id123?z=audio-9_456%2Fplaylist").href,"https://vk.com/audio-9_456");
  assert.equal(trackLink("https://vk.ru/music?z=audio-2_8garbage"),null);
});

test("stream clock freezes on buffering, resumes and tracks the direct audio element",()=>{
  const track=new StreamTrack("SoundCloud",()=>{});
  track.duration=45;
  track.report({paused:false,position:10,waiting:true});
  track.updated-=400;
  assert.equal(track.currentTime,10);
  track.report({paused:false,position:11,waiting:false});
  track.updated-=400;
  track.pause();
  assert.equal(track.currentTime,11.25);
  track.readPosition=()=>13.52;
  assert.equal(track.currentTime,13.52);
  track.readPosition=()=>null;
  track.report({ended:true,paused:true});
  assert.equal(track.ended,true);
  track.report({position:1,ended:false,paused:false});
  assert.equal(track.ended,false);
  track.report({error:true});
  track.report({position:30,paused:false});
  assert.equal(track.paused,true);
  assert.equal(track.currentTime,1);
});

test("color ripples use compact frequency levels on the original timeline",async()=>{
  const left=new Float32Array(16000);
  for(let i=3200;i<left.length;i++) left[i]=.1*Math.sin(2*Math.PI*i*(i<9600?55:4800)/16000);
  const {bands,leadMs}=await VoiceFilter.prepare(left,null,false,undefined,true);
  assert.equal(leadMs,0);
  assert.equal(bands.length,30);
  assert.equal(bands[0],0);
  assert.ok(bands[9]>bands[11]);
  assert.ok(bands[26]>bands[24]);
  assert.equal((await VoiceFilter.prepare(left,null,false)).bands,null);
});

test("public link identification needs no playback or HTML",async()=>{
  const {linkMetadata}=require("./links.js");
  const calls=[];
  const request=async (href,options)=>{
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    const url=new URL(href);
    calls.push(url.hostname);
    assert.equal(url.pathname,"/oembed");
    return Response.json(url.hostname==="soundcloud.com" ?
      {title:"Мой трек by Автор",author_name:"Автор",html:"<iframe>"} :
      {title:"Track (Official Music Video)",author_name:"Band - Topic"});
  };
  assert.deepEqual(await linkMetadata("https://youtu.be/KatanaTest1",request),{artist:"Band",title:"Track"});
  assert.deepEqual(await linkMetadata("https://soundcloud.com/one/two",request),{artist:"Автор",title:"Мой трек"});
  for(const url of ["https://soundcloud.com/a/b?secret_token=s-x","https://soundcloud.com/a/b/s-z",
    "https://youtube.com.invalid/watch?v=KatanaTest1","file:///song.mp3","https://test.invalid/song.mp3"])
    assert.equal(await linkMetadata(url,request),null);
  assert.deepEqual(calls,["www.youtube.com","soundcloud.com"]);
  assert.equal(await linkMetadata("https://youtu.be/KatanaTest1",async()=>new Response("x".repeat(66000))),null);
});

test("late seek replies and duplicate progress reports cannot rewind the cursor",()=>{
  const t=new StreamTrack("SoundCloud",()=>{});
  t.duration=60;
  t.report({position:32,paused:false});
  t.currentTime=5;
  t.report({position:32.05,paused:false});
  assert.equal(t.position,5);
  t.report({position:5.07,paused:false});
  t.updated-=125;
  const before=t.currentTime;
  t.report({position:5.07,paused:false});
  assert.ok(t.currentTime>=before);
  t.report({position:5.07,paused:false,waiting:true});
  assert.equal(t.currentTime,5.07);
  t.report({position:5.32,paused:false});
  assert.ok(t.currentTime>=5.32);
});

test("scheme-free public shares accept only validated tracks",()=>{
  assert.equal(trackLink("open.spotify.com/track/1AbCdEfGhIjKlMnOpQrStU").service,"Spotify");
  assert.equal(trackLink("www.youtube-nocookie.com/embed/KatanaTest1").id,"KatanaTest1");
  assert.equal(trackLink("spotify.link.invalid/test"),null);
});

test("a delayed player notification does not shift captured vocal samples",()=>{
  const t=new Timeline(3);
  t.report(.2,1.2);
  t.report(.4,1.4);
  t.report(.6,1.74);
  t.append({at:Math.round(1.7*16000),data:Float32Array.of(1)});
  assert.equal(t.samples[11200],1);
  t.report(.8,2.8);
  t.append({at:Math.round(2.84*16000),data:Float32Array.of(.25)});
  assert.equal(t.samples[13440],.25);
});

test("small late widget reports slow the cursor without rewinding or changing raw samples",()=>{
  const track=new StreamTrack("SoundCloud",()=>{});
  track.duration=90;
  let sample;
  track.onPosition=value=>{sample=value;};
  track.report({position:12,paused:false});
  track.updated-=145;
  const before=track.currentTime;
  track.report({position:12.08,paused:false});
  assert.ok(track.currentTime>=before);
  assert.equal(sample,12.08);
  const residual=track.currentTime-12.08;
  track.updated-=100;
  assert.ok(track.currentTime-12.18<residual);
  track.currentTime=12.1;
  track.report({position:12.1,paused:false});
  assert.equal(track.correction,0);
  track.report({position:6,paused:false});
  assert.ok(track.currentTime<6.1);
});

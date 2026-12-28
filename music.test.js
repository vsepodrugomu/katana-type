"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {parse,SongRound} = require("./lyrics.js");
const MP3 = require("./mp3.js");
const {toLyrics,recognize} = require("./desktop/transcribe.cjs");

test("vocal timestamps preserve Russian words, punctuation and instrumental gaps", () => {
  const text = toLyrics([
    "[00:00:00.000 --> 00:00:01.000] [Music]",
    "[00:00:01.000 --> 00:00:01.700]  Солнце",
    "[00:00:01.700 --> 00:00:02.200]  встаёт",
    "[00:00:02.200 --> 00:00:02.400] !",
    "[00:01:00.310 --> 00:01:01.200]  Рассвет"
  ].join("\r\n"));
  const song = parse(text,65000,{});
  assert.deepEqual(song.words,["Солнце","встаёт!","Рассвет"]);
  assert.deepEqual(song.starts,[1000,1700,60310]);
  assert.deepEqual(song.ends,[1700,2200,61200]);
  assert.deepEqual(parse(text,65000,{strip:true,lower:true}).words,["солнце","встаёт","рассвет"]);
});

test("vocal output skips empty cues and retains words at equal timestamps", () => {
  assert.equal(toLyrics("noise\n[00:00:00.000 --> 00:00:01.000]  [Music]"),"");
  const text = toLyrics("[00:00:01.000 --> 00:00:01.000] One\n[00:00:01.000 --> 00:00:02.000] day");
  assert.deepEqual(parse(text,3000,{}).words,["One","day"]);
});

test("the native speech bridge accepts no paths or arbitrary CLI arguments", () => {
  assert.throws(()=>recognize(".","my.mp3","ru"),TypeError);
  assert.throws(()=>recognize(".",new Uint8Array(4),"-h"),TypeError);
});

test("case and punctuation can be changed independently without editing the source", () => {
  const raw = "Ёж, Hello! it's 2026…";
  for (const [lower,strip,expected] of [
    [false,false,["Ёж,","Hello!","it's","2026…"]],
    [true,false,["ёж,","hello!","it's","2026…"]],
    [false,true,["Ёж","Hello","its","2026"]],
    [true,true,["ёж","hello","its","2026"]]
  ]) {
    const data = parse(raw,20000,{lower,strip});
    assert.deepEqual(data.words,expected);
    assert.equal(data.timed,false);
    assert.equal(data.starts[0],0);
    assert.equal(data.ends.at(-1),20000);
  }
  assert.equal(parse("! …",1000,{strip:true}).words.length,0);
});

test("LRC supports offsets, repeated timestamps, gaps, headers and out-of-range lines", () => {
  const raw = "[ar:artist]\n[offset:+250]\n[00:02.25][00:10.25]Вода река\n[00:06.25]\n[00:18]end";
  const data = parse(raw,14000,{});
  assert.deepEqual(data.words,["Вода","река","Вода","река"]);
  assert.deepEqual(data.starts,[2000,4000,10000,12000]);
  assert.deepEqual(data.ends,[4000,6000,12000,14000]);
  assert.equal(data.timed,true);
  assert.throws(()=>parse("[00:00]".repeat(2001)+"word ".repeat(10),1000,{}),RangeError);
});

test("enhanced LRC preserves word boundaries and joins syllables", () => {
  const data = parse("[00:01]<00:01.00>ве<00:01.5>тер <00:02.50>вода<00:04>",6000,{});
  assert.deepEqual(data.words,["ветер","вода"]);
  assert.deepEqual(data.starts,[1000,2500]);
  assert.deepEqual(data.ends,[2500,4000]);
});

test("the audio clock controls early input, the end of the song and exact scoring", () => {
  const audio = {duration:10,currentTime:0,playbackRate:1};
  const round = new SongRound({audio,...parse("[00:02]Cat!\n[00:05]Dog",10000,{})});
  round.type("C");
  assert.equal(round.entry,"");
  audio.currentTime = 2;
  for (const c of "cat! ") round.type(c);
  assert.equal(round.cuts,0);
  audio.currentTime = 5;
  for (const c of "Dog") round.type(c,0,true);
  assert.equal(round.cuts,1);
  assert.equal(round.target,undefined);
  assert.equal(round.stats().wpm,7);
  audio.currentTime = 10;
  assert.equal(round.stats().left,0);
  const late = new SongRound({audio,...parse("miss",10000,{})});
  late.type("m");
  assert.equal(late.entry,"");
});

test("singing advances independently until the player explicitly catches up",()=>{
  const audio={duration:15,currentTime:0,playbackRate:1};
  const round=new SongRound({audio,...parse("[00:00]Ветер\n[00:02]несёт\n[00:04]облака\n[00:08]вдаль",15000,{})});
  round.type("В");
  audio.currentTime=5;
  assert.equal(round.cue(),2);
  assert.equal(round.entry,"В");
  assert.equal(round.target,"Ветер");
  for (const c of "етер ") round.type(c);
  assert.equal(round.cuts,1);
  assert.ok(round.catchUp());
  assert.equal(round.target,"облака");
  assert.equal(round.cuts,1);
  assert.equal(round.streak,0);
  assert.equal(round.catchUp(),false);
});

const SongSearch=require("./song-search.js");
const {chooseSong,songURL}=require("./desktop/genius.cjs");
test("Genius requires a unique title and artist and ignores off-site cards",()=>{
  const song="https://genius.com/Band-moon-lyrics";
  const cards=[
    ["https://genius.com/Band-moon-live-lyrics","Луна (Live)","Группа"],
    ["https://genius.com/Other-moon-lyrics","Луна","Другие"],
    [song,"Луна (Moon)","Группа (Band)"],[song+"?src=search","Луна","Группа"]
  ];
  assert.equal(chooseSong(cards,"Луна (Official Video)","Группа"),song);
  assert.equal(chooseSong(cards,"Луна",""),null);
  cards.push(["https://genius.com/Band-moon-2-lyrics","Луна","Группа"]);
  assert.equal(chooseSong(cards,"Луна","Группа"),null);
  for (const bad of ["http://genius.com/X-lyrics","https://genius.com.example/X-lyrics",
      "https://genius.com@elsewhere.com/X-lyrics","https://genius.com/artist","file://local/X-lyrics"])
    assert.equal(songURL(bad),null);
});

test("Genius spelling gets timestamps from LRCLIB without discarding repeats",async t=>{
  const text="Луна, идёт!\nЛуна, идёт!";
  const syncedLyrics="[00:07]луна идет\n[00:09]\n[00:31]луна идет\n[00:33]";
  t.mock.method(globalThis,"fetch",async()=>Response.json([
    {trackName:"Луна",artistName:"Группа",duration:60,syncedLyrics}
  ]));
  const lookup=genius=>SongSearch.find("Луна","Группа",60,new AbortController().signal,()=>{},genius);
  const match=await lookup(async()=>text);
  assert.equal(match.source,"Genius");
  assert.equal(match.reference.source,"LRCLIB");
  const original=parse(match.value,60000,{});
  const times=SongSearch.align(original,parse(match.reference.value,60000,{}),.65);
  assert.deepEqual(original.words,["Луна,","идёт!","Луна,","идёт!"]);
  assert.deepEqual(times.starts,[7000,8000,31000,32000]);
  assert.equal(times.ends.at(-1),33000);
  assert.equal(times.coverage,1);
  assert.equal((await lookup(async()=>{throw new Error("offline")})).value,syncedLyrics);
});

test("aborting Genius cannot replace a newer song",async t=>{
  const controller=new AbortController();
  t.mock.method(globalThis,"fetch",async()=>Response.json([]));
  await assert.rejects(SongSearch.find("Song","Band",60,controller.signal,()=>{},async()=>{
    controller.abort();
    return "stale words";
  }),{name:"AbortError"});
});

test("alignment preserves intro, instrumental breaks and outro despite missing words",()=>{
  const original=parse("first step along the road at dawn again",70000,{});
  const heard=parse("[00:15]step\n[00:15.5]along\n[00:16]\n[00:37]road\n[00:37.5]at\n[00:38]dawn\n[00:38.5]",70000,{});
  const times=SongSearch.align(original,heard);
  assert.deepEqual(times.starts,[14500,15000,15500,36500,37000,37500,38000,38500]);
  assert.equal(times.ends[2],16000);
  assert.equal(times.ends.at(-1),39000);
  assert.equal(SongSearch.align(original,heard,.65),null);
  assert.equal(SongSearch.align(original,original),null);
});

test("a missing stop cue does not stretch a line over a long instrumental",()=>{
  const raw="[00:04]one two\n[00:06]one two\n[00:08]one two\n[00:10]one two\n[00:52]one two";
  const data=parse(raw,90000,{});
  assert.equal(data.ends[7],12000);
  assert.equal(data.ends[9],54000);
  assert.equal(parse(raw+"\n[01:12]",90000,{}).ends.at(-1),72000);
});

test("lyrics matching removes upload labels and scores artist and duration",()=>{
  const rows=["someone","Singer","Singer"].map((artistName,i)=>({
    artistName,trackName:"Title",duration:i===2?95:89,syncedLyrics:"[00:00]Text"
  }));
  const results=SongSearch.ranked(rows,"Title (Official Video)","Singer",89);
  assert.equal(results[0].artist,"Singer");
  assert.equal(results[0].score,25);
  assert.equal(SongSearch.ranked(rows,"Title","Singer",220).length,0);
});
test("an alignment keeps original spelling and rejects unrelated audio",()=>{
  const data=parse("Я вижу тёплый белый свет",13000,{});
  const heard=parse("[00:02]я\n[00:03]вижу\n[00:04]теплый\n[00:06]свет",13000,{});
  const times=SongSearch.align(data,heard);
  assert.deepEqual(times.starts,[2000,3000,4000,5000,6000]);
  assert.equal(data.words[2],"тёплый");
  assert.equal(SongSearch.align(data,parse("Иная песня без похожих слов",13000,{})),null);
});

test("lyrics lookup retries by title, then uses Lyrics.ovh if no lyrics matched",async t=>{
  const calls=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const target=new URL(url);
    calls.push(target);
    const rows=target.host==="lrclib.net" ? [] : {lyrics:"Words for a test"};
    return new Response(JSON.stringify(rows));
  });
  const result=await SongSearch.find("Night (Official Audio)","Artist",140,new AbortController().signal,()=>{});
  assert.equal(result.source,"Lyrics.ovh");
  assert.equal(result.timed,false);
  assert.equal(calls[0].searchParams.get("track_name"),"Night");
  assert.equal(calls[1].searchParams.get("q"),"Night");
  assert.equal(calls[2].href,"https://api.lyrics.ovh/v1/Artist/Night");
});

function mp3(version, frames) {
  function int(n) {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(n);
    return bytes;
  }
  const entries=Array.isArray(frames) ? frames : Object.entries(frames);
  const bytes = Buffer.concat(entries.map(([id,body]) => {
    const size=version===4 ? int((body.length>>7)*256+(body.length&127)) : int(body.length);
    return Buffer.concat([Buffer.from(id),version===2 ? size.slice(1) : size,Buffer.alloc(version===2 ? 0 : 2),body]);
  }));
  const size = bytes.length;
  return new Blob(["ID3",Buffer.from([version,0,0,0,0,size>>7,size&127]),bytes]);
}

test("ID3 pictures prefer a front cover and skip encoded descriptions",async()=>{
  const png=Buffer.from([137,80,78,71,13,10,26,10,...Buffer.alloc(200)]);
  const front=Buffer.concat([Buffer.from("\x01image/png\0\x03"),Buffer.from("\ufeffАльбом\0","utf16le"),png]);
  const back=Buffer.concat([Buffer.from("\x03image/jpeg\0\x04\0"),Buffer.from([255,216,255,1])]);
  for (const version of [3,4]) {
    const file=mp3(version,[["APIC",back],["APIC",front],["TIT2",Buffer.from("\x03Test")]]);
    const tags=await MP3.read(file);
    assert.equal(tags.title,"Test");
    assert.equal(tags.cover.mime,"image/png");
    assert.deepEqual(tags.cover.bytes,new Uint8Array(png));
  }
  const pic=Buffer.concat([Buffer.from("\0PNG\x03\0"),png]);
  assert.equal((await MP3.read(mp3(2,{PIC:pic}))).cover.mime,"image/png");
});
test("invalid or linked pictures do not replace the song metadata",async()=>{
  for (const image of ["\x03-->\0\x03\0https://example.org/a.jpg","\0image/png\0\x03\0junk","\x02bad"]) {
    const tags=await MP3.read(mp3(3,{APIC:Buffer.from(image),TIT2:Buffer.from("\x03Song")}));
    assert.equal(tags.cover,undefined);
    assert.equal(tags.title,"Song");
  }
});

test("MP3 ID3v2.3 reads UTF-16 lyrics and UTF-8 track info", async () => {
  const file = mp3(3,{
    TIT2:Buffer.from("\x03Song"), TPE1:Buffer.from("\x03Artist"),
    USLT:Buffer.concat([Buffer.from("\x01rus\0\0"),Buffer.from("\ufeffСнова ночь","utf16le")])
  });
  assert.deepEqual(await MP3.read(file),{artist:"Artist",title:"Song",lyrics:"Снова ночь"});
  assert.deepEqual(await MP3.read(new Blob(["bad file"])),{});
});

test("MP3 ID3v2.4 prefers synchronised lyrics over plain text", async () => {
  const file = mp3(4,{
    USLT:Buffer.from("\x03eng\0plain"),
    SYLT:Buffer.concat([Buffer.from("\x03eng\x02\x01\0Sun \0"),Buffer.from([0,0,3,232]),
      Buffer.from("Moon\0"),Buffer.from([0,0,7,208])])
  });
  const result = parse((await MP3.read(file)).lyrics,5000,{});
  assert.deepEqual(result.starts,[1000,2000]);
  assert.deepEqual(result.words,["Sun","Moon"]);
});

test("filenames, old Cyrillic ID3v1 tags and accents preserve the right identity",async()=>{
  assert.deepEqual(SongSearch.fileInfo("01 - Группа_-_50 лет (Official Video).mp3"),
    {artist:"Группа",title:"50 лет"});
  assert.deepEqual(SongSearch.fileInfo("03. Singer — Sky [Lyrics].MP3"),{artist:"Singer",title:"Sky"});
  const bytes=new Uint8Array(128);
  bytes.set([84,65,71,194,229,242,229,240]); // Ветер in Windows-1251
  bytes.set([67,97,102,233],33);
  assert.deepEqual(await MP3.read(new Blob([bytes])),{title:"Ветер",artist:"Café"});
});
test("reject one-second wrong artists and ambiguous covers",()=>{
  const rows=["Blue","Green"].map(artistName=>({artistName,trackName:"Run",duration:50,syncedLyrics:"[00:05]run"}));
  assert.deepEqual(SongSearch.ranked(rows,"Run","Red",50),[]);
  assert.deepEqual(SongSearch.ranked(rows,"Run","",50),[]);
  assert.equal(SongSearch.ranked(rows,"Run","Green",50)[0].artist,"Green");
});
test("metadata, comma timestamps and language hints",()=>{
  const data=parse("[00:05,100][Куплет 2] Снова летний ветер шумит",12000,{});
  assert.equal(data.starts[0],5100);
  assert.equal(data.words[0],"Снова");
  assert.equal(SongSearch.languageHint(data.words.join(" ")),"ru");
  assert.equal(SongSearch.languageHint("the microphone is on the table"),"en");
  assert.equal(SongSearch.languageHint("Felicidades a todos los participantes"),"auto");
  assert.equal(SongSearch.languageHint("Привет world"),"auto");
});
test("secondary vocal anchors resolve joined, split and misspelled words without replacing text",()=>{
  const data=parse("снова где-то ветер северный в пути",16000,{});
  const heard=parse("[00:01]снова\n[00:02]где\n[00:02.5]то\n[00:03]ветер\n[00:07]северныйй\n[00:08]впути\n[00:10]",16000,{});
  const aligned=SongSearch.align(data,heard);
  assert.equal(aligned.coverage,1);
  assert.deepEqual(aligned.starts,[1000,2000,3000,7000,8000,8400]);
  assert.equal(data.words[1],"где-то");
  assert.equal(SongSearch.align(data,parse("[00:01]снова гроза вечер совсем иное утро",16000,{})),null);
});
test("changing tempo does not retroactively change WPM and offset never shifts track duration",()=>{
  const audio={duration:20,currentTime:0,playbackRate:1};
  const r=new SongRound({audio,...parse("[00:00]hello\n[00:06]world",20000,{})});
  for (const c of "hello") r.type(c,0,true);
  audio.currentTime=5;
  assert.equal(r.stats().wpm,12);
  r.setRate(.5);
  assert.equal(r.stats().wpm,12);
  r.song.offset=1500;
  assert.equal(r.cue(),1);
  assert.equal(r.stats().left,15000);
  audio.currentTime=7.5;
  assert.equal(r.stats().wpm,6);
  audio.currentTime=19;
  assert.equal(r.stats().left,1000);
});
test("manual seek starts a new practice segment but skip-break keeps completed words",()=>{
  const audio={duration:20,currentTime:0,playbackRate:1};
  const r=new SongRound({audio,...parse("[00:00]a\n[00:01]\n[00:12]b\n[00:16]c",20000,{})});
  r.type("a",0,true);
  audio.currentTime=1;
  r.seek(11,true);
  assert.equal(r.cuts,1);
  assert.equal(r.played(),1000);
  r.seek(17);
  assert.equal(r.target,"c");
  assert.equal(r.cuts,0);
  assert.equal(r.hits,0);
  r.seek(0);
  assert.equal(r.target,"a");
  assert.equal(r.firstWord,0);
});
test("overview measures the audio of both channels and leaves samples intact",()=>{
  const {peaks}=require("./player.js");
  const samples=new Float32Array(9600);
  samples.fill(.4,4800);
  const view=peaks(new Float32Array(9600),samples);
  assert.equal(view.length,960);
  assert.equal(view[50],0);
  assert.equal(view[880],1);
  assert.ok(Math.abs(samples[6000]-.4)<.001);
});

test("Russian SRT and English WebVTT keep cue stops, tags and pauses",()=>{
  const data=parse("1\r\n00:00:02,100 --> 00:00:04,000\r\nПривет, мир!\r\n\r\n2\r\n00:00:08,100 --> 00:00:09,000\r\nЕщё",12000,{strip:true,lower:true});
  assert.deepEqual(data.words,["привет","мир","ещё"]);
  assert.equal(data.starts[0],2100);
  assert.equal(data.ends[1],4000);
  assert.equal(data.starts[2],8100);
  assert.equal(data.ends.at(-1),9000);
  const en=parse("WEBVTT\n\n00:03.250 --> 00:04.800 align:start\n<i>Two</i> steps",6000,{});
  assert.deepEqual(en.words,["Two","steps"]);
  assert.equal(en.starts[0],3250);assert.equal(en.ends[1],4800);
});

test("bilingual voice anchors match contractions and stressed vowels, keeping display text",()=>{
  const words=parse("I’m going home don’t stop now",10000,{});
  const said=parse("[00:01]I am\n[00:02]going home\n[00:04]do not\n[00:05]stop now",10000,{});
  const aligned=SongSearch.align(words,said);
  assert.equal(aligned.coverage,1);
  assert.equal(aligned.starts[3],4000);
  assert.equal(words.words[3],"don’t");
  const ru=parse("Ещё один тёплый день",10000,{});
  const heard=parse("[00:01]еще один теплый день",10000,{});
  assert.equal(SongSearch.align(ru,heard).coverage,1);
  assert.ok(SongSearch.voiceQuality(heard.words,"ru")>SongSearch.voiceQuality(heard.words,"en"));
  assert.equal(SongSearch.languageHint("Love this city"),"en");
  assert.equal(SongSearch.languageHint("Здравствуй мир"),"ru");
});

test("recognition skips quiet edges but restores track time and keeps short pauses",async()=>{
  const filter=require("./vocal-filter.js");
  const audio=new Float32Array(16000*6);
  audio.fill(.1,16000*2,16000*2.5);
  audio.fill(-.15,16000*3,16000*3.5);
  for (const clean of [true,false]) {
    const {leadMs,bytes}=await filter.prepare(audio,null,clean);
    assert.equal(leadMs,1800);
    assert.equal(bytes.length,44+1900*32);
    const text=toLyrics("[00:00:00.200 --> 00:00:00.700] Проверка\n[00:00:01.200 --> 00:00:01.700] звука",leadMs);
    const heard=parse(text,6000,{lower:true,strip:true});
    const aligned=SongSearch.align(parse("Проверка звука",6000,{}),heard);
    assert.deepEqual(aligned.starts,[2000,3000]);
    assert.deepEqual(aligned.ends,[2500,3500]);
    assert.equal(aligned.coverage,1);
    assert.equal(SongSearch.align(parse("Проверка записи",6000,{}),heard),null);
  }
  assert.throws(()=>recognize(".",new Uint8Array(8),"en",()=>{},true,-1),TypeError);
});

test("voice preparation rejects a click and keeps audio from a single stereo channel",async()=>{
  const filter=require("./vocal-filter.js");
  const quiet=new Float32Array(32000);
  quiet[120]=1;
  assert.equal(await filter.prepare(quiet,null,true),null);
  const channel=new Float32Array(32000);
  channel.fill(.1,16000,22000);
  const track=await filter.prepare(new Float32Array(32000),channel,false);
  assert.equal(track.leadMs,800);
  assert.equal(channel[16000],Math.fround(.1));
});

test("an exact long transcript keeps timestamps without a quadratic alignment table",()=>{
  const raw=Array.from({length:3200},(_,i)=>"word"+i).join(" ");
  const timed=parse("[00:02]"+raw,1200000,{});
  const times=SongSearch.align(parse(raw,1200000,{}),timed);
  assert.equal(times.coverage,1);
  assert.deepEqual(times.starts,timed.starts);
  assert.notEqual(times.starts,timed.starts);
  assert.equal(SongSearch.align(parse(raw,1200000,{}),{...timed,ends:timed.ends.map(()=>0)}),null);
});

test("short recognition errors retain vocal boundaries on both sides of a long pause",()=>{
  const original=parse("свет высоко над городом ночью",12000,{});
  const heard=parse("[00:01]свет\n[00:02]другое\n[00:02.30]\n[00:08]там\n[00:08.5]городом\n[00:09]ночью",12000,{});
  const times=SongSearch.align(original,heard);
  assert.deepEqual(times.starts,[1000,2000,8000,8500,9000]);
  assert.equal(times.ends[1],2300);
  assert.equal(original.words[1],"высоко");
});

test("long runs of repeated recognizer output reduce confidence",()=>{
  const good="дом круг лето тень трава лес весна снег вода утро тепло ночь".split(" ");
  assert.ok(SongSearch.voiceQuality(good,"ru")>.9);
  assert.ok(SongSearch.voiceQuality([...good,...Array(30).fill("звук")],"ru")<.45);
});

test("recognition trims sustained quiet edges without moving the audio clock",()=>{
  const {wav}=require("./vocal-filter.js");
  const samples=new Float32Array(32000);
  samples.fill(.25,8000,16000);
  samples.fill(.25,24000,32000);
  samples[880]=1;
  const raw="[00:00:00.000 --> 00:00:01.300] слово\n[00:00:01.300 --> 00:00:02.000] снова";
  const data=parse(toLyrics(raw,1350,wav(samples)),4000,{});
  assert.deepEqual(data.starts,[1820,2820]);
  assert.deepEqual(data.ends,[2390,3350]);
  assert.equal(toLyrics(raw,0,wav(new Float32Array(32000).fill(.25))),toLyrics(raw));
  assert.equal(toLyrics(raw,0,wav(new Float32Array(32000))),toLyrics(raw));
});

test("split English endings join only when adjacent",()=>{
  const output=["[00:00:00.100 --> 00:00:00.300] we","[00:00:00.300 --> 00:00:00.500] 're",
    "[00:00:01.000 --> 00:00:01.300] done","[00:00:03.000 --> 00:00:03.200] 's"].join("\n");
  const parsed=parse(toLyrics(output),4000,{});
  assert.deepEqual(parsed.words,["we're","done","'s"]);
  assert.equal(parsed.ends[0],500);
});

test("recognition preserves a voice with opposite stereo polarity",async()=>{
  const filter=require("./vocal-filter.js");
  const left=Float32Array.from({length:16000},(_,i)=>.3*Math.sin(i*.18));
  const right=left.map(x=>-x);
  for(const clean of [true,false]){
    const clip=await filter.prepare(left,right,clean);
    assert.ok(clip && clip.bytes.subarray(44).some(n=>n!==0));
    assert.deepEqual(clip.bytes,(await filter.prepare(left,null,clean)).bytes);
  }
  assert.equal(left[27],-right[27]);
});

test("anchored numbers and drawn-out vowels match without changing lyrics",()=>{
  for (const [text,said] of [["ночью 3 ярких огня","ночью три ярких огня"],["only two free seats left","only 2 freeeee seats left"]]) {
    const data=parse(text,6000,{});
    const result=SongSearch.align(data,parse("[00:01]"+said,6000,{}));
    assert.equal(result.coverage,1);
    assert.equal(data.words.join(" "),text);
  }
  assert.equal(SongSearch.align(parse("1 2 3",6000,{}),parse("[00:01]one two three",6000,{})),null);
});

test("vocal separation preserves the 16 kHz timeline across recurrent model blocks",async()=>{
  const {createFFT}=require("./vocal-filter.js");
  const {separate}=require("./vocal-separator.js");
  const src=new Float32Array(16*13000);
  const hits=[44005,142676,168000];
  for(const i of hits) src[i]=1;
  const progress=[];
  let closed=false;
  const estimate=await separate(src,null,n=>{progress.push(n);return true;},createFFT,async()=>({
    run(mag,frames) {
      assert.equal(mag.length,2*2049*frames);
      return mag;
    },
    close(){closed=true;}
  }));
  assert.equal(estimate.length,src.length);
  assert.deepEqual(Array.from(estimate.keys()).filter(i=>Math.abs(estimate[i])>.3),hits);
  assert.equal(progress[0],0);
  assert.equal(progress.at(-1),100);
  assert.ok(progress.length>=3 && closed);
});

test("separating the analysis copy preserves stereo, timing, cancellation and raw fallback",async()=>{
  const {prepare}=require("./vocal-filter.js");
  const left=new Float32Array(32000);
  left.fill(.2,16000,22000);
  const right=left.map(v=>v*.8);
  const original=left.slice();
  let called=0;
  const isolate=async(l,r)=>{called++;assert.ok(r);return l.slice();};
  const voice=await prepare(left,right,true,undefined,true,isolate);
  const raw=await prepare(left,right,false,undefined,true,isolate);
  assert.equal(voice.method,"umxhq");
  assert.equal(raw.method,"mix");
  assert.equal(called,1);
  assert.equal(voice.leadMs,800);
  assert.equal(voice.bytes.length,raw.bytes.length);
  assert.deepEqual(voice.bands,raw.bands);
  assert.deepEqual(left,original);
  assert.equal(await prepare(left,right,true,undefined,false,async()=>null),null);
  for (const fail of [async()=>{throw Error("unavailable");},async l=>new Float32Array(l.length)]) {
    const fallback=await prepare(left,right,true,undefined,false,fail);
    assert.equal(fallback.method,"filter");
    assert.equal(fallback.leadMs,voice.leadMs);
  }
});

test("auto typing follows word boundaries, gaps, lyric offset and seeks without scoring",()=>{
  const audio={duration:8,currentTime:0,playbackRate:1};
  const data={...parse("[00:01]ветер\n[00:02]\n[00:04]wave\n[00:05]",8000,{}),audio,autoType:true};
  const r=new SongRound(data);
  const sample=()=>{
    const now=r.elapsed();
    return r.autoPrefix(r.cue(now),now+r.offset);
  };
  assert.equal(sample(),"");
  audio.currentTime=1;
  assert.equal(sample(),"в");
  audio.currentTime=1.45;
  assert.equal(sample(),"вет");
  r.type("а",0,false);
  assert.equal(r.entry,"");
  assert.equal(r.hits,0);
  assert.equal(r.catchUp(),false);
  r.setRate(.5);
  assert.equal(sample(),"вет");
  r.seek(4.35);
  assert.equal(sample(),"wa");
  data.offset=200;
  assert.equal(sample(),"wav");
  r.seek(2.5);
  assert.equal(sample(),"");
  r.seek(.8);
  assert.equal(sample(),"в");
  r.seek(6);
  assert.equal(sample(),"");
  assert.equal(r.credit+r.cuts,0);
});

test("disabling auto typing keeps this pass unscored and a new manual pass starts clean",()=>{
  const song={...parse("[00:00]first\n[00:02]second",5000,{}),audio:{duration:5,currentTime:2.4,playbackRate:1}};
  const r=new SongRound(song);
  r.setAutoTyping(true);
  assert.equal(r.index,1);
  assert.ok(r.assisted && r.autoTyping);
  r.entry="se";
  r.setAutoTyping(false);
  assert.equal(r.entry,"");
  assert.ok(r.assisted && !r.autoTyping);
  assert.ok(!new SongRound(song).assisted);
  const live=new SongRound(song);
  live.match={mode:"track"};
  live.setAutoTyping(true);
  assert.ok(!live.autoTyping && !live.assisted);
});

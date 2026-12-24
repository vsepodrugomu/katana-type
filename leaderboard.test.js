"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { record, nameOf } = require("./leaderboard.js");

test("names are normalized and limited to 16 supported characters", () => {
  assert.equal(nameOf("  Меч  2 "),"Меч 2");
  assert.equal(nameOf("Katana-1"),"Katana-1");
  for (const invalid of ["","   ","<script>","1".repeat(17),undefined,"-nick"])
    assert.equal(nameOf(invalid),"");
});

test("local board ranks by WPM, accuracy, words and retains personal best",()=>{
  const rows=[];
  const base={name:"Меч",wpm:60,accuracy:95,cuts:24};
  record(rows,base);
  record(rows,{...base,name:"A",accuracy:96});
  record(rows,{...base,name:"B",cuts:30});
  record(rows,{...base,name:"C",wpm:61});
  assert.deepEqual(rows.map(x=>x.name),["C","A","B","Меч"]);
  assert.equal(record(rows,{...base,name:"меч",wpm:25}),false);
  assert.equal(record(rows,{...base,name:"МЕЧ",wpm:73}),true);
  assert.equal(rows.length,4);
  assert.equal(rows[0].wpm,73);
});

const Stats=require("./profile.js");
const timed={duration:30000,hits:4,misses:1,lang:"ru",cuts:2};

test("local calendar streak spans midnight, leap day and the end of the year",()=>{
  const p=Stats.profile({},"Катана");
  const dates=[new Date(2024,1,28,23,59),new Date(2024,1,29,0,1),new Date(2024,2,1)];
  for (const date of dates) Stats.log(p,timed,42,99,false,date);
  Stats.log(p,timed,45,95,true,dates[2]);
  const last=Stats.day(dates[2]);
  assert.equal(Stats.summary(p,last).streak,3);
  assert.equal(Stats.summary(p,last+1).streak,3);
  assert.equal(Stats.summary(p,last+2).streak,0);
  assert.equal(p.days[last],2);
  for (const d of [31,32]) Stats.log(p,timed,33,96,false,new Date(2024,11,d));
  const summary=Stats.summary(p,Stats.day(new Date(2025,0,1)));
  assert.equal(summary.longest,3);
  assert.equal(summary.streak,2);
  assert.equal(summary.active,5);
});

test("music extends a streak only with typing and does not change timed stats",()=>{
  const store={};
  const p=Stats.profile(store,"Меч");
  assert.equal(Stats.log(p,{song:true,hits:0,misses:0},0,100,false),false);
  assert.equal(Stats.summary(p).active,0);
  Stats.log(p,{...timed,song:true},150,50,false);
  assert.equal(Stats.summary(p).streak,1);
  assert.equal(Stats.summary(p).average,null);
  assert.equal(p.songs,1);
  Stats.log(p,timed,60,95,true);
  Stats.log(p,timed,33,88,false);
  Stats.log(p,{...timed,cuts:0},0,0,false);
  assert.equal(Stats.summary(p).average,31);
  assert.equal(Stats.summary(p).accuracy,61);
  assert.equal(p.seconds,90);
  assert.equal(p.cuts,4);
  assert.equal(Stats.profile(store,"МЕЧ"),p);
  assert.equal(Stats.profile(store,"constructor").count,0);
});

test("legacy peaks survive while per-player averages retain rounds beyond the recent chart",()=>{
  const store={records:{ru15:75},boards:{en30:[{name:"Player",wpm:89},{name:"Игрок",wpm:73}]}};
  assert.equal(Stats.peak(store,"игрок"),75);
  assert.equal(Stats.peak(store,"PLAYER"),89);
  const p=Stats.profile(store,"Игрок");
  assert.equal(Stats.summary(p).average,null);
  for(let i=1;i<=50;i++) Stats.log(p,timed,i,90,true);
  const saved=Stats.profile(JSON.parse(JSON.stringify(store)),"Игрок");
  assert.equal(saved.recent.length,30);
  assert.equal(saved.recent[0].wpm,21);
  assert.equal(Stats.summary(saved).average,25.5);
  assert.equal(saved.count,50);
});

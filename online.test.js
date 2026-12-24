"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const Common=require("./common.js");
const {Round,generateWords}=require("./round.js");
const fs=require("node:fs");

for(const lang of ["ru","en"]) test(lang+" frequent deck has 200 unique words and no close repeats",()=>{
  const deck=Common.lists[lang];
  assert.equal(deck.length,200);
  assert.equal(new Set(deck).size,200);
  assert.ok(deck.every(w=>(lang==="ru" ? /^[а-яё]+$/ : /^[a-z]+$/).test(w)));
  const expected=lang==="ru" ? [8,22,35,37,39,30,14,9,2,3,0,1] : [2,18,34,76,37,17,12,4];
  assert.deepEqual(expected.map((_,i)=>deck.filter(w=>w.length===i+1).length),expected);
  assert.deepEqual(Common.deal(deck,42),Common.deal(deck,42));
  for (const len of ["short","medium","long","all"]) {
    const words=generateWords(lang,false,len,"common");
    assert.equal(words.length,400);
    for(let i=1;i<words.length;i++) assert.ok(!words.slice(Math.max(0,i-6),i).includes(words[i]));
  }
});

test("race returns undo the old mark and server uses the same deadline credit",async()=>{
  const {score}=await import("./online/worker.mjs");
  const r=new Round("ru",15,false,"all","common");
  const attempt={lang:"ru",seconds:15,seed:1234};
  r.words=Common.deal(Common.lists.ru,attempt.seed);
  r.ranked={marks:""};
  r.type("?",0);r.type(" ",250);
  r.backspace(300);r.backspace(350);
  for(const c of r.target+" ") r.type(c,420);
  for(const c of r.target) r.type(c,500);
  const stats=r.stats(15000);
  r.commit(false);
  assert.equal(r.ranked.marks,"12");
  const body={marks:r.ranked.marks,hits:r.hits,misses:r.misses};
  assert.deepEqual(score(attempt,body),{wpm:stats.wpm,accuracy:stats.accuracy,cuts:2});
  for(const bad of [{hits:-1},{marks:"21"},{marks:"9"},{marks:"1".repeat(444)},{misses:1.6}])
    assert.equal(score(attempt,{...body,...bad}),null);
});

// Exercise the actual migration, FK deletion and one-time tickets without a live account.
test("online best score, nickname ownership, isolated boards, replay and removal",async()=>{
  const {DatabaseSync}=require("node:sqlite");
  const db=new DatabaseSync(":memory:");
  db.exec(fs.readFileSync(__dirname+"/online/schema.sql","utf8"));
  const env={DB:{
    prepare(sql) {
      const stmt=db.prepare(sql);
      return {bind(...args){return {first:()=>stmt.get(...args),
        all:()=>({results:stmt.all(...args),meta:{changes:db.prepare("SELECT changes() n").get().n}})};}};
    },
    batch:list=>list.map(stmt=>stmt.all())
  }};
  const api=(await import("./online/worker.mjs")).default;
  const call=async(path,payload,letter="b")=>{
    const req=new Request("https://test.invalid/v1/"+path,payload?{method:"POST",
      headers:{authorization:"Bearer "+letter.repeat(64)},body:JSON.stringify(payload)}:{});
    return (await api.fetch(req,env)).json();
  };
  const entry={name:"Зима",lang:"ru",seconds:15};
  const run=async(marks,letter="b",name=entry.name,early=false)=>{
    const {ticket}=await call("start",{...entry,name},letter);
    if(!early) db.exec("UPDATE attempts SET issued=issued-15000");
    const result={ticket,marks,hits:90,misses:10};
    const saved=await call("finish",result,letter);
    assert.equal((await call("finish",result,letter)).error,"expired");
    return saved;
  };
  assert.equal((await run("1111","b","Зима",true)).error,"expired");
  const first=await run("111111");
  assert.ok(first.record);
  assert.equal((await call("start",{...entry,name:"зИМа"},"c")).error,"taken");
  assert.equal((await run("1")).record,false);
  const board="board?lang=ru&seconds=15";
  assert.deepEqual((await call(board)).rows,[{name:entry.name,...first.best}]);
  assert.deepEqual((await call("board?lang=en&seconds=15")).rows,[]);
  assert.deepEqual((await call("board?lang=ru&seconds=60")).rows,[]);
  await call("remove",{},"c");
  assert.equal((await call(board)).rows.length,1);
  await call("remove",{});
  assert.equal((await call(board)).rows.length,0);
  db.close();
});

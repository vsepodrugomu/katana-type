"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const Match=require("./match.js");
const {Round}=require("./round.js");
const {deal,lists}=require("./common.js");

test("room mode limits and bounded song descriptors",()=>{
  const base={lang:"en",seconds:30};
  assert.equal(Match.limit("duel"),2);
  for(const mode of ["party","race","track"]) assert.equal(Match.limit(mode),6);
  assert.ok(Match.validConfig({...base,mode:"duel"}));
  assert.ok(!Match.validConfig({...base,mode:"constructor"}));
  assert.ok(!Match.validConfig({...base,mode:"race",seconds:0}));
  const track={...base,mode:"track",title:"Test",duration:11,size:99999};
  assert.ok(Match.validConfig(track));
  for (const bad of [{duration:Infinity},{duration:1201},{size:-1},{size:Match.maxBytes+1},{title:[]}])
    assert.ok(!Match.validConfig({...track,...bad}));
});
test("reject malformed remote text and nonmonotone cue times",()=>{
  const data={words:["один","two"],starts:[0,1000],ends:[1000,2000],offset:0,lower:true};
  assert.ok(Match.validText(data,2));
  for(const bad of [{words:[" "]},{words:["ok","two words"]},{starts:[5,4]},{ends:[999]},{ends:[100,100]},
    {ends:[1000,NaN]},{starts:[0,"1500"]},{offset:1e6},{starts:[-1,2]}])
    assert.ok(!Match.validText({...data,...bad},2));
});
test("monotonic clock ignores queue spikes and invalid replies",()=>{
  const c=new Match.Clock();
  c.add(1,1,0);
  c.add(1,1,5000);
  c.add(100,610,120);
  c.add(200,710,220);
  assert.equal(c.ready,false);
  c.add(300,810,320);
  c.add(400,910,1150);
  assert.ok(c.ready);
  assert.equal(c.offset,500);
  assert.equal(c.ping,20);
  assert.equal(5000-c.offset,4500);
  assert.deepEqual(Match.correction(-14),{seek:false,rate:1});
  assert.ok(Match.correction(80).rate>1);
  assert.ok(Match.correction(-80).rate<1);
  assert.equal(Match.correction(-480).seek,true);
});
test("race has exactly 50 reproducible targets, with no solo refills",()=>{
  for (const lang of ["en","ru"]) {
    const r=new Round(lang,600,false,"all","common");
    r.match={mode:"race"};
    r.words=deal(lists[lang],42345,50);
    const words=deal(lists[lang],42345,50);
    for(const word of words) {
      assert.equal(r.target,word);
      for (const c of word) r.type(c,100,r.index===49);
      if (r.entry) r.type(" ",101,false);
    }
    assert.equal(r.cuts,50);
    assert.equal(r.words.length,50);
    assert.equal(r.target,undefined);
  }
});
test("race uses elapsed time, not packet arrival. Tracks use words, timed modes use speed",()=>{
  const a={cuts:50,wpm:72,accuracy:99,ms:40100},b={cuts:50,wpm:71,accuracy:96,ms:40000};
  assert.ok(Match.validScore(a));
  for (const bad of [{cuts:-1},{ms:Infinity},{accuracy:101},{wpm:1.2}]) assert.ok(!Match.validScore({...a,...bad}));
  assert.ok(Match.compare("race",a,b)>0);
  assert.ok(Match.compare("party",a,b)<0);
  assert.ok(Match.compare("duel",a,{...b,wpm:a.wpm})<0);
  assert.ok(Match.compare("track",a,{...b,cuts:51})>0);
  assert.equal(Match.compare("race",a,a),0);
  assert.ok(Match.compare("race",a,{...b,out:true})<0);
});

test("clock drift corrections are gradual and tolerate jitter",()=>{
  const clock=new Match.Clock();
  for(let i=0;i<5;i++) clock.add(i*100,i*100+1005,i*100+10);
  assert.equal(clock.follow(999),999);
  assert.equal(clock.follow(980),982);
  assert.equal(clock.follow(1030),1028);
  assert.equal(Match.correction(12).rate,1);
  assert.ok(Match.correction(90).rate>Match.correction(20).rate);
  assert.ok(Match.correction(-120).seek);
});

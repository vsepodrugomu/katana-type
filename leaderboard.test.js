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

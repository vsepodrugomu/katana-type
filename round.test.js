const test = require("node:test");
const assert = require("node:assert/strict");
const { Round, generateWords } = require("./round.js");

for (const lang of ["ru", "en"]) {
  test(lang + " dictionary has at least 50000 unique playable words and complete length filters", () => {
    const all = generateWords(lang);
    const alphabet = lang === "ru" ? /^[а-яё]+$/ : /^[a-z]+$/;
    assert.ok(all.every(w => alphabet.test(w)));
    assert.ok(all.length >= 50000);
    assert.ok(all.every(w => w.length <= 12));
    assert.equal(generateWords(lang,false,"all","basic").length,lang === "ru" ? 1725 : 1839);
    assert.equal(new Set(all).size, all.length);
    const short = generateWords(lang, false, "short");
    const medium = generateWords(lang, false, "medium");
    const long = generateWords(lang, false, "long");
    assert.ok(short.every(w => w.length <= 4));
    assert.ok(medium.every(w => w.length === 5 || w.length === 6));
    assert.ok(long.every(w => w.length >= 7));
    assert.deepEqual(new Set([...short,...medium,...long]),new Set(all));
    const round = new Round(lang,15,false,"long");
    for (let i=0; i<long.length+5; i++) {
      assert.ok(round.target.length >= 7);
      for (const c of round.target) round.type(c,i,true);
    }
  });
}

for (const seconds of [15,30,60]) {
  test("First letter starts the " + seconds + " second timer, deadline excludes input", () => {
    const round = new Round("ru", seconds, true);
    round.type(" ", 55);
    assert.equal(round.start, null);
    round.type("к", 100);
    const end = 100 + seconds * 1000;
    assert.equal(round.stats(end - 1).left, 1);
    round.type("а", end);
    assert.equal(round.entry, "к");
    assert.equal(round.stats(end + 1).left, 0);
  });
}

test("A corrected mistake still affects accuracy", () => {
  const round = new Round("ru", 15, true);
  round.type("я", 0);
  round.entry = round.entry.slice(0, -1);
  for (const c of round.target) round.type(c, 500);
  assert.equal(round.type(" ", 1000), "cut");
  assert.equal(round.cuts, 1);
  assert.deepEqual(round.stats(15000), { left:0, wpm:6, accuracy:88 });
});

test("A skipped word resets the streak and earns no credit", () => {
  const round = new Round("en", 30, true);
  for (const c of "katana wind ") round.type(c, 500);
  round.type("s", 600);
  assert.equal(round.type(" ", 800), "skip");
  assert.equal(round.credit, 12);
  assert.equal(round.best, 2);
  assert.equal(round.streak, 0);
  assert.equal(round.target, "moon");
});

test("Partial, wrong and extra letters never add WPM, including at the deadline", () => {
  for (const auto of [true, false]) {
    for (const entry of ["ката", "каташа", "ка.ана", "к1тана", "кятанар"]) {
      const round = new Round("ru", 15, true);
      for (const c of entry) round.type(c, 0, auto);
      assert.equal(round.stats(1000).wpm, 0);
      assert.equal(round.stats(15000).wpm, 0);
      assert.equal(round.type(" ", 12000, auto), "skip");
      assert.equal(round.credit, 0);
      assert.equal(round.cuts, 0);
    }
  }
});

test("Only an exact unconfirmed word gets credit at timeout", () => {
  const round = new Round("ru", 15, true);
  for (const c of "катана") round.type(c, 0);
  assert.equal(round.stats(15000).wpm, 5);
  round.type("х", 14000);
  assert.equal(round.stats(15000).wpm, 0);
});

test("Auto-cut advances on the final letter even after a full dictionary", () => {
  const round = new Round("ru", 60);
  for (let i = 0; i < 500; i++) {
    for (const ch of round.target) round.type(ch, i, true);
    round.type(" ", i, true);
    assert.equal(round.index, i+1);
    assert.ok(round.target);
  }
  assert.equal(round.cuts, 500);
  assert.equal(round.stats(60000).accuracy, 100);
});

for (const lang of ["ru","en"]) {
  test(lang+" mixed rounds keep 2–4 words between numbers, including after a refill",()=>{
    for (const [seconds,filter] of [[15,"short"],[30,"medium"],[60,"long"]]) {
      const round=new Round(lang,seconds,false,filter,"basic",true);
      const original=round.words.length;
      let gap=0, numbers=0;
      for(let i=0;i<original+20;i++) {
        const word=round.target;
        if (/^(0|[1-9][0-9]{0,3})$/.test(word)) {
          assert.ok(gap>=2 && gap<=4);
          gap=0;
          numbers++;
        } else {
          assert.match(word,lang==="ru" ? /^[а-яё]+$/ : /^[a-z]+$/);
          assert.ok(filter==="long" ? word.length>=7 : filter==="short" ? word.length<=4 : [5,6].includes(word.length));
          gap++;
        }
        for(const c of word) round.type(c,i,true);
      }
      assert.ok(numbers>0);
      assert.equal(round.cuts,original+20);
      assert.equal(round.stats(10000).accuracy,100);
    }
  });
}

test("only exact numbers earn credit, on space or at the deadline",()=>{
  const round=new Round("en",15,false,"all","basic",true);
  round.index=round.words.findIndex(w=>/^[0-9]/.test(w));
  const digits=round.target;
  for (const c of digits+"0 ") round.type(c,0);
  assert.equal(round.credit,0);
  assert.equal(round.cuts,0);
  assert.ok(round.misses>0);
  round.index--;
  for (const c of digits) round.type(c,100);
  assert.equal(round.stats(15000).wpm,Math.round(digits.length*.8));
  assert.equal(round.type(" ",500),"cut");
  assert.equal(round.credit,digits.length+1);
});

const NumberPhrases=require("./numbers.js");
test("quantity forms include teens, compound numbers, English irregulars and abbreviations",()=>{
  const forms=["день","дня","дней"];
  for (const n of [1,21,101,1001]) assert.equal(NumberPhrases.noun("ru",n,forms),"день");
  for (const n of [2,3,4,22,103,2024]) assert.equal(NumberPhrases.noun("ru",n,forms),"дня");
  for (const n of [0,5,11,12,13,14,111,1012,9999]) assert.equal(NumberPhrases.noun("ru",n,forms),"дней");
  assert.equal(NumberPhrases.noun("ru",21,["минуту","минуты","минут"]),"минуту");
  assert.equal(NumberPhrases.noun("en",1,["mouse","mice"]),"mouse");
  assert.equal(NumberPhrases.noun("en",21,["mouse","mice"]),"mice");
  assert.equal(NumberPhrases.noun("ru",31,["км"]),"км");
});

for(const lang of ["ru","en"]) {
  test(lang+" number phrases draw complete contexts without replacement and respect all filters",()=>{
    for (const length of ["all","short","medium","long"]) {
      for (const pack of ["basic","full"]) {
        const templates=NumberPhrases.templates(lang,length,pack);
        assert.ok(templates.length>=4);
        const generate=NumberPhrases.generator(lang,length,pack);
        const seen=new Set();
        for (let i=0;i<templates.length;i++) {
          const line=generate();
          const lead=line.slice(0,-2).join(" ");
          const count=Number(line.at(-2));
          const item=templates.find(t=>t.lead.join(" ")===lead &&
            NumberPhrases.noun(lang,count,t.units)===line.at(-1));
          assert.ok(item,line.join(" "));
          assert.ok(!seen.has(item));
          seen.add(item);
          assert.ok(count>=item.min && count<=item.max && Number.isInteger(count));
          for (const w of [...line.slice(0,-2),line.at(-1)]) {
            assert.match(w,lang==="ru" ? /^[а-яё]+$/ : /^[a-z]+$/);
            if (length==="short") assert.ok(w.length<=4);
            if (length==="medium") assert.ok([5,6].includes(w.length));
            if (length==="long") assert.ok(w.length>=7);
          }
        }
      }
    }
  });
  test(lang+" phrase boundaries and quantities survive rapid typing and replenishment",()=>{
    const r=new Round(lang,60,false,"all","full",true);
    for(let i=0;i<160;i++) {
      const start=r.index;
      assert.ok(r.phraseStarts.has(start));
      const next=r.words.findIndex((w,j)=>j>start && r.phraseStarts.has(j));
      assert.ok(next-start===4 || next-start===5);
      assert.match(r.words[next-2],/^[0-9]{1,4}$/);
      for(const token of r.words.slice(start,next))
        for(const c of token+" ") r.type(c,i,false);
      assert.equal(r.cuts,next);
    }
  });
}

test("Backspace reopens one confirmed entry, keeps errors and restores credit and streak",()=>{
  const r=new Round("en",30,true);
  for(const c of "katana win s") r.type(c,0);
  assert.equal(r.streak,0);
  assert.equal(r.backspace(1),"erase");
  assert.equal(r.backspace(2),"return");
  assert.equal(r.target,"wind");
  assert.equal(r.entry,"win");
  assert.equal(r.streak,1);
  assert.equal(r.misses,1);
  for(const c of "d ") r.type(c,20);
  assert.equal(r.credit,12);
  assert.equal(r.cuts,2);
  assert.equal(r.best,2);
  r.backspace(22);
  assert.deepEqual([r.best,r.cuts,r.credit,r.streak],[1,1,7,1]);
  r.type(" ",24);
  assert.deepEqual([r.best,r.cuts,r.credit,r.streak],[2,2,12,2]);
  assert.equal(r.backspace(30000),undefined);
});

test("Empty space is ignored and completing the next word closes the return window",()=>{
  const r=new Round("ru",15,true);
  for(const c of "к    ветер") r.type(c,10);
  assert.equal(r.index,1);
  for(let i=0;i<8;i++) r.backspace(50);
  assert.equal(r.target,"ветер");
  assert.equal(r.entry,"");
  assert.equal(r.credit,0);
});

for (const lang of ["en","ru"]) test(lang+" mixed dictionary gives four familiar words in each five without duplicates",()=>{
  for (const length of ["all","short","medium","long"]) {
    const familiar=new Set(generateWords(lang,false,length,"basic"));
    const all=new Set(generateWords(lang,false,length));
    const batch=generateWords(lang,true,length,"mixed");
    assert.ok(batch.length>=80);
    assert.equal(new Set(batch).size,batch.length);
    assert.ok(batch.every(w=>all.has(w) && (familiar.has(w) || w.length<=8)));
    for(let i=0;i<batch.length;i+=5)
      assert.equal(batch.slice(i,i+5).filter(w=>familiar.has(w)).length,4);
  }
});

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
    assert.equal(generateWords(lang,false,"all","basic").length,lang === "ru" ? 1500 : 1533);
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

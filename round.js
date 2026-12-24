"use strict";

const basic = typeof module !== "undefined" ? require("./vocabulary.js") : vocabulary;
const extra = typeof module !== "undefined" ? require("./words.js") : extendedVocabulary;
const dictionary = {ru:basic.ru.concat(extra.ru), en:basic.en.concat(extra.en)};
const filtered = new Map();

function wordPool(lang, length, pack = "full") {
  const key = [lang,length,pack].join("/");
  if (!filtered.has(key)) {
    let list = (pack === "basic" ? basic : dictionary)[lang];
    if (length === "short") list = list.filter(w => w.length <= 4);
    if (length === "medium") list = list.filter(w => w.length >= 5 && w.length <= 6);
    if (length === "long") list = list.filter(w => w.length >= 7);
    filtered.set(key,list);
  }
  return filtered.get(key);
}

function generateWords(lang, intro = false, length = "all", pack = "full") {
  const words = wordPool(lang, length, pack).slice();
  const fixed = intro && length === "all" ? 4 : 0;
  for (let i = words.length - 1; i > fixed; i--) {
    const j = fixed + Math.floor(Math.random() * (i - fixed + 1));
    [words[i], words[j]] = [words[j], words[i]];
  }
  return words;
}

class TypingRound {
  constructor(words, duration) {
    this.words = words;
    this.duration = duration;
    this.start = null;
    this.index = 0;
    this.entry = "";
    this.hits = 0;
    this.misses = 0;
    this.credit = 0;
    this.cuts = 0;
    this.streak = 0;
    this.best = 0;
  }

  get target() { return this.words[this.index]; }
  get exact() { return this.entry === this.target; }

  elapsed(now) {
    return this.start === null ? 0 : Math.min(this.duration, now - this.start);
  }

  type(char, now, auto) {
    if (this.elapsed(now) >= this.duration) return;
    if (char === " ") {
      if (!this.entry) return;
      if (this.exact) this.hits++;
      else this.misses++;
      return this.commit(true);
    }
    if (this.entry.length >= this.target.length + 6) return;
    this.start ??= now;
    if (char === this.target[this.entry.length]) this.hits++;
    else this.misses++;
    this.entry += char;
    if (auto && this.exact) return this.commit(false);
  }

  commit(space) {
    const correct = this.exact;
    if (correct) {
      this.cuts++;
      this.streak++;
      this.best = Math.max(this.best, this.streak);
      this.credit += this.entry.length + Number(space);
    } else {
      this.streak = 0;
    }
    this.index++;
    this.entry = "";
    return correct ? "cut" : "skip";
  }

  stats(now) {
    const elapsed = this.elapsed(now);
    const attempts = this.hits + this.misses;
    // At the deadline the last complete word counts even without a space.
    const pending = elapsed === this.duration && this.exact ? this.entry.length : 0;
    return {
      left: this.duration - elapsed,
      wpm: Math.round((this.credit + pending) * 12000 / Math.max(1000, elapsed)),
      accuracy: attempts ? Math.round(this.hits * 100 / attempts) : 100
    };
  }
}

// Insert a number after two to four words, keeping the word filters intact.
function mixedWords(words,tail=0) {
  const mixed=[];
  let untilNumber=Math.max(0,2+Math.floor(Math.random()*3)-tail);
  for (const word of words) {
    if (!untilNumber) {
      const digits=1+Math.floor(Math.random()*4);
      const min=digits===1 ? 0 : 10**(digits-1);
      mixed.push(String(min+Math.floor(Math.random()*(10**digits-min))));
      untilNumber=2+Math.floor(Math.random()*3);
    }
    mixed.push(word);
    untilNumber--;
  }
  return mixed;
}

class Round extends TypingRound {
  constructor(lang, seconds, intro, length = "all", pack = "full", numbers = false) {
    const words=generateWords(lang, intro, length, pack);
    super(numbers ? mixedWords(words) : words, seconds * 1000);
    this.numbers=numbers;
    this.lang = lang;
    this.length = length;
    this.pack = pack;
  }

  commit(space) {
    const result = super.commit(space);
    if (this.words.length - this.index < 80) {
      const words=generateWords(this.lang, false, this.length, this.pack);
      let tail=0;
      if (this.numbers) {
        while (tail<4 && !/^[0-9]/.test(this.words.at(-1-tail))) tail++;
      }
      this.words = this.words.concat(this.numbers ? mixedWords(words,tail) : words);
    }
    return result;
  }
}

if (typeof module !== "undefined") module.exports = { Round, TypingRound, generateWords };

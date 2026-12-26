"use strict";

const basic = typeof module !== "undefined" ? require("./vocabulary.js") : vocabulary;
const extra = typeof module !== "undefined" ? require("./words.js") : extendedVocabulary;
const dictionary = {ru:basic.ru.concat(extra.ru), en:basic.en.concat(extra.en)};
const filtered = new Map();
const frequent = typeof module!=="undefined" ? require("./common.js") : CommonWords;

function wordPool(lang, length, pack = "full") {
  const key = [lang,length,pack].join("/");
  if (!filtered.has(key)) {
    if (pack==="mixed") {
      const both=wordPool(lang,length,"basic").concat(wordPool(lang,length,"extra"));
      filtered.set(key,both);
      return both;
    }
    let list = (pack==="common" ? frequent.lists : pack === "basic" ? basic : pack==="extra" ? extra : dictionary)[lang];
    if (pack==="extra") list=list.filter(w=>w.length<=8);
    if (length === "short") list = list.filter(w => w.length <= 4);
    if (length === "medium") list = list.filter(w => w.length >= 5 && w.length <= 6);
    if (length === "long") list = list.filter(w => w.length >= 7);
    filtered.set(key,list);
  }
  return filtered.get(key);
}

function generateWords(lang, intro = false, length = "all", pack = "full") {
  if (pack==="common") return frequent.deal(wordPool(lang,length,pack),Math.floor(Math.random()*4294967296));
  if (pack==="mixed") {
    const easy=generateWords(lang,intro,length,"basic");
    const harder=wordPool(lang,length,"extra").slice();
    const result=[];
    // Deal one varied word per five, with at least two familiar words between them.
    for(let i=0;i+4<=easy.length;i+=4) {
      const group=easy.slice(i,i+4);
      const at=Math.floor(Math.random()*harder.length);
      const word=harder[at];
      harder[at]=harder[harder.length-1];
      harder.pop();
      // Keep the four fixed tutorial words intact.
      const place=intro && i<8 ? (i===0 ? 4 : 2) : 1+Math.floor(Math.random()*3);
      group.splice(place,0,word);
      result.push(...group);
    }
    return result;
  }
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
    this.previous = null;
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
    if (this.exact) this.previous=null;
    if (auto && this.exact) return this.commit(false);
  }

  backspace(now) {
    if (this.elapsed(now)>=this.duration) return;
    if (this.entry) {
      this.entry=this.entry.slice(0,-1);
      return "erase";
    }
    if (!this.previous) return;
    // Keep actual keystrokes in accuracy, undo only the provisional result.
    Object.assign(this,this.previous);
    if(this.ranked) this.ranked.marks=this.ranked.marks.slice(0,-1);
    this.previous=null;
    return "return";
  }

  commit(space) {
    const correct = this.exact;
    const {index,entry,cuts,credit,streak,best}=this;
    if(this.ranked) this.ranked.marks+=correct ? (space ? "1":"2") : "0";
    this.previous=space ? {index,entry,cuts,credit,streak,best} : null;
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

const phrases = typeof module !== "undefined" ? require("./numbers.js") : NumberPhrases;

class Round extends TypingRound {
  constructor(lang, seconds, intro, length = "all", pack = "full", numbers = false) {
    super(numbers ? [] : generateWords(lang, intro, length, pack), seconds * 1000);
    this.numbers=numbers;
    this.lang = lang;
    this.length = length;
    this.pack = pack;
    if (numbers) {
      this.nextPhrase=phrases.generator(lang,length,pack);
      this.phraseStarts=new Set();
      this.addPhrases();
    }
  }

  addPhrases() {
    while (this.words.length-this.index<160) {
      this.phraseStarts.add(this.words.length);
      this.words.push(...this.nextPhrase());
    }
  }

  commit(space) {
    const result = super.commit(space);
    if (!this.match && this.words.length - this.index < 80) {
      if (this.numbers) this.addPhrases();
      else this.words=this.words.concat(generateWords(this.lang,false,this.length,this.pack));
    }
    return result;
  }
}

if (typeof module !== "undefined") module.exports = { Round, TypingRound, generateWords };

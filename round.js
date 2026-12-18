"use strict";

const dictionary = typeof module !== "undefined" ? require("./vocabulary.js") : vocabulary;

function wordPool(lang, length) {
  const list = dictionary[lang];
  if (length === "short") return list.filter(w => w.length <= 4);
  if (length === "medium") return list.filter(w => w.length >= 5 && w.length <= 6);
  if (length === "long") return list.filter(w => w.length >= 7);
  return list;
}

function generateWords(lang, intro = false, length = "all") {
  const words = wordPool(lang, length).slice();
  const fixed = intro && length === "all" ? 4 : 0;
  for (let i = words.length - 1; i > fixed; i--) {
    const j = fixed + Math.floor(Math.random() * (i - fixed + 1));
    [words[i], words[j]] = [words[j], words[i]];
  }
  return words;
}

class Round {
  constructor(lang, seconds, intro, length = "all") {
    this.lang = lang;
    this.duration = seconds * 1000;
    this.length = length;
    this.words = generateWords(lang, intro, length);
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
    if (this.words.length - this.index < 80) this.words.push(...generateWords(this.lang, false, this.length));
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

if (typeof module !== "undefined") module.exports = { Round, generateWords };

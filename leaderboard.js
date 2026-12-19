"use strict";

const Leaderboard = (() => {
  function nameOf(raw) {
    if (typeof raw !== "string") return "";
    const name = raw.normalize("NFC").trim().replace(/ +/g, " ");
    return /^[а-яёa-z0-9][а-яёa-z0-9 _-]{0,15}$/i.test(name) ? name : "";
  }

  function compare(a, b) {
    return b.wpm - a.wpm || b.accuracy - a.accuracy || b.cuts - a.cuts;
  }

  function record(list, entry) {
    const index = list.findIndex(r => r.name.toLowerCase() === entry.name.toLowerCase());
    if (index >= 0 && compare(entry, list[index]) >= 0) return false;
    if (index >= 0) list.splice(index,1);
    list.push(entry);
    list.sort(compare);
    return true;
  }

  return { nameOf, compare, record };
})();
if (typeof module !== "undefined") module.exports = Leaderboard;

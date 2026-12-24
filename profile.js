"use strict";

const PlayerStats = (() => {
  // Map local calendar dates to consecutive integers even across DST changes.
  const day = (date = new Date()) =>
    Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()) / 86400000;

  function profile(store,name) {
    const key = "player:" + name.toLowerCase();
    store.activity ??= {};
    return store.activity[key] ??= {
      days:{}, recent:[], count:0, speed:0, accuracy:0, seconds:0, cuts:0, songs:0
    };
  }

  function best(store,name,lang,seconds) {
    const key = lang + seconds;
    const player = name.toLowerCase();
    const row = store.boards[key]?.find(r=>r.name.toLowerCase()===player);
    const legacy = player==="игрок" ? store.records[key] || 0 : 0;
    return Math.max(legacy,row?.wpm || 0);
  }

  function peak(store,name) {
    return Math.max(...["ru","en"].flatMap(lang=>[15,30,60].map(sec=>best(store,name,lang,sec))));
  }

  function log(p,round,wpm,accuracy,isRecord,date = new Date()) {
    if (!round.hits && !round.misses) return false;
    const today = day(date);
    p.days[today] = (p.days[today] || 0) + 1;
    if (round.song) {
      p.songs++;
      return true;
    }
    const seconds = round.duration / 1000;
    p.count++;
    p.speed += wpm;
    p.accuracy += accuracy;
    p.cuts += round.cuts;
    p.seconds += seconds;
    p.recent.push({time:date.getTime(),lang:round.lang,seconds,wpm,accuracy,record:isRecord});
    if (p.recent.length>30) p.recent.shift();
    return true;
  }

  function summary(p,today = day()) {
    const dates = Object.keys(p.days).map(Number).filter(d=>d<=today).sort((a,b)=>a-b);
    let last, run=0, longest=0;
    for (const d of dates) {
      run = d===last+1 ? run+1 : 1;
      longest = Math.max(longest,run);
      last = d;
    }
    return {
      streak:last>=today-1 ? run : 0, longest, active:dates.length,
      average:p.count ? Math.round(p.speed/p.count*10)/10 : null,
      accuracy:p.count ? Math.round(p.accuracy/p.count*10)/10 : null
    };
  }
  return {day,profile,best,peak,log,summary};
})();
if (typeof module!=="undefined") module.exports = PlayerStats;

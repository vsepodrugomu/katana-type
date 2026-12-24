"use strict";

const PlayerStats = (() => {
  // Map local calendar dates to consecutive integers even across DST changes.
  const day = (date = new Date()) =>
    Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()) / 86400000;

  // A nickname can change without moving stats, legacy records or a Drive binding.
  const keyOf=name=>"player:"+name.toLowerCase();
  const nickname=(store,name)=>store.nicknames?.[keyOf(name)] ?? name;
  function findPlayer(store,name) {
    const id=name.toLowerCase();
    for (const [key,label] of Object.entries(store.nicknames || {}))
      if (label.toLowerCase()===id) return key.slice(7);
    for(const rows of Object.values(store.boards))
      for(const row of rows) if(row.name.toLowerCase()===id) return row.name;
    return Object.hasOwn(store.activity || {},keyOf(name)) || Object.hasOwn(store.nicknames || {},keyOf(name))
      || id==="игрок" ? name : null;
  }

  function profile(store,name) {
    const key = "player:" + name.toLowerCase();
    store.activity ??= {};
    return store.activity[key] ??= {
      days:{}, recent:[], count:0, speed:0, accuracy:0, seconds:0, cuts:0, songs:0
    };
  }

  const boardKey=(lang,seconds,numbers=false)=>lang+seconds+(numbers ? "-numbers" : "");

  function best(store,name,lang,seconds,numbers=false) {
    const key = boardKey(lang,seconds,numbers);
    const player = name.toLowerCase();
    const row = store.boards[key]?.find(r=>r.name.toLowerCase()===player);
    const legacy = player==="игрок" ? store.records[key] || 0 : 0;
    return Math.max(legacy,row?.wpm || 0);
  }

  function peak(store,name) {
    let high=0;
    for (const lang of ["ru","en"]) {
      for (const sec of [15,30,60])
        high=Math.max(high,best(store,name,lang,sec),best(store,name,lang,sec,true));
    }
    return high;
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
    p.recent.push({time:date.getTime(),lang:round.lang,numbers:!!round.numbers,seconds,wpm,accuracy,record:isRecord});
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
  // A Monday-first year view, with one column per calendar week.
  function calendar(days,today=day()) {
    const first=today-364;
    const offset=(new Date(first*86400000).getUTCDay()+6)%7;
    return Array.from({length:365},(_,i)=>{
      const date=first+i, count=days[date] || 0;
      const level=count>=7 ? 4 : count>=4 ? 3 : count>=2 ? 2 : count;
      return {date,count,level,week:Math.floor((i+offset)/7),weekday:(i+offset)%7};
    });
  }

  return {day,profile,nickname,findPlayer,keyOf,boardKey,best,peak,log,summary,calendar};
})();
if (typeof module!=="undefined") module.exports = PlayerStats;

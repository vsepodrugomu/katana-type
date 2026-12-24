"use strict";

// Keep the Drive format independent of global preferences and other local players.
const CloudData = (() => {
  const board = typeof module==="undefined" ? Leaderboard : require("./leaderboard.js");
  const profiles = typeof module==="undefined" ? PlayerStats : require("./profile.js");
  const keys=[];
  for (const lang of ["en","ru"]) for (const duration of [15,30,60])
    for (const numbers of [false,true]) keys.push(profiles.boardKey(lang,duration,numbers));

  function check(condition) {
    if (!condition) throw new Error("Invalid Katana Type save");
  }
  function number(n,max=Number.MAX_SAFE_INTEGER) {
    check(Number.isSafeInteger(n) && n>=0 && n<=max);
    return n;
  }
  function result(r) {
    return {wpm:number(r.wpm,100000),accuracy:number(r.accuracy,100),time:number(r.time,8640000000000000)};
  }
  function clean(data) {
    const {version,name,stats:p,bests,legacy}=data;
    check(version===1 && name && name===board.nameOf(name));
    check(Array.isArray(p.recent) && p.recent.length<=30 && p.days && typeof p.days==="object" && !Array.isArray(p.days));
    const stats={days:{},recent:[]};
    for (const k of ["count","speed","accuracy","seconds","cuts","songs"]) stats[k]=number(p[k]);
    const days=Object.entries(p.days);
    check(days.length<=15000);
    for (const [d,n] of days) {
      check(/^[1-9]\d{0,5}$/.test(d) && n>0);
      stats.days[d]=number(n);
    }
    for (const r of p.recent) {
      check(["ru","en"].includes(r.lang) && [15,30,60].includes(r.seconds));
      stats.recent.push({...result(r),lang:r.lang,seconds:r.seconds,numbers:!!r.numbers,record:!!r.record});
    }
    const save={version,name,stats,bests:{},legacy:{}};
    if (data.nickname!==undefined) {
      check(data.nickname && data.nickname===board.nameOf(data.nickname));
      save.nickname=data.nickname;
    }
    for (const key of keys) {
      const row=bests[key];
      if (row) save.bests[key]={...result(row),cuts:number(row.cuts)};
      if (name.toLowerCase()==="игрок" && legacy[key]) save.legacy[key]=number(legacy[key],100000);
    }
    return save;
  }

  function snapshot(store,name) {
    const bests={};
    for (const k of keys) {
      const row=store.boards[k]?.find(r=>r.name.toLowerCase()===name.toLowerCase());
      if (row) bests[k]={time:0,...row};
    }
    return clean({version:1,name,nickname:store.nicknames?.[profiles.keyOf(name)],stats:profiles.profile(store,name),bests,legacy:store.records});
  }

  function restore(store,data) {
    const {name,nickname,stats,bests,legacy}=clean(data);
    const id=name.toLowerCase();
    const owner=profiles.findPlayer(store,nickname || name);
    if (owner && owner.toLowerCase()!==id) throw Error("Ник уже занят другим местным игроком. Смените его перед загрузкой.");
    if (nickname) (store.nicknames ??= {})[profiles.keyOf(name)]=nickname;
    else if (store.nicknames) delete store.nicknames[profiles.keyOf(name)];
    store.player=name;
    store.activity ??= {};
    store.activity["player:"+id]=stats;
    for (const k of keys) {
      const list=(store.boards[k] || []).filter(r=>r.name.toLowerCase()!==id);
      if (bests[k]) board.record(list,{name,...bests[k]});
      store.boards[k]=list;
      if (id==="игрок") store.records[k]=legacy[k] || 0;
    }
  }

  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function decide(local,remote,base) {
    if (!remote) return base ? "missing" : "push";
    if (same(local,remote)) return "equal";
    if (same(local,base) && remote.name===local.name) return "pull";
    if (same(remote,base) && local.name===remote.name) return "push";
    return "choose";
  }
  return {clean,snapshot,restore,same,decide};
})();
if (typeof module!=="undefined") module.exports=CloudData;

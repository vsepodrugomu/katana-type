"use strict";

const Match=(()=>{
  const modes={duel:"Дуэль",race:"Гонка",party:"Комната друзей",track:"Общий трек"};
  const limit=mode=>mode==="duel"?2:6;
  const maxBytes=32*1024*1024, maxText=512*1024;
  const integer=(n,max)=>Number.isInteger(n) && n>=0 && n<=max;
  function validConfig(c) {
    return c && Object.hasOwn(modes,c.mode) && ["ru","en"].includes(c.lang) &&
      [15,30,60].includes(c.seconds) && (c.mode!=="track" ||
      (typeof c.title==="string" && c.title.length<=128 && integer(c.size,maxBytes) && c.size>0 &&
      Number.isFinite(c.duration) && c.duration>0 && c.duration<=1200));
  }
  function validText(t,duration) {
    const n=t?.words?.length;
    return Array.isArray(t?.words) && n>0 && n<=10000 && typeof t.lower==="boolean" &&
      Number.isFinite(t.offset) && Math.abs(t.offset)<=30000 &&
      [t.starts,t.ends].every(a=>Array.isArray(a) && a.length===n && a.every((v,i)=>
        Number.isFinite(v) && v>=0 && v<=duration*1000+30000 && (!i || v>=a[i-1]))) &&
      t.words.every((w,i)=>typeof w==="string" && w.length>0 && w.length<=128 &&
        !/[\s\p{Cc}]/u.test(w) && t.ends[i]>t.starts[i]);
  }
  function validScore(s) {
    return s && integer(s.cuts,10000) && integer(s.wpm,10000) &&
      integer(s.accuracy,100) && integer(s.ms,1200001);
  }
  // Estimate host time on the guest's monotonic clock. Ignore queued samples.
  class Clock {
    samples=[];
    add(sent,host,received) {
      const rtt=received-sent;
      if (!(rtt>=0 && rtt<=3000 && Number.isFinite(host))) return;
      this.samples.push({rtt,offset:host-(sent+received)/2});
      if (this.samples.length>12) this.samples.shift();
      const best=this.samples.slice().sort((a,b)=>a.rtt-b.rtt).slice(0,3);
      this.offset=best.map(s=>s.offset).sort((a,b)=>a-b)[Math.floor(best.length/2)];
      this.ping=Math.round(best[0].rtt);
    }
    // Slowly follow changes in clock offset, without reacting to network jitter.
    follow(offset) {
      if (!this.ready || !Number.isFinite(offset)) return this.offset;
      const delta=this.offset-offset;
      return Math.abs(delta)<3 ? offset : offset+Math.max(-2,Math.min(2,delta*.2));
    }
    get ready() { return this.samples.length>=3; }
  }
  function compare(mode,a,b) {
    if (!!a.out!==!!b.out) return a.out?1:-1;
    if (mode==="race") return b.cuts-a.cuts || (a.cuts===50 ? a.ms-b.ms : 0) || b.accuracy-a.accuracy;
    return (mode==="track" ? b.cuts-a.cuts : b.wpm-a.wpm) || b.accuracy-a.accuracy || b.cuts-a.cuts;
  }
  function correction(delta) {
    if (Math.abs(delta)>100) return {seek:true,rate:1};
    const speed=Math.max(-.025,Math.min(.025,delta/1400));
    return {seek:false,rate:Math.abs(delta)<16?1:1+Math.round(speed*1000)/1000};
  }
  return {modes,limit,maxBytes,maxText,validConfig,validText,validScore,Clock,compare,correction};
})();
if (typeof module!=="undefined") module.exports=Match;

"use strict";

const Lyrics = (() => {
  const Base = typeof module !== "undefined" ? require("./round.js").TypingRound : TypingRound;
  const stamp = /(\d{1,4}):([0-5]?\d(?:[.,:]\d{1,3})?)/;
  const square = new RegExp("\\[" + stamp.source + "\\]", "g");
  const inline = new RegExp("<" + stamp.source + ">");
  const token = new RegExp(inline.source + "|\\s+|[^\\s<]+|<","g");
  const time = match => Math.round((Number(match[1]) * 60 + Number(match[2].replace(/[,:]/, "."))) * 1000);

  function clean(text, {lower, strip}) {
    text = text.normalize().replace(/[\u200b-\u200f\ufeff]/g,"");
    if (strip) text = text.replace(/[\p{P}\p{S}]/gu, "");
    return lower ? text.toLowerCase() : text;
  }

  // Word-level timestamps win over line timestamps. Join timed syllables
  // inside a word so the player never needs a space in the middle.
  function subtitleText(raw) {
    if (!raw.includes("-->")) return raw;
    const cue=/^(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s+-->\s+(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})/;
    const ms=(m,i)=>(((Number(m[i] || 0)*60+Number(m[i+1]))*60+Number(m[i+2]))*1000+Number(m[i+3]));
    const tag=t=>"["+Math.floor(t/60000)+":"+((t%60000)/1000).toFixed(3).padStart(6,"0")+"]";
    const lines=[];
    for(const block of raw.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").split(/\n[ \t]*\n+/)){
      const rows=block.trim().split("\n");
      const at=rows.findIndex(s=>cue.test(s));
      if(at<0) continue;
      const match=rows[at].match(cue),start=ms(match,1),end=ms(match,5);
      const text=rows.slice(at+1).join(" ").replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&nbsp;/g," ").trim();
      if(end>start && text) lines.push({start,end,text});
    }
    if (!lines.length) return raw;
    lines.sort((a,b)=>a.start-b.start);
    return lines.map(({start,end,text},i)=>tag(start)+" "+text+(end<(lines[i+1]?.start ?? Infinity) ? "\n"+tag(end):"")).join("\n");
  }

  function parse(raw, duration, options) {
    raw=subtitleText(raw);
    const groups = [];
    let timed = false, offset = 0, count = 0;
    const add = (at, words) => {
      count += words.length;
      if (count > 20000 || groups.length > 30000) throw new RangeError("Длина текста");
      groups.push({at,words});
      if (at !== null) timed = true;
    };
    for (const line of raw.split(/\r\n?|\n/)) {
      const shift = line.match(/^\s*\[offset:\s*([+-]?\d{1,8})\]/i);
      if (shift) offset = Number(shift[1]);
      const text = line.replace(square,"").replace(/^\s*\[[^\]]+\]\s*$/, "")
        .replace(/^\s*\[(?:куплет|припев|бридж|интро|аутро|verse|pre-chorus|chorus|bridge|intro|outro)[^\]]*\]\s*/i,"").trim();
      const anchors = Array.from(line.matchAll(square), time);
      if (inline.test(text)) {
        let at = anchors[0] ?? null, pending = null, word = "", list = [];
        function flush() {
          const value = clean(word,options);
          if (value) list.push(value);
          word = "";
        }
        for (const match of text.matchAll(token)) {
          if (match[1]) pending = time(match);
          else if (/^\s/.test(match[0])) flush();
          else {
            if (!word && pending !== null) {
              if (list.length) add(at,list);
              list = [];
              at = pending;
            }
            pending = null;
            word += match[0];
          }
        }
        flush();
        if (list.length) add(at,list);
        if (pending !== null) add(pending,[]);
      } else {
        const words = clean(text, options).split(/\s+/).filter(Boolean);
        if (anchors.length) for (const at of anchors) add(at,words);
        else if (words.length) add(null,words);
      }
    }

    // Group untimed runs by their preceding timestamp. An empty timed
    // line marks the start of an instrumental break.
    const blocks = [];
    for (const group of groups) {
      if (group.at === null && blocks.length) blocks.at(-1).words.push(...group.words);
      else blocks.push({at:group.at === null ? 0 : group.at - offset, words:group.words.slice()});
    }
    blocks.sort((a,b) => a.at - b.at);
    // A standard LRC often omits the cue for an instrumental passage.
    // Estimate a normal line length from the other lines in this recording.
    const weights=blocks.map(block=>block.words.reduce((n,w)=>n+w.length+2,0));
    const rates=[];
    for (let i=0;i<blocks.length-1;i++) {
      if (!weights[i]) continue;
      const rate=(blocks[i+1].at-blocks[i].at)/weights[i];
      if (rate>=15 && rate<=300) rates.push(rate);
    }
    rates.sort((a,b)=>a-b);
    const typical=rates.length>=3 ? rates[Math.floor(rates.length/2)] : 0;
    const words = [], starts = [], ends = [];
    for (const [i,block] of blocks.entries()) {
      const end = Math.min(duration,blocks[i+1]?.at ?? duration);
      let span = end - block.at;
      if (span <= 0 || !block.words.length) continue;
      const weight=weights[i];
      const expected=weight*typical;
      if (typical && (!blocks[i+1] || weights[i+1]) && span>Math.max(9000,expected*2.5))
        span=Math.max(1200,expected);
      let used = 0;
      for (const w of block.words) {
        const start = block.at + span * used / weight;
        used += w.length + 2;
        const stop = block.at + span * used / weight;
        if (stop <= 0) continue;
        words.push(w);
        starts.push(Math.max(0,start));
        ends.push(stop);
      }
    }
    return {words,starts,ends,timed};
  }

  class SongRound extends Base {
    constructor(song) {
      super(song.words, song.audio.duration * 1000);
      this.song = song;
      this.start = 0;
      this.from=0;
      this.spent=0;
      this.firstWord=0;
      this.assisted=!!song.autoType || song.mode==="watch";
    }

    elapsed() {
      return this.song.audio.ended ? this.duration : Math.min(this.duration, this.song.audio.currentTime * 1000);
    }

    get autoTyping() { return !this.match && this.song.autoType===true; }

    setAutoTyping(on) {
      if (this.match) return;
      this.song.autoType=on;
      // Switching back to manual is practice until the next fresh start.
      this.assisted ||= on;
      this.previous=null;
      this.entry="";
      this.index=Math.min(this.cue(),this.words.length-1);
    }

    // Sample the playhead instead of scheduling timers for individual keys.
    // The last letter stays visible for one beat of the word before the cut.
    autoPrefix(index,now) {
      const start=this.song.starts[index],end=this.song.ends[index];
      if (!(now>=start && now<end)) return "";
      const word=this.words[index];
      const length=1+Math.floor((now-start)*word.length/(end-start));
      return word.slice(0,length);
    }

    // The correction belongs to the lyrics. It must not move the playback clock or end a round early.
    get offset() { return this.song.offset || 0; }
    get opens() { return this.song.starts[this.index] - this.offset - 650; }

    played() {
      if (this.match) return this.elapsed(); // drift correction must not change multiplayer scores
      return this.spent+Math.max(0,this.elapsed()-this.from)/this.song.audio.playbackRate;
    }
    setRate(rate) {
      if (this.song.audio.external || !Number.isFinite(rate) || rate<.5 || rate>1.5) return;
      this.spent=this.played();
      this.from=this.elapsed();
      this.song.audio.playbackRate=this.song.rate=rate;
    }
    seek(seconds,skipBreak=false) {
      if (!Number.isFinite(seconds)) return;
      const at=Math.max(0,Math.min(seconds*1000,this.duration-1));
      const spent=this.played();
      this.song.audio.currentTime=at/1000;
      this.spent=skipBreak ? spent : 0;
      this.from=at;
      if (skipBreak) return;
      // A seek starts a fresh practice run, so replayed words can't count twice.
      this.previous=null;
      this.index=this.firstWord=Math.min(this.words.length-1,this.cue(at));
      this.entry="";
      this.hits=this.misses=this.credit=this.cuts=this.streak=this.best=0;
    }
    // Audio and typing are separate cursors. A slow typist keeps their entry.
    cue(now=this.elapsed()) {
      now+=this.offset;
      let first=0, last=this.words.length;
      while (first<last) {
        const mid=(first+last)>>>1;
        if (this.song.ends[mid]<=now) first=mid+1;
        else last=mid;
      }
      return first;
    }

    catchUp(target=this.cue()) {
      if (this.autoTyping || target<=this.index || target>=this.words.length) return false;
      if (this.exact) this.commit(false);
      if (this.index<target) this.streak=0;
      this.previous=null;
      this.index=target;
      this.entry="";
      return true;
    }

    type(char, now, auto) {
      if (this.autoTyping || !this.target || this.elapsed() < this.opens) return;
      return super.type(this.song.lower ? char.toLowerCase() : char, now, auto);
    }

    stats() {
      const data = super.stats();
      const pending=!data.left && this.exact ? this.entry.length : 0;
      data.wpm = Math.round((this.credit+pending) * 12000 / Math.max(1000, this.played()));
      return data;
    }
  }
  return {parse, SongRound,subtitleText};
})();

if (typeof module !== "undefined") module.exports = Lyrics;

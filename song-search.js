"use strict";

const SongSearch = (() => {
  function normalize(value) {
    return value.normalize("NFKC").toLowerCase().replace(/ё/g,"е").replace(/[^\p{L}\p{N}]+/gu,"");
  }
  function clean(value) {
    return value.replace(/\s*[-–—|]\s*(?:official (?:music )?(?:video|audio)|lyrics?(?: video)?|текст песни|официальный клип)\s*$/i,"")
      .replace(/^\s*\d{1,2}(?:[._]|\s*-\s*)\s*(?=\p{L})/u,"")
      .replace(/\s*[\[(](?:official|audio|video|lyrics?|visuali[sz]er|клип|текст песни|официальн|аудио|видео|премьера|feat\.?|ft\.?|prod\.?)[^\])]*[\])]/gi,"")
      .replace(/\s+(?:feat\.?|ft\.?|prod\.?)\s+.+$/i,"")
      .replace(/_/g," ").replace(/\s+/g," ").trim();
  }
  function fileInfo(filename) {
    const name=filename.replace(/\.mp3$/i,"").replace(/^\s*\d{1,2}(?:[._]|\s*-\s*|\s+(?=.+\s[-–—]\s))\s*(?=\p{L})/u,"")
      .replace(/_/g," ").replace(/\s+/g," ").trim();
    const parts=name.split(/\s+[-–—|]\s+/);
    const artist=parts.length>1 ? parts.shift() : "";
    const title=parts.join(" - ");
    return {artist:artist.slice(0,160),title:(clean(title)||title).slice(0,160)};
  }
  function languageHint(text) {
    const ru=(text.match(/[а-яё]/gi)||[]).length;
    const en=(text.match(/[a-z]/gi)||[]).length;
    const letters=(text.match(/\p{L}/gu)||[]).length;
    if (letters<10) return "auto";
    if (ru/letters>.85) return "ru";
    if (en/letters>.85 && /\b(the|and|for|you|your|are|with|this|that|my|but|from|we|they|there|what|here|have|when|will|just|into|can|night|love|feel|heart|never|again|light|time|dream)\b/i.test(text)) return "en";
    return "auto";
  }

  function ranked(rows,title,artist,duration) {
    const name=normalize(clean(title)), who=normalize(clean(artist));
    const matches=[];
    for (const row of rows) {
      if (!row?.trackName || !row.artistName || !row.duration) continue;
      const titleKey=normalize(clean(row.trackName));
      const artistKey=normalize(clean(row.artistName));
      const sameArtist=!!who && (artistKey===who || (Math.min(who.length,artistKey.length)>=4 &&
        (artistKey.startsWith(who) || who.startsWith(artistKey))));
      const delta=Math.abs(duration-row.duration);
      if (!name || titleKey!==name || delta>(sameArtist?8:2.5)) continue;
      const synced=row.syncedLyrics?.trim();
      const value=synced || row.plainLyrics?.trim();
      if (!value || value.length>150000 || !/[\p{L}\p{N}]/u.test(value)) continue;
      if ((who && !sameArtist) || !Number.isFinite(delta)) continue;
      const score=(sameArtist?15:0)+(synced?10:0)-delta;
      matches.push({score,value,source:"LRCLIB",artist:row.artistName,title:row.trackName,timed:!!synced});
    }
    // A filename without an artist can point to several covers of the same length.
    if (!who && new Set(matches.map(row=>normalize(row.artist))).size>1) return [];
    return matches.sort((a,b)=>b.score-a.score);
  }
  async function json(url,signal) {
    const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(5500)]),
      credentials:"omit",referrerPolicy:"no-referrer",redirect:"error"});
    if (!response.ok) throw new Error("No matching lyrics");
    return response.json();
  }
  async function library(title,artist,duration,signal) {
    const track=clean(title)||title, singer=clean(artist);
    const queries=[{track_name:track,artist_name:singer},{q:track}];
    if (!singer) delete queries[0].artist_name;
    let plain=null;
    for (const query of queries) {
      signal.throwIfAborted();
      try {
        const rows=await json("https://lrclib.net/api/search?"+new URLSearchParams(query),signal);
        const candidates=ranked(rows,title,artist,duration);
        const best=candidates[0];
        if (best?.timed) return best;
        if (best && (!plain || plain.score<best.score)) plain=best;
      } catch { signal.throwIfAborted(); }
    }
    return plain;
  }
  async function find(title,artist,duration,signal,notify,genius) {
    const track=clean(title)||title, singer=clean(artist);
    signal.throwIfAborted();
    const useGenius=genius && singer && track;
    if (useGenius) notify("Ищем слова на Genius и метки времени в LRCLIB…");
    const [match,text]=await Promise.all([
      library(title,artist,duration,signal),
      useGenius ? genius(title,artist,signal).catch(()=>"") : ""
    ]);
    signal.throwIfAborted();
    if (text) return {value:text,source:"Genius",artist:singer,title:track,timed:false,
      reference:match?.timed ? match : null};
    if (!singer) return match;
    if (match) return match;
    notify("Ищем текст в Lyrics.ovh…");
    const path=[singer,track].map(encodeURIComponent).join("/");
    const row=await json("https://api.lyrics.ovh/v1/"+path,signal);
    const value=row.lyrics?.replace(/^Paroles de la chanson .+\r?\n/i,"").trim();
    if (!value || value.length>150000 || !/\p{L}/u.test(value)) return null;
    return {value,source:"Lyrics.ovh",artist:singer,title:track,timed:false};
  }

  // Match a recognizer's expanded contractions to a single word in the editor.
  // Keep the original text and punctuation for typing.
  const expanded=new Map(Object.entries({
    im:"iam",youre:"youare",theyre:"theyare",ive:"ihave",youve:"youhave",weve:"wehave",
    youll:"youwill",theyll:"theywill",cant:"cannot",dont:"donot",doesnt:"doesnot",
    didnt:"didnot",isnt:"isnot",arent:"arenot",wont:"willnot",wouldnt:"wouldnot",
    couldnt:"couldnot",shouldnt:"shouldnot",hasnt:"hasnot",havent:"havenot",
    gonna:"goingto",wanna:"wantto",gotta:"gotto",lemme:"letme",kinda:"kindof",
    mustnt:"mustnot",itll:"itwill",couldve:"couldhave",
    shouldve:"shouldhave",wouldve:"wouldhave",theyve:"theyhave"
  }));
  // Number words are comparable with digits only inside a bounded gap.
  // Never treat homophones or a string of digits as a match on their own.
  const numbers=new Map();
  for (const list of ["zero one two three four five six seven eight nine ten eleven twelve",
    "ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать"])
    list.split(" ").forEach((w,i)=>numbers.set(w,String(i)));
  function variant(a,b) {
    if (numbers.get(a)===b || numbers.get(b)===a) return true;
    if (a.length<3 || b.length<3 || !/([aeiouy])\1\1/.test(a+" "+b)) return false;
    return a.replace(/([aeiouy])\1+/g,"$1")===b.replace(/([aeiouy])\1+/g,"$1");
  }
  function spoken(word) {
    const key=normalize(word);
    if (/^[а-яё]+$/i.test(key)) return key.replace(/(.)\1{2,}/g,"$1");
    return expanded.get(key) || key;
  }

  // A single typo is useful between reliable matches, but never evidence on its own.
  function near(a,b) {
    if (a.length>b.length) return near(b,a);
    if (a.length<5 || b.length-a.length>1 || a[0]!==b[0]) return false;
    let i=0;
    while (i<a.length && a[i]===b[i]) i++;
    return a.slice(i+Number(a.length===b.length))===b.slice(i+1);
  }

  function refine(pairs,a,b,heard) {
    const points=[];
    let i=0,j=0;
    for (const [end,stop] of [...pairs,[a.length,b.length]]) {
      // Only a bounded, unambiguous gap can gain secondary anchors.
      const gap=[];
      while (i<end && j<stop && gap.length<8) {
        const start=heard.starts[j],finish=heard.ends[j];
        if (i+1<end && a[i]+a[i+1]===b[j] && a[i] && a[i+1]) {
          const mid=start+(finish-start)*a[i].length/b[j].length;
          gap.push({i,j,start,end:mid},{i:i+1,j,start:mid,end:finish});
          i+=2; j++;
        } else if (j+1<stop && a[i]===b[j]+b[j+1] && b[j] && b[j+1] && heard.starts[j+1]-finish<500) {
          gap.push({i,j:j+1,start,end:heard.ends[j+1]});
          i++; j+=2;
        } else if (variant(a[i],b[j]) || near(a[i],b[j])) {
          gap.push({i,j,start,end:finish});
          i++; j++;
        } else break;
      }
      if (i===end && j===stop) points.push(...gap);
      if (end<a.length) points.push({i:end,j:stop,start:heard.starts[stop],end:heard.ends[stop]});
      i=end+1; j=stop+1;
    }
    return points;
  }

  // Weighted common subsequence. Long matching words anchor the original text
  // more reliably than isolated articles. Never replace lyrics with ASR output.
  function align(original,heard,minCoverage=.35) {
    if (!heard?.timed) return null;
    const a=original.words.map(spoken), b=heard.words.map(spoken);
    // Identical transcripts already have word-level correspondence. This
    // also handles short clips and avoids a quadratic table for long takes.
    if (a.length>=2 && a.length===b.length && a.every((word,i)=>word && word===b[i]) &&
        heard.starts.length===a.length && heard.ends.length===a.length &&
        heard.starts.every((start,i)=>Number.isFinite(start) && start>=0 &&
          heard.ends[i]>start && heard.ends[i]<=original.ends.at(-1)+.1 &&
          (!i || start>=heard.ends[i-1]-.1))) {
      return {starts:heard.starts.slice(),ends:heard.ends.slice(),timed:true,coverage:1};
    }
    const stride=b.length+1;
    if (a.length<3 || b.length<3 || (a.length+1)*stride>9000000) return null;
    // Only the two live score rows and a byte per traceback step are needed.
    const path=new Uint8Array((a.length+1)*stride);
    let above=new Uint32Array(stride),row=new Uint32Array(stride);
    // When the same line occurs twice, favour the rendition nearest its existing cue.
    // Time breaks ties only, it cannot outweigh a single additional lexical match.
    const unit=original.timed ? 65536 : 1;
    for (let i=1;i<=a.length;i++) {
      const base=i*stride;
      for (let j=1;j<=b.length;j++) {
        const p=base+j;
        const left=row[j-1]>above[j];
        row[j]=left ? row[j-1] : above[j];
        path[p]=left ? 1 : 0;
        if (a[i-1] && a[i-1]===b[j-1]) {
          const close=original.timed ? Math.max(0,20-Math.floor(Math.abs(original.starts[i-1]-heard.starts[j-1])/400)) : 0;
          const adjacent=i>1 && j>1 && a[i-2]===b[j-2];
          const score=above[j-1]+unit*(Math.min(8,a[i-1].length)+(adjacent?3:0))+close;
          if (score>row[j]) { row[j]=score; path[p]=2; }
        }
      }
      const swap=above; above=row; row=swap;
    }
    const pairs=[];
    for (let i=a.length,j=b.length;i>0 && j>0;) {
      const p=i*stride+j;
      if (path[p]===0) i--;
      else if (path[p]===1) j--;
      else pairs.push([--i,--j]);
    }
    if (pairs.length<2 || pairs.length/b.length<.25) return null;
    const anchors=refine(pairs.reverse(),a,b,heard);
    const coverage=anchors.length/a.length;
    // A few repeated articles or pronouns alone cannot establish synchronisation.
    if (coverage<.65 && !anchors.some(p=>a[p.i].length>=4)) return null;
    if (anchors.length<3 || coverage<minCoverage) return null;
    if (anchors.length<a.length && !anchors.some(({i,j},k)=>i===anchors[k+1]?.i-1 && j===anchors[k+1]?.j-1))
      return null;
    const starts=original.starts.slice(),ends=original.ends.slice();
    // Infer a local singing pace without counting long instrumental breaks.
    const intervals=[];
    for (let k=1;k<anchors.length;k++) {
      const prev=anchors[k-1],cur=anchors[k];
      const step=(cur.start-prev.start)/(cur.i-prev.i);
      if (step>=70 && step<=1200) intervals.push(step);
    }
    intervals.sort((x,y)=>x-y);
    const pace=intervals[Math.floor(intervals.length/2)] || 400;
    const first=anchors[0],last=anchors.at(-1);
    if (first.i>0) {
      if (first.start<=0) return null;
      anchors.unshift({i:0,start:Math.max(0,first.start-pace*first.i)});
    }
    anchors.push({i:a.length,start:Math.min(original.ends.at(-1),
      Math.max(last.end,last.start+pace*(a.length-last.i)))});
    for (let n=0;n<anchors.length-1;n++) {
      const current=anchors[n],next=anchors[n+1];
      const count=next.i-current.i;
      let step=(next.start-current.start)/count;
      if (step<=0) return null;
      const gap=step>Math.max(1800,pace*3) && count>1;
      if (gap) step=pace;
      // If the reference has a break immediately after the anchor, put
      // unmatched words next to the following phrase, after that break.
      const afterBreak=gap && heard.starts[current.j+1]-current.end>1800;
      // A missed word between two strong matches can still have a precise
      // vocal boundary. Reuse its timing only for short one-to-one gaps.
      const mapped=count>1 && count<=4 && next.j-current.j===count &&
        a[current.i].length>=3 && a[next.i].length>=3 &&
        heard.starts.slice(current.j+1,next.j).every((v,k)=>
          v>=heard.ends[current.j+k] && heard.ends[current.j+k+1]>v &&
          heard.ends[current.j+k+1]<=heard.starts[current.j+k+2]);
      for (let i=current.i;i<next.i;i++) {
        if (mapped) {
          const index=current.j+i-current.i;
          starts[i]=heard.starts[index];
          ends[i]=heard.ends[index];
          continue;
        }
        starts[i]=afterBreak && i!==current.i ? next.start-(next.i-i)*step :
          current.start+(i-current.i)*step;
        ends[i]=i===current.i && current.end && (count===1 || afterBreak) ?
          Math.min(current.end,next.start) : starts[i]+step;
      }
    }
    if (ends.some((stop,i)=>!Number.isFinite(stop) || stop<=starts[i] ||
        stop>original.ends.at(-1)+.1 || (i && starts[i]<ends[i-1]-.1))) return null;
    return {starts,ends,timed:true,coverage};
  }
  function voiceQuality(words,lang) {
    if(!words.length) return 0;
    const tokens=words.map(normalize);
    const alphabet=lang==="ru" ? /[а-я]/ : lang==="en" ? /[a-z]/ : /\p{L}/u;
    const fraction=tokens.filter(w=>alphabet.test(w)).length/tokens.length;
    const diverse=new Set(tokens).size/Math.min(12,tokens.length);
    // Whisper can loop on the accompaniment after a good opening. Penalize
    // uninterrupted runs, while allowing normal repeated lines in a chorus.
    let repeated=0;
    for (let i=0;i<tokens.length;i++) {
      for (let period=1;period<=6 && i>=period*3;period++) {
        if (tokens[i]===tokens[i-period] && tokens[i]===tokens[i-period*2] &&
            tokens[i]===tokens[i-period*3]) { repeated++; break; }
      }
    }
    const variety=Math.max(.08,1-1.6*repeated/tokens.length);
    return fraction*Math.min(1,diverse)*Math.min(1,tokens.length/4)*variety;
  }
  return {find,library,ranked,align,clean,fileInfo,languageHint,voiceQuality};
})();

if (typeof module!=="undefined") module.exports=SongSearch;

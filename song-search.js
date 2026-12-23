"use strict";

const SongSearch = (() => {
  function normalize(value) {
    return value.normalize("NFKC").toLowerCase().replace(/ё/g,"е").replace(/[^\p{L}\p{N}]+/gu,"");
  }
  function clean(value) {
    return value.replace(/^\s*\d{1,2}[. _-]+\s*(?=\p{L})/u,"")
      .replace(/\s*[\[(](?:official|audio|video|lyrics?|visuali[sz]er|клип|текст песни|премьера|feat\.?|ft\.?|prod\.?)[^\])]*[\])]/gi,"")
      .replace(/\s+(?:feat\.?|ft\.?|prod\.?)\s+.+$/i,"")
      .replace(/_/g," ").replace(/\s+/g," ").trim();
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
      if (who && !sameArtist && delta>1) continue;
      const score=(sameArtist?15:0)+(synced?10:0)-delta;
      matches.push({score,value,source:"LRCLIB",artist:row.artistName,title:row.trackName,timed:!!synced});
    }
    return matches.sort((a,b)=>b.score-a.score);
  }
  async function json(url,signal) {
    const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(5500)]),
      credentials:"omit",referrerPolicy:"no-referrer",redirect:"error"});
    if (!response.ok) throw new Error("No matching lyrics");
    return response.json();
  }
  async function find(title,artist,duration,signal,notify) {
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
    if (plain || !singer) return plain;
    notify("Ищем текст в Lyrics.ovh…");
    const path=[singer,track].map(encodeURIComponent).join("/");
    const row=await json("https://api.lyrics.ovh/v1/"+path,signal);
    const value=row.lyrics?.replace(/^Paroles de la chanson .+\r?\n/i,"").trim();
    if (!value || value.length>150000 || !/\p{L}/u.test(value)) return null;
    return {value,source:"Lyrics.ovh",artist:singer,title:track,timed:false};
  }

  // Weighted common subsequence. Long matching words anchor the original text
  // more reliably than isolated articles. Never replace lyrics with ASR output.
  function align(original,heard) {
    const a=original.words.map(normalize), b=heard.words.map(normalize);
    const stride=b.length+1;
    if (a.length<3 || b.length<3 || (a.length+1)*stride>9000000) return null;
    const scores=new Uint16Array((a.length+1)*stride);
    for (let i=1;i<=a.length;i++) {
      const row=i*stride;
      for (let j=1;j<=b.length;j++) {
        const p=row+j;
        scores[p]=a[i-1] && a[i-1]===b[j-1] ?
          scores[p-stride-1]+Math.min(8,a[i-1].length) :
          Math.max(scores[p-1],scores[p-stride]);
      }
    }
    const pairs=[];
    for (let i=a.length,j=b.length;i>0 && j>0;) {
      const p=i*stride+j;
      if (a[i-1] && a[i-1]===b[j-1]) { pairs.push([--i,--j]); }
      else if (scores[p-stride]>scores[p-1]) i--;
      else j--;
    }
    if (pairs.length<Math.max(3,a.length*.35)) return null;
    const starts=original.starts.slice(),ends=original.ends.slice();
    const anchors=pairs.reverse().map(([i,j])=>({i,start:heard.starts[j],end:heard.ends[j]}));
    if (anchors[0].i>0) anchors.unshift({i:0,start:0});
    anchors.push({i:a.length,start:original.ends.at(-1)});
    for (let n=0;n<anchors.length-1;n++) {
      const current=anchors[n],next=anchors[n+1];
      const count=next.i-current.i, step=(next.start-current.start)/count;
      if (step<=0) return null;
      for (let i=current.i;i<next.i;i++) {
        starts[i]=current.start+(i-current.i)*step;
        ends[i]=count===1 && current.end ? Math.min(current.end,next.start) : starts[i]+step;
      }
    }
    if (ends.some((stop,i)=>stop<=starts[i] || (i && starts[i]<ends[i-1]-.1))) return null;
    return {starts,ends,timed:true};
  }
  return {find,ranked,align,clean};
})();

if (typeof module!=="undefined") module.exports=SongSearch;

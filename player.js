"use strict";

const TrackView=(()=>{
  // Summarize the real 16 kHz decode. Only retain the envelope once recognition finishes.
  function peaks(left,right) {
    const bins=Math.min(960,left.length);
    const values=new Float32Array(bins);
    let max=0;
    for (let i=0;i<bins;i++) {
      const first=Math.floor(i*left.length/bins),last=Math.floor((i+1)*left.length/bins);
      let energy=0;
      for (let n=first;n<last;n+=4) {
        const sample=right ? Math.max(Math.abs(left[n]),Math.abs(right[n])) : left[n];
        energy+=sample*sample;
      }
      values[i]=Math.sqrt(energy/Math.ceil((last-first)/4));
      max=Math.max(max,values[i]);
    }
    if (max>.001) for (let i=0;i<bins;i++) values[i]=Math.sqrt(values[i]/max);
    return values;
  }
  function decode(item) {
    const clip=item.lastClip?.deref();
    if (clip) return Promise.resolve(clip);
    if (!item.decode) {
      const context=new OfflineAudioContext(1,1,16000);
      item.decode=item.file.arrayBuffer().then(buffer=>context.decodeAudioData(buffer)).then(decoded=>{
        // Share the preview decode with recognition without pinning a full track in RAM.
        item.lastClip=new WeakRef(decoded);
        return decoded;
      }).finally(()=>{item.decode=null;});
    }
    return item.decode;
  }
  async function overview(item) {
    if (!item.file || item.file.size>128*1024*1024 || item.audio.duration>1800) return;
    try {
      const clip=await decode(item);
      item.peaks=peaks(clip.getChannelData(0),clip.numberOfChannels>1 ? clip.getChannelData(1) : null);
      if (item===draft) updatePreview();
      if (round.song?.audio===item.audio) {
        round.song.peaks=item.peaks;
        draw($("gameWave"),item.peaks);
      }
    } catch { /* Playback and the plain timeline still work without an envelope. */ }
  }
  function draw(svg,values) {
    const width=svg.clientWidth,height=svg.clientHeight;
    if (!width || !height) return;
    if (svg.widthHint===width && svg.heightHint===height && svg.envelope===values) return;
    svg.widthHint=width;
    svg.heightHint=height;
    svg.envelope=values;
    svg.setAttribute("viewBox","0 0 "+width+" "+height);
    let path="";
    if (values?.length) {
      const count=Math.floor(width/3);
      for (let i=0;i<count;i++) {
        let level=0;
        for (let j=Math.floor(i*values.length/count);j<(i+1)*values.length/count;j++) level=Math.max(level,values[j]);
        const h=Math.max(2,Math.round(level*(height-3)));
        path+="M"+(i*3+1)+" "+Math.floor((height-h)/2)+"v"+h;
      }
    } else path="M0 "+Math.round(height/2)+"H"+width;
    for (const layer of svg.children) layer.setAttribute("d",path);
  }
  function show(input,seconds,duration) {
    const progress=Math.min(1,Math.max(0,seconds/duration));
    const pct=(progress*100).toFixed(2)+"%";
    if (input.dataset.progress===pct) return;
    input.dataset.progress=pct;
    input.parentElement.style.setProperty("--played",pct);
    input.setAttribute("aria-valuetext",clockText(seconds)+" из "+clockText(duration));
  }
  function updatePreview() {
    if (!draft?.file || !draft.ready) return;
    draw($("previewWave"),draft.peaks);
    const time=monitor.currentTime;
    $("seekTrack").value=time;
    show($("seekTrack"),time,draft.audio.duration);
    setValue("position",clockText(time));
    const data=draft.data;
    const at=time*1000+(draft.offset || 0);
    let lo=0,hi=data?.words.length || 0;
    while(lo<hi) {
      const mid=(lo+hi)>>>1;
      if(data.ends[mid]<=at) lo=mid+1; else hi=mid;
    }
    const label=$("monitorCue"), text=data?.words.slice(lo,lo+4) || [];
    const key=JSON.stringify([lo,...text,at>=data?.starts[lo]]);
    if(label.dataset.key===key && label.childElementCount===text.length) return;
    label.dataset.key=key;
    label.replaceChildren();
    text.forEach((word,n)=>{
      const b=document.createElement("button");
      b.textContent=word;
      b.type="button";
      b.classList.toggle("singing",!n && at>=data.starts[lo]);
      b.title="Перейти к слову";
      b.onclick=()=>{monitor.currentTime=Math.max(0,(draft.data.starts[lo+n]-(draft.offset || 0))/1000);updatePreview();};
      label.append(b);
    });
  }
  return {peaks,decode,overview,draw,show,updatePreview};
})();
if (typeof module!=="undefined") module.exports=TrackView;

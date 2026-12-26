"use strict";

const LinkVoice=(()=>{
  const rate=16000;
  // The audio context keeps ticking during buffering. Map its sample index
  // to media time, re-anchoring after stalls instead of accumulating delay.
  class Timeline {
    constructor(duration) {
      if (!(duration>0 && duration<=1800)) throw new RangeError("Track duration");
      this.samples=new Float32Array(Math.ceil(duration*rate));
      this.pending=[];
      this.position=0;
    }
    report(position,clock) {
      if (!Number.isFinite(position) || position<=0 || position===this.position) return;
      if (position<this.position-.25 || position-this.position>clock-(this.clock||0)+.8)
        throw new Error("Во время анализа трек перемотан. Запустите сверку заново.");
      const origin=clock-position;
      if (this.origin===undefined || Math.abs(origin-this.origin)>.32) {
        this.origins=[origin];
        this.origin=origin;
        this.written=Math.round(this.position*rate);
      }
      else {
        // Delayed player events do not mean the captured samples moved.
        // Adjust for sustained clock drift but reject isolated jitter.
        this.origins.push(origin);
        if (this.origins.length>5) this.origins.shift();
        const sorted=this.origins.slice().sort((a,b)=>a-b);
        const delta=sorted[Math.floor((sorted.length-1)/2)]-this.origin;
        if (Math.abs(delta)>.004) this.origin+=Math.max(-.005,Math.min(.005,delta*.2));
      }
      this.clock=clock;
      this.position=position;
      for (const chunk of this.pending) this.write(chunk);
      this.pending=[];
    }
    append(chunk) {
      if (this.origin===undefined || chunk.at/rate>this.clock+.35) {
        // Keep the most recent audio while the clock is stalled, including
        // the first syllables after playback resumes but before its next report.
        if (this.pending.length>=48) this.pending.shift();
        this.pending.push(chunk);
        return;
      }
      this.write(chunk);
    }
    write(chunk) {
      const at=chunk.at-Math.round(this.origin*rate);
      const start=Math.max(0,-at,(this.written||0)-at);
      if (start>=chunk.data.length || at>=this.samples.length) return;
      this.samples.set(chunk.data.subarray(start,this.samples.length-at),at+start);
      this.written=at+chunk.data.length;
    }
  }

  async function listen(audio,signal,progress) {
    const timeline=new Timeline(audio.duration);
    const token=await window.vocal.playerAudio(audio.captureId);
    signal.throwIfAborted();
    if (!token) throw new Error("Плеер не передал звук.");
    const stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{
      mandatory:{chromeMediaSource:"tab",chromeMediaSourceId:token}
    }});
    let ctx,reader,timer,abort,started=false;
    try {
      signal.throwIfAborted();
      ctx=new AudioContext({sampleRate:rate});
      await ctx.audioWorklet.addModule("voice-worklet.js");
      await ctx.resume();
      signal.throwIfAborted();
      reader=new AudioWorkletNode(ctx,"player-samples",{channelCount:1,channelCountMode:"explicit",numberOfOutputs:0});
      ctx.createMediaStreamSource(stream).connect(reader);
      reader.port.onmessage=e=>timeline.append(e.data);
      audio.pause();
      audio.analysisMode(true);
      audio.offset=0;
      audio.currentTime=0;
      started=true;
      const start=performance.now();
      let advanced=start;
      await new Promise((resolve,reject)=>{
        abort=()=>reject(signal.reason);
        signal.addEventListener("abort",abort,{once:true});
        reader.onprocessorerror=()=>reject(new Error("Не удалось обработать звук плеера."));
        audio.onPosition=position=>{
          if (position>timeline.position) advanced=performance.now();
          try { timeline.report(position,ctx.currentTime); } catch (e) { reject(e); }
        };
        timer=setInterval(()=>{
          if (audio.error || audio.blocked || audio.disposed || !stream.active)
            return reject(new Error("Плеер не передал звук. Проверьте доступ к треку."));
          if (audio.ended || timeline.position>=audio.duration-.04) {
            if (timeline.position<audio.duration-1) return reject(new Error("Трек закончился раньше времени."));
            return resolve();
          }
          if (performance.now()-advanced>15000 || performance.now()-start>(audio.duration+120)*1000)
            return reject(new Error("Плеер остановился. Проверьте подключение и повторите сверку."));
          progress(timeline.position);
        },150);
        audio.play().catch(reject);
      });
      return timeline.samples;
    } finally {
      clearInterval(timer);
      if (abort) signal.removeEventListener("abort",abort);
      if (started && audio.onPosition && !audio.disposed) {
        audio.onPosition=null;
        audio.pause();
        audio.currentTime=0;
      }
      reader?.port.close();
      if (started) audio.analysisMode(false);
      stream.getTracks().forEach(track=>track.stop());
      await ctx?.close();
    }
  }
  return {listen,Timeline};
})();
if (typeof module!=="undefined") module.exports=LinkVoice;

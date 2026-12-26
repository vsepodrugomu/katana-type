"use strict";

// Open-Unmix UMX-HQ vocals, stereo magnitude STFT [1, 2, 2049, frames].
// Run only in the recognition worker. The original, time-aligned 16 kHz
// samples never leave the device and the player never sees the estimate.
const OpenUnmix=(()=>{
  const size=4096, bins=size/2+1, hop=1024, chunk=384, context=88;
  const radius=16, phases=441, stride=2*radius;
  const taps=new Float32Array(phases*stride);
  for(let p=0;p<phases;p++){
    let sum=0;
    for(let k=0;k<stride;k++){
      const x=Math.PI*(k-radius+1-p/phases);
      const h=(x ? Math.sin(x)/x : 1)*(.5+.5*Math.cos(x/radius));
      taps[p*stride+k]=h;
      sum+=h;
    }
    for(let k=0;k<stride;k++) taps[p*stride+k]/=sum;
  }

  // Polyphase conversion to the network's sample rate. Absolute sample
  // numbers prevent fractional drift between blocks and across long gaps.
  function convert(samples,start,count) {
    const out=new Float32Array(count);
    const period=2*(samples.length-1);
    for(let n=0;n<count;n++){
      const t=(start+n)*160;
      const base=Math.floor(t/phases),offset=(t-base*phases)*stride;
      const at=base-radius+1;
      let value=0;
      if(at>=0 && at+stride<=samples.length) {
        for(let k=0;k<stride;k++) value+=taps[offset+k]*samples[at+k];
      } else {
        for(let k=0;k<stride;k++) {
          const index=Math.abs(at+k)%period;
          value+=taps[offset+k]*samples[index<samples.length ? index : period-index];
        }
      }
      out[n]=value;
    }
    return out;
  }

  async function network(){
    const base=new URL("build-cache/separator/",self.location.href);
    const ort=await import(new URL("ort.wasm.min.mjs",base));
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths=base.href;
    const response=await fetch(new URL("model.onnx",base));
    if(!response.ok) throw Error("Local separator unavailable");
    const session=await ort.InferenceSession.create(await response.arrayBuffer(),{executionProviders:["wasm"]});
    return {
      async run(data,frames) {
        const input=new ort.Tensor("float32",data,[1,2,bins,frames]);
        const out=await session.run({magnitude:input});
        return out.vocals_magnitude.data;
      },
      close:()=>session.release()
    };
  }

  async function separate(left,right,progress=()=>true,createFFT,load=network) {
    if(left.length<2 || !progress(0)) return null;
    const model=await load();
    try {
      const {fft,windowing}=createFFT(size);
      const re=new Float64Array(size),im=new Float64Array(size);
      const win=windowing.map(v=>v*v);
      const out=new Float32Array(left.length);
      const total=1+Math.floor((left.length-1)*441/(160*hop));
      for(let base=0;base<total;base+=chunk){
        const stop=Math.min(base+chunk,total);
        const first=Math.max(0,base-context),last=Math.min(total,stop+context);
        const frames=last-first;
        const mag=new Float32Array(2*bins*frames);
        const channels=right ? [left,right] : [left];
        const spectral=new Float32Array(channels.length*(stop-base)*bins*2);
        for(let ch=0;ch<channels.length;ch++){
          const data=convert(channels[ch],first*hop-size/2,(frames-1)*hop+size);
          for(let f=0;f<frames;f++){
            for(let i=0;i<size;i++) re[i]=data[f*hop+i]*win[i];
            im.fill(0);
            fft(re,im);
            let dst=((f+first-base)*channels.length+ch)*bins*2;
            const keep=f+first>=base && f+first<stop;
            for(let k=0;k<bins;k++){
              mag[(ch*bins+k)*frames+f]=Math.sqrt(re[k]*re[k]+im[k]*im[k]);
              if(keep) { spectral[dst++]=re[k]; spectral[dst++]=im[k]; }
            }
          }
        }
        if(!right) mag.set(mag.subarray(0,bins*frames),bins*frames);
        // A persistent hum can dominate a bin even while the voice is quiet.
        // Estimate a background floor from the lower quarter of the context.
        const clean=mag.slice();
        if(frames>=86) {
          const vals=new Float32Array(frames);
          for(let row=0;row<2*bins;row++) {
            if((row%bins)*44100>=size*8000) continue;
            const start=row*frames;
            vals.set(mag.subarray(start,start+frames));
            vals.sort();
            const floor=vals[Math.floor(frames*.25)];
            for(let f=start;f<start+frames;f++) {
              const x=mag[f]/(floor+1e-8);
              const w=Math.min(1,Math.max(0,(x-1.05)*.75));
              clean[f]=mag[f]*(.035+.965*w*w*(3-2*w));
            }
          }
        }
        const voice=await model.run(clean,frames);
        if(voice.length!==mag.length) throw Error("Invalid vocal estimate");
        // Keep a soft floor after background subtraction so that weak
        // consonants survive. Apply the ratio to both complex channels, then
        // downmix. Synthesis uses each frame exactly once, including overlap.
        for(let f=base;f<stop;f++){
          re.fill(0); im.fill(0);
          for(let ch=0;ch<channels.length;ch++){
            let src=((f-base)*channels.length+ch)*bins*2;
            for(let k=0;k*44100<size*8000;k++){
              const i=(ch*bins+k)*frames+f-first;
              const ratio=Math.min(1,Math.max(0,voice[i]/(clean[i]+1e-8)));
              const gain=(.3+.7*Math.sqrt(ratio))*clean[i]/(mag[i]+1e-8)/channels.length;
              re[k]+=spectral[src++]*gain;
              im[k]+=spectral[src++]*gain;
            }
          }
          for(let k=1;k<bins-1;k++){re[size-k]=re[k];im[size-k]=-im[k];}
          fft(re,im,true);
          const origin=f*hop-size/2;
          const end=Math.min(out.length,Math.ceil((origin+size-1)*160/441));
          for(let n=Math.max(0,Math.ceil(origin*160/441));n<end;n++){
            const t=n*441/160-origin,i=Math.floor(t),a=t-i;
            out[n]+=((1-a)*re[i]*win[i]+a*re[i+1]*win[i+1])/(size*1.5);
          }
        }
        if(!progress(Math.round(100*stop/total))) return null;
      }
      return out;
    } finally { await model.close(); }
  }
  return {separate};
})();
if(typeof module!=="undefined") module.exports=OpenUnmix;

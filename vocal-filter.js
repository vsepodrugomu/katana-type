"use strict";

// Process the 16 kHz recognition copy only. The song used for playback stays intact.
const VoiceFilter = (() => {
  const size=1024, hop=size/4;
  function createFFT(size) {
    const cos=new Float64Array(size/2), sin=new Float64Array(size/2);
    const windowing=new Float64Array(size), reverse=new Uint16Array(size);
    for (let i=0;i<size;i++) {
      if (i<size/2) {
        cos[i]=Math.cos(2*Math.PI*i/size);
        sin[i]=Math.sin(2*Math.PI*i/size);
      }
      windowing[i]=Math.sin(Math.PI*(i+.5)/size);
      reverse[i]=(reverse[i>>1]>>1)|((i&1)*(size>>1));
    }
    function fft(re,im,inverse=false) {
      for (let i=0;i<size;i++) {
        const j=reverse[i];
        if (j<=i) continue;
        const r=re[i], q=im[i];
        re[i]=re[j]; im[i]=im[j]; re[j]=r; im[j]=q;
      }
      for (let len=2;len<=size;len*=2) {
        const half=len/2;
        for (let p=0;p<size;p+=len) {
          for (let i=p,k=0;i<p+half;i++,k+=size/len) {
            const j=i+half, c=cos[k], s=inverse ? sin[k] : -sin[k];
            const r=c*re[j]-s*im[j], q=s*re[j]+c*im[j];
            re[j]=re[i]-r; im[j]=im[i]-q;
            re[i]+=r; im[i]+=q;
          }
        }
      }
    }
    return {fft,windowing};
  }
  const {fft,windowing}=createFFT(size);

  async function isolate(left,right,progress=()=>true) {
    const out=new Float32Array(left.length);
    const buffers=Array.from({length:6},()=>new Float64Array(size));
    const [re,im,side,zero,background,band]=buffers;
    for (let k=1;k<=size/2;k++) {
      const hz=16000*k/size;
      band[k]=1/Math.sqrt((1+(135/hz)**6)*(1+(hz/5700)**6));
    }
    let last=performance.now();
    for (let start=hop-size;start<left.length;start+=hop) {
      if (performance.now()-last>22) {
        if (!progress(Math.round(100*start/left.length))) return null;
        await new Promise(resolve=>setTimeout(resolve,0));
        last=performance.now();
      }
      for (let i=0;i<size;i++) {
        const a=left[start+i] || 0, b=right ? right[start+i] || 0 : a;
        re[i]=(a+b)*.5*windowing[i];
        if (right) side[i]=(a-b)*.5*windowing[i];
      }
      im.fill(0);
      fft(re,im);
      if (right) {
        zero.fill(0);
        fft(side,zero);
      }
      // Reduce stereo instruments outside the centre and steady notes that
      // persist across syllables. Keep a floor for panned vocals and harmonies.
      for (let k=0;k<=size/2;k++) {
        const power=re[k]*re[k]+im[k]*im[k];
        const wide=right ? side[k]*side[k]+zero[k]*zero[k] : 0;
        const center=power/(power+3*wide+1e-10);
        background[k]+=(power-background[k])*(power>background[k] ? .025 : .22);
        const transient=power/(power+2*background[k]+1e-10);
        const gain=band[k]*(.19+.81*center)*(.4+.6*transient);
        re[k]*=gain;
        im[k]*=gain;
        if (k>0 && k<size/2) {
          re[size-k]=re[k];
          im[size-k]=-im[k];
        }
      }
      fft(re,im,true);
      // Four overlapping squared sine windows sum to two.
      for (let i=Math.max(0,-start);i<Math.min(size,out.length-start);i++)
        out[start+i]+=re[i]*windowing[i]/(2*size);
    }
    return out;
  }

  function wav(samples) {
    const bytes=new Uint8Array(44+samples.length*2);
    const view=new DataView(bytes.buffer);
    const u32=(pos,value)=>view.setUint32(pos,value,true);
    const u16=(pos,value)=>view.setUint16(pos,value,true);
    bytes.set(new TextEncoder().encode("RIFF....WAVEfmt ....................data"));
    u32(4,bytes.length-8); u32(16,16); u16(20,1); u16(22,1);
    u32(24,16000); u32(28,32000); u16(32,2); u16(34,16); u32(40,bytes.length-44);
    let envelope=.1;
    for (let i=0;i<samples.length;i++) {
      const a=Math.abs(samples[i]);
      envelope+= (a-envelope)*(a>envelope ? .025 : .00015);
      const value=samples[i]*Math.min(10,.44/Math.max(.001,envelope));
      view.setInt16(44+i*2,Math.round(32000*value/Math.sqrt(1+value*value)),true);
    }
    return bytes;
  }
  // Three band levels per 100 ms from the 16 kHz copy already provided for
  // recognition. No audio samples are retained for the visual effect.
  function toneBands(left,right) {
    const bands=new Uint8Array(3*Math.ceil(left.length/1600));
    let low=0,body=0;
    for(let i=0,k=0;i<left.length;i+=1600,k+=3) {
      let bass=0,mid=0,high=0;
      const end=Math.min(left.length,i+1600);
      for(let j=i;j<end;j++){
        const s=right ? (left[j]+right[j])*.5 : left[j];
        low+=.068*(s-low);
        body+=.63*(s-body);
        bass+=low*low;
        mid+=(body-low)**2;
        high+=(s-body)**2;
      }
      const level=(sum,gain)=>Math.min(255,255*Math.sqrt(sum/(end-i))*gain);
      bands[k]=level(bass,5);
      bands[k+1]=level(mid,5);
      bands[k+2]=level(high,9);
    }
    return bands;
  }

  async function prepare(left,right,clean,progress,includeBands=false,separate=null) {
    // A single click in an otherwise silent file shouldn't trigger Whisper.
    // Trim only quiet edges. Internal pauses remain part of the track clock.
    let first=-1,last=-1, audible=0;
    for (let i=0;i<left.length;i++) {
      if (Math.abs(left[i])>.001 || (right && Math.abs(right[i])>.001)) {
        if (first===-1) first=i;
        last=i;
        audible++;
      }
    }
    if (audible<80) return null;
    // An inverted stereo copy cancels when downmixed. In that case use
    // the stronger channel for recognition, leaving playback untouched.
    if (right) {
      let l=0,r=0,mix=0;
      for (let i=first;i<=last;i+=7) {
        const a=left[i],b=right[i];
        l+=a*a; r+=b*b; mix+=(a+b)**2;
      }
      if (mix<.08*(l+r)) {
        if (r>l) left=right;
        right=null;
      }
    }
    const bands=includeBands ? toneBands(left,right) : null;
    const leadMs=Math.max(0,Math.floor(first/16)-200);
    const stop=last+1+3200;
    left=left.subarray(leadMs*16,stop);
    right=right?.subarray(leadMs*16,stop);
    let mono,method=clean?"filter":"mix";
    if (clean && separate) {
      try {
        mono=await separate(left,right,progress,createFFT);
        if (mono===null) return null;
        if (mono.length!==left.length || !mono.some(v=>Math.abs(v)>.0001))
          throw Error("No usable vocal estimate");
        method="umxhq";
      } catch {
        mono=null;
      }
    }
    if (!mono) mono=clean ? await isolate(left,right,progress) :
      right ? left.map((sample,i)=>(sample+right[i])*.5) : left;
    if (!mono || !mono.some(v=>Math.abs(v)>.0001)) return null;
    return {bytes:wav(mono),leadMs,bands,method};
  }
  return {isolate,wav,prepare,toneBands,createFFT};
})();

if (typeof module!=="undefined") module.exports=VoiceFilter;
else if (typeof window==="undefined") {
  self.onmessage=async({data:{left,right,clean,includeBands}})=>{
    try {
      if(clean) importScripts("vocal-separator.js");
      const clip=await VoiceFilter.prepare(left,right,clean,percent=>{
        self.postMessage({percent});
        return true;
      },includeBands,clean ? OpenUnmix.separate : null);
      self.postMessage({clip},clip ? [clip.bytes.buffer] : []);
    } catch { self.postMessage({failed:true}); }
  };
}

"use strict";

function trackLink(input) {
  if (typeof input !== "string" || input.length>2048) return null;
  input=input.trim();
  if (/[\u0000-\u001f\\]/.test(input)) return null;
  if (/^(?:(?:m|www|on)\.)?(?:soundcloud\.com|vk\.(?:ru|com)|music\.yandex\.[a-z]+)\//i.test(input))
    input="https://"+input;
  if (/^(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\//i.test(input)) input="https://"+input;
  if (/^(?:open\.spotify\.com|spotify\.link|w\.soundcloud\.com|www\.youtube-nocookie\.com)\//i.test(input))
    input="https://"+input;
  let url;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol!=="https:" || url.port || url.username || url.password) return null;
  const host=url.hostname.replace(/^www\./,"");
  // Accept a shared player URL only when it wraps a recognized track.
  if (host==="w.soundcloud.com" && /^\/player\/?$/.test(url.pathname)) {
    const target=url.searchParams.get("url") || "";
    if (!/^https:\/\/(?:(?:www|m|on)\.)?soundcloud\.com\//i.test(target)) return null;
    const wrapped=trackLink(target);
    return wrapped?.service==="SoundCloud" ? wrapped : null;
  }
  if (/^music\.yandex\.(ru|com|by|kz|uz|net)$/.test(host))
    url.pathname=url.pathname.replace(/^\/iframe\/(album\/\d+\/track\/\d+\/?$)/,"/$1");
  if (/^(m\.)?vk\.(com|ru)$/.test(host)) {
    const audio=(url.searchParams.get("z") || "").match(/^(audio-?\d+_\d+(?:_[\w-]+)?)(?:\/|$)/);
    if (audio) { url.pathname="/"+audio[1]; url.search=""; }
  }
  const path=url.pathname.replace(/\/$/,"");
  let service;
  if (["youtube.com","m.youtube.com","music.youtube.com","youtu.be","youtube-nocookie.com"].includes(host)) {
    const id=host==="youtu.be" ? path.slice(1) : path==="/watch" ? url.searchParams.get("v") :
      path.match(/^\/(?:shorts|embed|live)\/([\w-]{11})$/)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    return {service:"YouTube",href:"https://www.youtube.com/watch?v="+id,id};
  }
  if ((host==="open.spotify.com" && /^\/(?:intl-[a-z-]+\/)?track\/[a-zA-Z0-9]{22}$/.test(path)) ||
      (host==="spotify.link" && /^\/[\w-]+$/.test(path))) service="Spotify";
  if ((/^(m\.)?soundcloud\.com$/.test(host) && /^\/[\w-]+\/[\w-]+(\/s-[\w-]+)?$/.test(path) &&
      !/^\/(discover|search|you|charts|stream|settings)\//.test(path)) ||
      (host==="on.soundcloud.com" && /^\/[\w-]+$/.test(path))) service="SoundCloud";
  if (/^music\.yandex\.(ru|com|by|kz|uz|net)$/.test(host) &&
      /^\/(?:album\/\d+\/)?track\/\d+$/.test(path)) service="Яндекс Музыка";
  if (/^(m\.)?vk\.(com|ru)$/.test(host) &&
      (/^\/audio-?\d+_\d+(_[\w-]+)?$/.test(path) ||
       /^\/music\/(?:track|song)\/[\w-]+$/.test(path)))
    service="VK Музыка";
  if (service==="SoundCloud" && host!=="on.soundcloud.com") {
    url.hostname="soundcloud.com";
    url.pathname=path;
    for (const key of [...url.searchParams.keys()]) if (key!=="secret_token") url.searchParams.delete(key);
  }
  if (service==="VK Музыка" && host.startsWith("m.")) url.hostname=host.slice(2);
  if (!service && /\.mp3$/i.test(path)) service="MP3";
  if (!service) return null;
  url.hash="";
  return {service,href:url.href};
}

function sharedLink(text) {
  if (typeof text!=="string") return "";
  if (trackLink(text)) return text.trim();
  const found=text.match(/https:\/\/[^\s<>"«»]+/ig) || [];
  if (found.length!==1) return text;
  const link=found[0].replace(/[.,;!)\]]+$/,"");
  return trackLink(link) ? link : text;
}

async function resolveSoundCloud(input,request=fetch) {
  let link=trackLink(input);
  if (link?.service!=="SoundCloud") return null;
  const signal=AbortSignal.timeout(7000);
  for (let n=0;n<4;n++) {
    if (new URL(link.href).hostname!=="on.soundcloud.com") return link.href;
    const response=await request(link.href,{credentials:"omit",redirect:"manual",signal});
    await response.body?.cancel();
    const location=response.headers.get("location");
    if (!location || response.status<300 || response.status>=400) return null;
    link=trackLink(new URL(location,link.href).href);
    if (link?.service!=="SoundCloud") return null;
  }
  return null;
}

// The playhead follows media reports, never a free-running wall clock.
// Limit interpolation to a fraction of a second if the network stalls.
class StreamTrack {
  constructor(service,send) {
    this.service=service;
    this.send=send;
    this.external=true;
    this.playbackRate=1;
    this.paused=true;
    this.ended=false;
    this.offset=0;
    this.position=0;
    this.updated=0;
    this.correction=0;
    this.level=1;
  }
  get volume() { return this.level; }
  set volume(value) {
    if (!Number.isFinite(value)) return;
    this.level=Math.min(1,Math.max(0,value));
    if (!this.disposed && !this.analyzing) this.send("volume",this.level);
  }
  analysisMode(active) {
    this.analyzing=active;
    if (!this.disposed) this.send("volume",active ? 1 : this.level);
  }
  // Keep the raw sample for capture. Only the displayed clock absorbs small
  // late packets, slowing down briefly instead of crossing a cue twice.
  predicted(now) {
    if (this.paused || this.waiting) return this.position;
    const dt=Math.max(0,Math.min(.25,(now-this.updated)/1000));
    return this.position+dt+Math.max(0,this.correction-dt*.2);
  }
  get currentTime() {
    const native=this.readPosition?.();
    if (Number.isFinite(native)) return Math.max(0,Math.min(this.duration,native+this.offset));
    return Math.max(0,Math.min(this.duration,this.predicted(performance.now())+this.offset));
  }
  set currentTime(seconds) {
    this.ended=false;
    const from=this.position;
    this.position=Math.max(0,Math.min(this.duration,seconds));
    this.updated=performance.now();
    this.correction=0;
    this.pendingSeek={target:this.position,from,at:this.updated};
    this.send("seek",this.position);
  }
  adjust(seconds) { this.offset+=seconds; }
  report(state) {
    if (this.disposed) return;
    if (state.error || state.blocked) {
      clearTimeout(this.timeout);
      this.error=!!state.error;
      this.blocked=!!state.blocked;
      this.waiting=false;
      this.paused=true;
      return;
    }
    if (this.error) return;
    const now=performance.now();
    const seeking=!!this.pendingSeek;
    if (this.pendingSeek && Number.isFinite(state.position)) {
      const age=now-this.pendingSeek.at;
      const diff=Math.abs(state.position-this.pendingSeek.target);
      // A widget can still report the old playhead after seeking or replaying.
      if (age<850 && diff>.45+age/1000 && this.service!=="MP3" &&
          Math.abs(state.position-this.pendingSeek.from)<1+age/1000) return;
      this.pendingSeek=null;
    }
    const running=!this.paused && !this.waiting;
    const predicted=this.predicted(now);
    if (state.paused && !this.paused && !Number.isFinite(state.position))
      this.position=this.currentTime-this.offset;
    if (typeof state.paused==="boolean") this.paused=state.paused;
    if (state.paused || state.ended) {
      this.waiting=false;
      clearTimeout(this.timeout);
    }
    if (Number.isFinite(state.position)) {
      const position=Math.max(0,Math.min(this.duration ?? Infinity,state.position));
      this.waiting=!!state.waiting && !this.paused;
      // Duplicate widget polls must not rewind the interpolated playhead.
      const duplicate=!seeking && running && !this.paused && !this.waiting && !state.ended &&
        position<=this.position && this.position-position<.045;
      if (!duplicate) {
        const late=predicted-position;
        this.correction=running && !seeking && !this.paused && !this.waiting && !state.ended &&
          !this.readPosition && late>0 && late<=.18 ? late : 0;
        this.position=position;
        this.updated=now;
        if (!this.waiting) this.onPosition?.(position);
      }
    }
    if (typeof state.ended==="boolean") this.ended=state.ended;
    if (!this.paused && !this.waiting) {
      clearTimeout(this.timeout);
      this.blocked=false;
    }
  }
  async play() {
    if (this.disposed || this.error) return;
    this.waiting=true;
    this.blocked=false;
    this.ended=false;
    this.send("play");
    clearTimeout(this.timeout);
    this.timeout=setTimeout(()=>{
      if (this.paused || this.waiting) this.blocked=true;
    },12000);
  }
  pause() {
    if (!this.paused) this.position=this.currentTime-this.offset;
    clearTimeout(this.timeout);
    this.paused=true;
    this.correction=0;
    this.waiting=false;
    if (!this.disposed) this.send("pause");
  }
  dispose() {
    if (this.disposed) return;
    this.pause();
    this.disposed=true;
    this.send("dispose");
  }
}

// Read names only, never provider HTML, scripts or playback URLs.
async function linkMetadata(raw,request=fetch) {
  const link=trackLink(raw);
  if (!link || !["YouTube","SoundCloud"].includes(link.service)) return null;
  const url=new URL(link.href);
  if (url.searchParams.has("secret_token") || /\/s-[\w-]+\/?$/.test(url.pathname)) return null;
  const host=link.service==="YouTube" ? "www.youtube.com" : "soundcloud.com";
  const endpoint="https://"+host+"/oembed?"+new URLSearchParams({format:"json",url:link.href});
  const response=await request(endpoint,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
    signal:AbortSignal.timeout(4000)});
  if (!response.ok || !response.body) return null;
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let json="";
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      json+=decoder.decode(value,{stream:true});
      if (json.length>64000) return null;
    }
  } finally { await reader.cancel(); }
  const data=JSON.parse(json+decoder.decode());
  if (typeof data?.title!=="string" || !data.title.trim()) return null;
  const author=typeof data.author_name==="string" ? data.author_name.trim().slice(0,160) : "";
  let title=data.title.trim().slice(0,240);
  if (link.service==="SoundCloud" && author && title.endsWith(" by "+author))
    title=title.slice(0,-author.length-4);
  return trackNames(title,author);
}

function trackNames(title,artist="") {
  title=typeof title==="string" ? title.trim() : "";
  artist=typeof artist==="string" ? artist.replace(/\s*[-–—]\s*Topic$/i,"").trim() : "";
  const vkTitle=title.match(/^(.+?): (.+?): (?:слушать онлайн|listen online)/i);
  if (vkTitle) return {artist:vkTitle[1],title:vkTitle[2]};
  const clean=title.replace(/\s+[-–—|]\s+(Яндекс Музыка|VK Музыка|SoundCloud|YouTube)$/i,"")
    .replace(/\s*[\[(](?:official (?:music )?(?:video|audio)|lyrics?(?: video)?|официальный клип|текст песни)[\])]\s*$/i,"").trim();
  const match=clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return match ? {artist:match[1].trim(),title:match[2].trim()} :
    {artist:artist.trim(),title:clean};
}

if (typeof module!=="undefined") module.exports={trackLink,StreamTrack,trackNames,sharedLink,resolveSoundCloud,linkMetadata};

"use strict";

function trackLink(input) {
  if (typeof input !== "string" || input.length>2048) return null;
  input=input.trim();
  if (/[\u0000-\u001f\\]/.test(input)) return null;
  if (/^(?:(?:m|www|on)\.)?(?:soundcloud\.com|vk\.(?:ru|com)|music\.yandex\.[a-z]+)\//i.test(input))
    input="https://"+input;
  let url;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol!=="https:" || url.port || url.username || url.password) return null;
  const host=url.hostname.replace(/^www\./,"");
  const path=url.pathname.replace(/\/$/,"");
  let service;
  if ((host==="open.spotify.com" && /^\/(?:intl-[a-z-]+\/)?track\/[a-zA-Z0-9]{22}$/.test(path)) ||
      (host==="spotify.link" && /^\/[\w-]+$/.test(path))) service="Spotify";
  if ((/^(m\.)?soundcloud\.com$/.test(host) && /^\/[\w-]+\/[\w-]+(\/s-[\w-]+)?$/.test(path) &&
      !/^\/(discover|search|you|charts|stream|settings)\//.test(path)) ||
      (host==="on.soundcloud.com" && /^\/[\w-]+$/.test(path))) service="SoundCloud";
  if (/^music\.yandex\.(ru|com|by|kz|uz|net)$/.test(host) &&
      /^\/(?:album\/\d+\/)?track\/\d+$/.test(path)) service="Яндекс Музыка";
  if (/^(m\.)?vk\.(com|ru)$/.test(host) &&
      (/^\/audio-?\d+_\d+(_[\w-]+)?$/.test(path) ||
       /^\/music\/(?:track|song)\/[\w-]+$/.test(path) ||
       (/^\/(?:music|audios?-?\d*)$/.test(path) && /^audio-?\d+_\d+/.test(url.searchParams.get("z")||""))))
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
  get currentTime() {
    const delta=this.paused || this.waiting ? 0 : Math.min(.25,(performance.now()-this.updated)/1000);
    return Math.max(0,Math.min(this.duration,this.position+this.offset+delta));
  }
  set currentTime(seconds) {
    this.ended=false;
    this.position=Math.max(0,Math.min(this.duration,seconds));
    this.updated=performance.now();
    this.send("seek",this.position);
  }
  adjust(seconds) { this.offset+=seconds; }
  report(state) {
    if (this.disposed) return;
    if (state.error) { this.error=true; this.paused=true; return; }
    if (state.blocked) { this.blocked=true; this.paused=true; return; }
    if (typeof state.paused==="boolean") this.paused=state.paused;
    if (Number.isFinite(state.position)) {
      this.position=state.position;
      this.updated=performance.now();
      this.waiting=false;
      this.onPosition?.(state.position);
    }
    if (state.ended) this.ended=true;
    if (!this.paused && !this.waiting) this.blocked=false;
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
    clearTimeout(this.timeout);
    this.paused=true;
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

function trackNames(title,artist="") {
  const vkTitle=title.match(/^(.+?): (.+?): (?:слушать онлайн|listen online)/i);
  if (vkTitle) return {artist:vkTitle[1],title:vkTitle[2]};
  const clean=title.replace(/\s+[-–—|]\s+(Яндекс Музыка|VK Музыка|SoundCloud)$/i,"").trim();
  const match=clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return match ? {artist:match[1].trim(),title:match[2].trim()} :
    {artist:artist.trim(),title:clean};
}

if (typeof module!=="undefined") module.exports={trackLink,StreamTrack,trackNames,sharedLink,resolveSoundCloud};

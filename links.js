"use strict";

function trackLink(input) {
  if (typeof input !== "string" || input.length>2048 || /[\u0000-\u001f\\]/.test(input)) return null;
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
  if (!service) return null;
  url.hash="";
  return {service,href:url.href};
}

// Local time between OS updates. When the service doesn't expose a media
// session the player can explicitly choose the independent stopwatch.
class LinkClock {
  constructor(service, duration, session=null, bridge=null) {
    this.service=service;
    this.duration=duration;
    this.session=session;
    this.bridge=bridge;
    this.external=true;
    this.playbackRate=1;
    this.paused=true;
    this.anchor=0;
    this.updated=performance.now();
    this.pending=Promise.resolve();
    this.disposed=false;
    this.playRequest=0;
    this.offset=0;
  }
  get ended() { return this.currentTime>=this.duration; }
  get currentTime() {
    return Math.min(this.duration,this.anchor+(this.paused?0:(performance.now()-this.updated)/1000));
  }
  set currentTime(t) {
    this.setTime(t);
    if (this.session?.seek) this.command("seek "+Math.round(this.anchor*1000));
  }
  setTime(t) {
    this.anchor=Math.min(this.duration,Math.max(0,t));
    this.updated=performance.now();
  }
  command(action) {
    if (!this.session || this.disposed) return Promise.resolve();
    const id=this.session.id;
    this.pending=this.pending.then(async()=>{
      if (this.disposed) return;
      const data=await this.bridge.control(id,action);
      if (this.disposed) return;
      if (!data) {
        this.setTime(this.currentTime);
        this.paused=true;
        this.error=true;
        clearInterval(this.interval);
        return;
      }
      if (!data.ok) this.unsupported=true;
      if (action==="read" && !this.unsupported && !this.paused && !this.ended) {
        if (data.position+2<this.currentTime && this.currentTime>this.duration-2) {
          this.setTime(this.duration);
          return;
        }
        // Never allow an old update to rewind the game or count a word twice.
        const position=data.position+this.offset;
        if (position>=this.currentTime-.4 && position<=this.duration+1 && data.position!==this.lastPosition)
          this.setTime(position);
        this.lastPosition=data.position;
        if (!data.playing) {
          this.setTime(this.currentTime);
          this.paused=true;
          clearInterval(this.interval);
        }
      }
    }).catch(()=>{ this.error=true; this.paused=true; clearInterval(this.interval); });
    return this.pending;
  }
  async play() {
    if (this.error || this.disposed) return;
    const request=++this.playRequest;
    this.starting=true;
    await this.command("play");
    if (request!==this.playRequest || this.error || this.disposed) return;
    this.starting=false;
    this.updated=performance.now();
    this.paused=false;
    if (this.session) {
      clearInterval(this.interval);
      this.interval=setInterval(async ()=>{
        if (this.reading) return;
        this.reading=true;
        await this.command("read");
        this.reading=false;
      },650);
    }
  }
  pause() {
    clearInterval(this.interval);
    if (this.paused && !this.starting) return;
    this.playRequest++;
    this.starting=false;
    this.setTime(this.currentTime);
    this.paused=true;
    this.command("pause");
  }
  adjust(seconds) {
    this.offset+=seconds;
    this.setTime(this.currentTime+seconds);
  }
  dispose() {
    clearInterval(this.interval);
    this.disposed=true;
    if (this.session) this.bridge.disconnect(this.session.id);
  }
}

if (typeof module!=="undefined") module.exports={trackLink,LinkClock};

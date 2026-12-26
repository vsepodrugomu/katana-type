"use strict";

// The bundled mono WAV contains three 160 ms takes per sound in this order.
// Decode once, outside the input handler. No fetch, synthesis or timers per letter.
const TypingSound = (() => {
  const names=["writer","mechanical","cat","pug","bunny","bamboo","water","paper","honey"];
  const active=new Set();
  let clips,loading,channel,last=-1,previewTimer;
  function warm() {
    if (!window.AudioContext) return Promise.resolve(false);
    if (!loading) loading=fetch("assets/keys.wav").then(response=>{
      if (!response.ok) throw Error("No sound bank");
      return response.arrayBuffer();
    }).then(async data=>{
      const raw=await new OfflineAudioContext(1,1,24000).decodeAudioData(data);
      const width=Math.round(raw.sampleRate*.16);
      if (raw.length!==width*names.length*3) throw Error("Invalid sound bank");
      clips=Array.from({length:names.length*3},(_,i)=>{
        const buffer=new AudioBuffer({length:width,sampleRate:raw.sampleRate,numberOfChannels:1});
        buffer.copyToChannel(raw.getChannelData(0).subarray(i*width,(i+1)*width),0);
        return buffer;
      });
      return true;
    }).catch(()=>{loading=null;return false;});
    return loading;
  }
  function sync() {
    const value=preferences.sounds ? preferences.keyVolume : 0;
    if (channel) channel.gain.setTargetAtTime(.48*value/100,audioContext.currentTime,.004);
    if (!value) clearTimeout(previewTimer);
    $("keyNotice").textContent=!preferences.sounds ? "Звуки игры выключены." :
      !value ? "Клавиши без звука. Поднимите громкость, чтобы их услышать." :
      "Громкость клавиш не влияет на удары оружия и музыку.";
    $("listenKeys").disabled=!value;
  }
  function tap(key) {
    if (!preferences.sounds || !preferences.keyVolume || !clips) return;
    const index=names.indexOf(preferences.keySound);
    if (index<0) return;
    if (!audioContext || audioContext.state==="suspended") prepareSound();
    if (!channel) {
      channel=audioContext.createGain();
      channel.gain.value=.48*preferences.keyVolume/100;
      channel.connect(audioContext.destination);
    }
    const source=audioContext.createBufferSource();
    last=(last+1+Math.floor(Math.random()*2))%3;
    source.buffer=clips[index*3+last];
    source.playbackRate.value=(key==="Backspace" ? .79 : key===" " ? .88 : 1)*(.965+Math.random()*.07);
    source.connect(channel);
    if (active.size>=5) {
      const oldest=active.values().next().value;
      oldest.stop();
      active.delete(oldest);
    }
    active.add(source);
    source.onended=()=>active.delete(source);
    source.start();
  }
  let generation=0;
  function cancel() {
    generation++;
    clearTimeout(previewTimer);
  }
  async function preview(count=3) {
    cancel();
    if (!preferences.sounds || !preferences.keyVolume) return;
    prepareSound();
    const id=generation;
    const ready=await warm();
    if (id!==generation) return;
    if (!ready) {
      $("keyNotice").textContent="Не удалось загрузить звуки клавиш.";
      return;
    }
    function next() {
      if (!$("options").open || $("soundPanel").hidden) return;
      tap("a");
      if (--count) previewTimer=setTimeout(next,185);
    }
    next();
  }
  return {warm,sync,tap,preview,cancel};
})();

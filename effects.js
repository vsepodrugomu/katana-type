"use strict";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let audioContext;
let blade;
const clips = new Map();
let master;

// Synthesize a passing blade, contact transient and ringing steel once per session.
function makeBlade(ctx, voice = "steel") {
  const rate = ctx.sampleRate;
  const clip = ctx.createBuffer(1, Math.ceil(rate * .68), rate);
  const data = clip.getChannelData(0);
  const tau = 2 * Math.PI;
  let low = 0, high = 0, previous = 0, peak = 0;
  const partials = [
    // frequency, amplitude, decay
    [972, .16, .081], [1661, .14, .17], [1672, .08, .14],
    [2483, .11, .13], [3592, .05, .09], [5211, .045, .052]
  ];
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    const velocity = Math.exp(-(((t - .061) / (voice === "air" ? .088 : .046)) ** 2));
    const cutoff = 240 + 2200 * Math.exp(-t * 15);
    low += (noise - low) * (1 - Math.exp(-tau * cutoff / rate));
    high += (noise - high) * (1 - Math.exp(-tau * cutoff * 3 / rate));
    let value = (high - low) * velocity * 1.5
      + .105 * velocity * Math.sin(tau * (770 * t - 2050 * t * t));
    const u = t - .055;
    if (voice === "air") {
      value += .28 * (high - low) * Math.exp(-(((t - .154) / .06) ** 2));
    } else if (voice === "retro") {
      const step = Math.floor(t * 72);
      const pulse = Math.sign(Math.sin(tau * (1568 * Math.pow(.79,step)) * t));
      value = (pulse * .42 + Math.sign(noise) * .18) * Math.exp(-t * 13);
    } else if (voice === "pulse") {
      const phase = tau * (56*t + 109*(1-Math.exp(-t*18)));
      value = (Math.sin(phase) + .28 * Math.sin(2.02*phase)) * Math.exp(-t*11) + value * .18;
    } else if (u >= 0) {
      const attack = Math.min(1, u / .002);
      value += (noise - previous) * .34 * Math.exp(-u * 68) * attack;
      value += .42 * Math.sin(tau * (110 * u + 2.2 * (1 - Math.exp(-60 * u)))) * Math.exp(-u * 38);
      if (voice === "heavy") {
        value += .9 * Math.sin(tau * (72*u + .95*(1-Math.exp(-u*105)))) * Math.exp(-u*18);
        value += .34 * Math.sin(tau * 315*u) * Math.exp(-u*13);
      }
      if (voice === "ice") {
        value += .23 * attack * Math.sin(tau*2640*u) * Math.exp(-u*5);
        if (u > .055) value += .16 * Math.sin(tau*3951*(u-.055)) * Math.exp(-(u-.055)*7);
      }
      for (const [hz, volume, decay] of partials) {
        const phase = hz * (u + .0013 * (1 - Math.exp(-u * 78)));
        const ratio = voice === "heavy" ? .42 : voice === "ice" ? 1.55 : 1;
        value += Math.sin(tau * phase * ratio) * volume * attack * Math.exp(-u / decay);
      }
    }
    previous = noise;
    data[i] = Math.tanh(value * 1.45) * Math.min(1, t / .012, (.68 - t) / .04);
    peak = Math.max(peak, Math.abs(data[i]));
  }
  for (let i = 0; i < data.length; i++) data[i] *= .76 / peak;
  return clip;
}

function prepareSound() {
  if (!window.AudioContext) return;
  audioContext ??= new AudioContext({latencyHint:"interactive"});
  if (audioContext.state === "suspended") audioContext.resume();
  if (!master) {
    master = audioContext.createGain();
    master.connect(audioContext.destination);
  }
  master.gain.value = preferences.volume / 100;
  const voice = preferences.voice;
  if (!clips.has(voice)) clips.set(voice, makeBlade(audioContext, voice));
  blade = clips.get(voice);
}

function sound(kind) {
  if (!window.AudioContext) return;
  prepareSound();
  const ctx = audioContext;
  const t = ctx.currentTime;

  function note(frequency, delay, duration, volume) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, t + delay);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + duration);
    oscillator.connect(gain).connect(master);
    oscillator.start(t + delay);
    oscillator.stop(t + delay + duration);
  }

  if (kind === "finish") {
    [392, 523, 784].forEach((f, i) => note(f, i * .085, .4, .11));
  } else if (kind === "cut") {
    const source = ctx.createBufferSource();
    source.buffer = blade;
    source.playbackRate.value = (.96 + Math.random() * .08) * preferences.pitch / 100;
    source.connect(master);
    source.start();
  } else {
    note(kind === "skip" ? 105 : 740,0,.12,.08);
  }
}

function strike(element, sparks) {
  const mode=Arsenal.effect();
  if (reducedMotion.matches || mode==="none") return;
  const dialog=element.closest("dialog");
  Arsenal.recoil(!!dialog);
  const rect=element.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const style=getComputedStyle(element);
  const fx=document.createElement("div");
  fx.className="strike";
  fx.lang=element.lang || element.parentElement.lang;
  fx.ariaHidden="true";
  fx.dataset.mode=mode;
  Object.assign(fx.style,{
    left:rect.left+"px",top:rect.top+"px",width:rect.width+"px",height:rect.height+"px",
    fontSize:style.fontSize,lineHeight:style.lineHeight,letterSpacing:style.letterSpacing
  });
  const host=dialog || document.body;
  // Bound simultaneous fragments even when auto-advancing through short words.
  const strikes=host.getElementsByClassName("strike");
  while (strikes.length >= (dialog ? 1 : 6)) strikes[0].remove();
  host.append(fx);
  const text=element.dataset.text;
  const motion={duration:390,easing:"cubic-bezier(.16,.66,.28,1)",fill:"both"};
  function piece(clip,x,y,rotation,delay=0,scale=1) {
    const part=document.createElement("span");
    part.className="slice";
    part.textContent=text;
    part.style.clipPath=clip;
    fx.append(part);
    part.animate([
      {transform:"none",opacity:1,color:preferences.typed},
      {transform:"translate("+x*.58+"em,"+(y*.54-.06)+"em) rotate("+rotation*.5+"deg)",opacity:.9,color:preferences.active,offset:.46},
      {transform:"translate("+x+"em,"+y+"em) rotate("+rotation+"deg) scale("+scale+")",opacity:0,color:preferences.cut}
    ],{...motion,delay});
  }
  function line(d,delay=0,back=false) {
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 100 100");
    svg.setAttribute("preserveAspectRatio","none");
    svg.classList.add("slashLine");
    for (const [width,color] of [[4,preferences.cut],[1.35,preferences.blade]]) {
      const streak=document.createElementNS(svg.namespaceURI,"path");
      streak.setAttribute("d",d);
      streak.setAttribute("pathLength","1");
      streak.setAttribute("stroke",color);
      streak.setAttribute("stroke-width",width);
      streak.setAttribute("vector-effect","non-scaling-stroke");
      streak.setAttribute("stroke-dasharray","1");
      svg.append(streak);
      const sign=back ? -1 : 1;
      streak.animate([{strokeDashoffset:sign,opacity:0},{strokeDashoffset:0,opacity:1,offset:.4},
        {strokeDashoffset:-sign,opacity:0}],{duration:218,delay,fill:"both",easing:"ease-out"});
    }
    fx.append(svg);
  }
  if(mode==="split"){
    piece("polygon(0 0,58% 0,48% 49%,52% 50%,43% 100%,0 100%)",-.53,.28,-13);
    piece("polygon(58% 0,100% 0,100% 100%,43% 100%,52% 50%,48% 49%)",.53,.28,13);
    line("M58 -6L48 49L52 50L43 106");
  } else if(mode==="saw"){
    const ridge=Array.from({length:15},(_,i)=>(i*100/14)+"% "+(i%2?54:46)+"%").join(",");
    piece("polygon(0 0,100% 0,"+ridge.split(",").reverse().join(",")+")",.37,-.42,3,68);
    piece("polygon("+ridge+",100% 100%,0 100%)",-.42,.36,-2,68);
    line("M-5 50H105");
    line("M-5 48H105",78,true);
  } else if(mode==="chop"){
    piece("inset(0 0 49% 0)",0,-.27,0,45);
    piece("inset(51% 0 0 0)",0,.63,2,45);
    line("M-6 51H106",30);
    fx.animate([{transform:"translateY(-.1em)"},{transform:"translateY(.11em)",offset:.35},{transform:"none"}],{duration:135});
  } else if(mode==="cross"){
    for(const [clip,x,y] of [["0 13%,100% 13%",0,-.45],["0 13%,0 87%",-.48,0],
      ["100% 13%,100% 87%",.48,0],["0 87%,100% 87%",0,.48]])
      piece("polygon(50% 50%,"+clip+")",x,y,x*20,42);
    line("M-4 90L104 10");
    line("M-4 10L104 90",50,true);
  } else if(mode==="shatter") {
    // Shared vertices keep the pieces flush until impact.
    const corners=[[0,0],[24,0],[48,0],[69,0],[100,0],[100,55],[100,100],[79,100],[51,100],[27,100],[0,100],[0,42]];
    const point=([x,y])=>x+"% "+y+"%";
    corners.forEach((v,i)=>{
      const next=corners[(i+1)%corners.length],dx=(v[0]+next[0]-100)/100,dy=(v[1]+next[1]-100)/100;
      piece("polygon(48% 51%,"+point(v)+","+point(next)+")",dx*.76,dy*.66+.1,dx*21+dy*15,i%3*12,.72);
    });
    line("M2 32L48 51L63 41L98 64");
  } else if(mode==="scatter" && text.length<=36){
    const row=document.createElement("span");
    row.className="spray";
    fx.append(row);
    Array.from(text).forEach((letter,i)=>{
      const glyph=document.createElement("span");
      glyph.textContent=letter;
      row.append(glyph);
      const x=(i/Math.max(1,text.length-1)-.5)*.8;
      glyph.animate([{transform:"none",color:preferences.typed},{transform:"translate("+x*.65+"em,-"+(.38+i%3*.13)+"em) rotate("+(i%2?14:-17)+"deg)",offset:.44,opacity:1},
        {transform:"translate("+x+"em,.34em) rotate("+(i%2?34:-32)+"deg)",opacity:0,color:preferences.cut}],
        {...motion,delay:Math.min(95,i*13),easing:"ease-out"});
    });
  } else if(mode==="pulse" || mode==="scatter"){
    piece("none",0,0,0,0,1.22);
    const halo=document.createElement("span");
    halo.className="shock";
    fx.append(halo);
    halo.animate([{transform:"scale(.46)",opacity:1},{transform:"scale(1.3)",opacity:0}],{duration:320,easing:"ease-out",fill:"both"});
  } else {
    piece("polygon(0 0,100% 0,100% 42%,0 59%)",.31,-.34,4);
    piece("polygon(0 59%,100% 42%,100% 100%,0 100%)",-.31,.34,-4);
    line("M-7 60Q50 52 107 41");
  }
  if(sparks) for(let i=0;i<10;i++){
    const fleck=document.createElement("i");
    const x=mode==="split" || mode==="shatter" ? .5 : .12+.76*Math.random();
    fleck.style.left=x*100+"%";
    const a=2*Math.PI*(i+Math.random())/10;
    const dx=Math.cos(a)*(.34+Math.random()*.6), dy=Math.sin(a)*(.25+Math.random()*.48);
    fleck.animate([{transform:"rotate("+a+"rad)",opacity:1,background:preferences.spark},
      {transform:"translate("+dx*.68+"em,"+dy*.68+"em) rotate("+a+"rad)",opacity:.85,offset:.55},
      {transform:"translate("+dx+"em,"+(dy+.23)+"em) rotate("+a+"rad) scale(.2)",opacity:0,background:preferences.cut}],
      {duration:255+Math.random()*110,delay:x*74,easing:"ease-out",fill:"both"});
    fx.append(fleck);
  }
  const life=fx.animate([{opacity:1},{opacity:1}],{duration:505});
  life.onfinish=life.oncancel=()=>fx.remove();
}

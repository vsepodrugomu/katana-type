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
  if (reducedMotion.matches) return;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const fx = document.createElement("div");
  fx.className = "strike";
  fx.lang = element.lang || element.parentElement.lang;
  fx.ariaHidden = "true";
  Object.assign(fx.style, {
    left: rect.left + "px", top: rect.top + "px", width: rect.width + "px",
    height: rect.height + "px", fontSize: style.fontSize, lineHeight: style.lineHeight
  });

  for (const [part, sign] of [["upper", 1], ["lower", -1]]) {
    const slice = document.createElement("div");
    slice.className = "slice " + part;
    slice.textContent = element.dataset.text;
    fx.append(slice);
    slice.animate([
      {transform:"none", color:preferences.active},
      {transform:"none", color:preferences.active, offset:.15, opacity:1},
      {transform:"translate(" + 10*sign + "px," + -13*sign + "px) rotate(" + 5*sign + "deg)", color:preferences.cut, opacity:0}
    ], {duration:360, easing:"ease-out", fill:"forwards"});
  }
  const canvas = document.createElement("canvas");
  const w=canvas.width=Math.max(1,Math.round(rect.width*1.5*devicePixelRatio));
  const h=canvas.height=Math.max(1,Math.round(rect.height*1.6*devicePixelRatio));
  const unit=devicePixelRatio;
  const ctx = canvas.getContext("2d");
  fx.append(canvas);
  (element.closest("dialog") || document.body).append(fx);

  const particles = Array.from({length: sparks ? 12 : 0}, () => ({
    x: .22 + Math.random() * .56, dx: Math.random() * .4 - .2,
    dy: Math.random() * .9 - .52, size: unit*(Math.random() < .5 ? 2 : 1)
  }));
  const start = performance.now();
  function frame(now) {
    const t = Math.max(0, now - start);
    if (!fx.isConnected || t > 380) return fx.remove();
    ctx.clearRect(0, 0, w, h);
    const cutY = x => h * (.5 - .16 * (x - .5));
    const from = Math.max(0, (t - 70) / 115);
    const to = Math.min(1, (t + 20) / 85);
    if (to>from) {
      const mid=(from+to)/2;
      ctx.globalAlpha=1;
      for (const [width,color] of [[5,preferences.cut],[2,preferences.blade]]) {
        ctx.beginPath();
        ctx.moveTo(w*from,cutY(from));
        ctx.quadraticCurveTo(w*mid,cutY(mid)-width*unit,w*to,cutY(to));
        ctx.quadraticCurveTo(w*mid,cutY(mid)+width*unit,w*from,cutY(from));
        ctx.fillStyle=color;
        ctx.fill();
      }
    }
    for (const p of particles) {
      const age = (t - p.x*70) / 310;
      if (age < 0 || age > 1) continue;
      ctx.fillStyle = age < .3 ? preferences.spark : preferences.cut;
      ctx.globalAlpha = 1 - age;
      const x=w*(p.x+p.dx*age),y=cutY(p.x)+h*(p.dy*age+.16*age**2);
      ctx.beginPath();
      ctx.ellipse(x,y,p.size*1.7,p.size*.6,Math.atan2(h*p.dy,w*p.dx),0,2*Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  frame(start);
}

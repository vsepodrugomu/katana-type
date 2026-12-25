"use strict";

// Synthesize a passing blade, contact transient and ringing steel once per session.
function makeBlade(voice,rate) {
  const data = new Float32Array(Math.ceil(rate * .68));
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
  return data;
}

if (typeof window==="undefined") {
  self.onmessage=({data:{voice,rate}})=>{
    const data=makeBlade(voice,rate);
    self.postMessage(data,[data.buffer]);
  };
}

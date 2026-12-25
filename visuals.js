"use strict";

const Visuals = (() => {
  const sources = new WeakMap();
  const spectrum = new Uint8Array(512);
  let audio, analyser, frame, last = 0, bass = 0, beat = 0, hit = 0, lastBeat = 0;
  let scene, weather = [], particles = [], focus;

  // Audio passes straight to the speakers. Only the analysis branch reads it.
  function connect(track) {
    audio = track;
    if (track.external) {
      analyser=null;
      spectrum.fill(0);
    }
    if (!track.external && preferences.rhythm !== "off" && window.AudioContext) {
      try {
        audioContext ??= new AudioContext({latencyHint:"interactive"});
        if (audioContext.state === "suspended") audioContext.resume();
        if (!sources.has(track)) {
          const node = audioContext.createMediaElementSource(track);
          node.connect(audioContext.destination);
          const meter = audioContext.createAnalyser();
          meter.fftSize = 1024;
          meter.smoothingTimeConstant = .5;
          node.connect(meter);
          sources.set(track,meter);
        }
        analyser = sources.get(track);
      } catch { analyser = null; }
    }
    sync();
  }

  function stop() {
    audio = analyser = focus = null;
    bass = beat = hit = lastBeat = 0;
    particles = [];
    sync();
  }

  function sync() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function burst(x,y,intensity) {
    const size = scene.preview ? .6 : 1;
    if (preferences.rhythm === "ripple") {
      particles.push({x,y,life:1,speed:(85+intensity*65)*size,ring:true});
    } else if (preferences.rhythm === "sparks") {
      for (let i=0;i<6+intensity*6;i++) {
        const a = Math.random()*Math.PI*2;
        const v = (65+Math.random()*165)*(1+intensity*.5)*size;
        particles.push({x,y,life:1,dx:Math.cos(a)*v,dy:Math.sin(a)*v-40,
          pale:i%3===0,large:i%4===0});
      }
    }
    if (particles.length>180) particles.splice(0,particles.length-180);
  }

  let pendingGlyph;
  function key(glyph) {
    if (!scene || scene.preview || !audio || audio.paused || preferences.rhythm==="off" || !glyph) return;
    pendingGlyph=glyph;
  }

  function drawKey(glyph) {
    const rect = glyph.getBoundingClientRect();
    focus = {x:rect.left+rect.width/2,y:rect.top+rect.height*.64,time:performance.now()};
    hit = 1;
    burst(focus.x,focus.y,beat);
  }

  function precipitation(ctx,w,h,dt) {
    const rain = preferences.weather === "rain";
    const count = Math.ceil((scene.preview ? 75 : Math.min(500,w*h/3200))*preferences.density/100);
    while (weather.length<count) {
      weather.push({x:Math.random()*w,y:Math.random()*h,z:Math.random(),phase:Math.random()*6});
    }
    weather.length=count;
    ctx.fillStyle = document.documentElement.classList.contains("light") ? "#31405b" : rain ? "#89b2dc" : "#e4eeff";
    for (const p of weather) {
      const z = .45+p.z*.8;
      p.phase += dt*z*1.6;
      p.x += (rain ? -125*z : Math.sin(p.phase)*18+5)*dt;
      p.y += z*(rain ? 640 : 54)*dt;
      if (p.y>h+20) { p.y = -10; p.x=Math.random()*w; }
      if (p.x<0) p.x+=w;
      if (p.x>w) p.x-=w;
      const x=Math.floor(p.x), y=Math.floor(p.y);
      ctx.globalAlpha = (.14+.44*p.z)*(scene.preview || y<h*.27 || y>h*.73 ? 1 : .4);
      if (rain) {
        for (let i=0;i<Math.round(z*4);i++) ctx.fillRect(x-i,y+5*i,p.z>.7?2:1,5);
      } else if (p.z>.85) {
        ctx.fillRect(x-2,y,6,2);
        ctx.fillRect(x,y-2,2,6);
      } else {
        const s=p.z>.5 ? 3 : 2;
        ctx.fillRect(x,y,s,s);
      }
    }
  }

  function rhythm(ctx,w,h,dt,now) {
    const preview = scene.preview;
    beat *= Math.exp(-7*dt);
    hit *= Math.exp(-6*dt);
    let onset = false;
    if (preview) {
      onset = now-lastBeat>550;
      if (onset) burst(w*.36,h*.64,.7);
    } else if (analyser) {
      analyser.getByteFrequencyData(spectrum);
      // Track bass transients relative to the recent volume of this song.
      const level = (spectrum[1]+spectrum[2]+spectrum[3]+spectrum[4])/1020;
      onset = level>.14 && level>bass+.055 && now-lastBeat>190;
      bass += (level-bass)*(1-Math.exp(-7*dt));
    }
    if (onset) {
      lastBeat=now;
      beat=1;
      if (!preview && preferences.rhythm!=="spectrum") {
        if (focus && now-focus.time<600) burst(focus.x,focus.y,.85);
        else if (current) {
          const r=current.getBoundingClientRect();
          burst(r.left+r.width*.5,r.bottom-6,.4);
        }
      }
    }
    const intensity = preferences.rhythmLevel/100;
    if (preferences.rhythm==="spectrum") {
      const step = preview ? 7 : 12;
      const bars = Math.ceil(w/step);
      ctx.fillStyle=preferences.accent;
      for (let i=0;i<bars;i++) {
        const f=Math.abs((i+.5)/bars*2-1);
        const energy = preview ? .4+.18*Math.cos(21*f+now*.004)+beat*.26 :
          audio.external ? hit*(.5+.32*Math.cos(21*f+now*.004)) : spectrum[1+Math.floor(f*f*130)]/255;
        const height = energy*(preview ? 32 : Math.min(120,h*.13))*(.45+beat*.4+hit*.55);
        ctx.globalAlpha = intensity*(.42+.4*hit+.18*beat);
        for (let j=0;j<height;j+=6) ctx.fillRect(i*step,h-j-4,step-2,4);
      }
      return;
    }
    for (const p of particles) {
      p.life -= dt*(p.ring?2:2.6);
      if (p.life<=0) continue;
      ctx.fillStyle=p.pale ? preferences.typed : preferences.accent;
      ctx.globalAlpha=p.life*intensity;
      if (p.ring) {
        const radius=(1-p.life)*p.speed;
        for (let n=0;n<64;n++) {
          const a=Math.PI*n/32;
          const x=p.x+radius*Math.cos(a), y=p.y+radius*.67*Math.sin(a);
          ctx.fillRect(Math.round(x/3)*3,Math.round(y/3)*3,3,3);
        }
      } else {
        p.x+=p.dx*dt;
        p.y+=p.dy*dt;
        p.dy+=dt*350;
        const s=p.large ? 5 : 3;
        ctx.fillRect(Math.floor(p.x),Math.floor(p.y),s,s);
      }
    }
    particles=particles.filter(p=>p.life>0);
  }

  function draw(now) {
    frame=0;
    const preview = $("options").open && !$("visualPanel").hidden;
    const showBeat = preferences.rhythm!=="off" && (preview || (audio && !audio.paused));
    const showWeather = preferences.weather!=="off";
    const canvas=preview ? $("visualPreview") : $("atmosphere");
    if (scene && (scene.canvas!==canvas || (!showBeat && !showWeather))) {
      scene.canvas.width=0;
      scene=null;
      particles=[];
    }
    if (pendingGlyph) {
      if (showBeat && !preview && pendingGlyph.isConnected) drawKey(pendingGlyph);
      pendingGlyph=null;
    }
    if (!showWeather && !showBeat) return;
    const {width:w,height:h}=canvas.getBoundingClientRect();
    if (!w || !h) return;
    const width=Math.round(w*devicePixelRatio),height=Math.round(h*devicePixelRatio);
    if (!scene || canvas.width!==width || canvas.height!==height || scene.w!==w || scene.h!==h) {
      canvas.width=width;
      canvas.height=height;
      weather=[];
      scene={canvas,preview,w,h,ctx:canvas.getContext("2d")};
      scene.ctx.setTransform(width/w,0,0,height/h,0,0);
      lastBeat=0;
    }
    const dt=Math.min(.05,(now-last)/1000);
    last=now;
    scene.ctx.clearRect(0,0,w,h);
    if (showWeather) precipitation(scene.ctx,w,h,dt);
    if (showBeat) rhythm(scene.ctx,w,h,dt,now);
    sync();
  }

  return {sync,connect,stop,key};
})();

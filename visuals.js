"use strict";

const Visuals = (() => {
  const sources = new WeakMap();
  const spectrum = new Uint8Array(512);
  let audio, analyser, frame, last = 0, bass = 0, beat = 0, hit = 0, lastBeat = 0;
  let scene, weather = [], particles = [], focus;

  const tau=Math.PI*2;
  let hue=210,seed=210,low=0,mid=0,high=0;
  const rings=[];
  function songHue(name) {
    let n=0;
    for (const c of name) n=(n*31+c.codePointAt(0))%360;
    return n;
  }
  function listenBands(preview,dt,now) {
    let a,b,c;
    if (preview) {
      a=.48+.34*Math.cos(now*.004);
      b=.45+.23*Math.sin(now*.0016);
      c=.4+.34*Math.sin(now*.002);
    } else if (analyser) {
      const band=(start,stop)=>{
        const hz=analyser.context.sampleRate/analyser.fftSize;
        const lo=Math.max(1,Math.floor(start/hz)),hi=Math.min(spectrum.length,Math.ceil(stop/hz));
        let sum=0;
        for(let i=lo;i<hi;i++) sum+=spectrum[i];
        return sum/Math.max(1,hi-lo)/255;
      };
      a=band(45,180); b=band(250,1600); c=band(2300,8000);
    } else if (audio.bands?.length) {
      const k=Math.min(audio.bands.length-3,3*Math.floor(audio.currentTime*10));
      a=audio.bands[k]/255; b=audio.bands[k+1]/255; c=audio.bands[k+2]/255;
    } else {
      hue=seed+hit*24;
      low=hit*.45;mid=.3;high=hit*.6;
      return;
    }
    const smooth=1-Math.exp(-dt*9);
    low+=(a-low)*smooth; mid+=(b-mid)*smooth; high+=(c-high)*smooth;
    // Keep a stable palette through quiet passages. Bass warms the rings,
    // brighter frequencies pull the color toward turquoise.
    const energy=low+mid+high;
    if(energy>.05) {
      const target=206+158*(low-high*1.6)/energy+mid*25;
      hue+=((target-hue+540)%360-180)*(1-Math.exp(-dt*3));
    }
  }

  function ripple(x,y,power) {
    if (rings.length>=12) rings.shift();
    rings.push({x,y,hue,phase:Math.random()*tau,age:0,power:Math.min(1,.25+low*.6+power*.4)});
  }

  function drawWater(ctx,dt,now,intensity,light) {
    ctx.save();
    const scale=scene.preview ? .48 : Math.min(1.25,scene.w/1050);
    const count=scene.preview ? 40 : 72;
    const wave=now*.004;
    for(let i=rings.length-1;i>=0;i--){
      const r=rings[i];
      r.age+=dt;
      const life=r.age/(.85+.36*r.power);
      if (life>=1) { rings.splice(i,1); continue; }
      const radius=(8+(175+95*r.power)*(1-(1-life)**2))*scale;
      const alpha=intensity*(1-life)**1.5;
      const color=(shift,l)=>"hsl("+(r.hue+shift)+" 88% "+(light ? l*.55 : l)+"%)";
      ctx.save();
      ctx.translate(r.x,r.y);
      ctx.scale(1,.61);
      const glow=ctx.createRadialGradient(0,0,radius*.45,0,0,radius*1.12);
      glow.addColorStop(0,"transparent");
      glow.addColorStop(.68,color(0,55));
      glow.addColorStop(1,"transparent");
      ctx.globalAlpha=alpha*.17;
      ctx.fillStyle=glow;
      ctx.fillRect(-radius*1.13,-radius*1.13,radius*2.26,radius*2.26);
      for (let j=0;j<3;j++){
        const size=radius-j*(7+life*16)*scale;
        if(size<2) break;
        ctx.beginPath();
        ctx.arc(0,0,size,0,tau);
        ctx.strokeStyle=color(j*24,75-j*8);
        ctx.lineWidth=j ? 1 : 2;
        ctx.globalAlpha=alpha*(1-j*.28);
        ctx.stroke();
      }
      // A circular equalizer forms the thin crest of the leading wave.
      ctx.beginPath();
      for (let j=0;j<count;j++){
        const angle=j*tau/count;
        const f=Math.abs(2*j/count-1);
        const energy=analyser && !scene.preview ? spectrum[1+Math.floor(f*f*135)]/255 :
          (f<.25 ? low : f<.65 ? mid : high)*(.7+.3*Math.sin(wave+angle*7+r.phase));
        const length=scale*(2+energy**2*20+beat*4);
        const x=Math.cos(angle),y=Math.sin(angle);
        ctx.moveTo(x*(radius+3),y*(radius+3));
        ctx.lineTo(x*(radius+3+length),y*(radius+3+length));
      }
      ctx.globalAlpha=alpha*.88;
      ctx.lineWidth=1.6;
      ctx.strokeStyle=color(-20,83);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // A notched petal with a lighter fold. Its projected width changes as it turns.
  const petal=new Path2D("M0 8C-1 6-9 0-5-7Q-3-10 0-6Q4-10 6-6C8-1 4 5 0 8Z");
  const fold=new Path2D("M0 8Q3 1 0-6Q4-10 6-6C8-1 4 5 0 8Z");
  function sakura(ctx,w,h,dt,light) {
    const preview=scene.preview;
    const count=Math.ceil((preview ? 29 : Math.min(200,w*h/8700))*preferences.density/100);
    while(weather.length<count) weather.push({x:Math.random()*w,y:Math.random()*h,z:Math.random(),phase:Math.random()*tau});
    weather.length=count;
    for (const p of weather) {
      const speed=.4+p.z*.8;
      p.phase+=dt*(1.15+speed*.75);
      p.x+=dt*speed*(28+Math.sin(p.phase)*35);
      p.y+=dt*speed*(42+Math.cos(p.phase*2)*9);
      if (p.y>h+14) { p.y=-12;p.x=Math.random()*w; }
      if (p.x>w+12) p.x=-12;
      if (p.x< -12) p.x=w+12;
      const size=(.32+.7*p.z)*(preview ? .8 : 1);
      const tilt=.18+.82*Math.abs(Math.cos(p.phase*.73));
      const dim=!preview && Math.abs(p.y/h-.5)<.2;
      ctx.save();
      ctx.globalAlpha=(.35+.53*p.z)*(dim ? .37 : 1);
      ctx.translate(p.x,p.y);
      ctx.rotate(p.phase*.65+Math.sin(p.phase)*.85);
      ctx.scale(size*tilt,size);
      ctx.fillStyle=light ? "#d64476" : "#ff8db6";
      ctx.fill(petal);
      ctx.fillStyle=light ? "#ff8aaf" : "#ffccdb";
      ctx.fill(fold);
      ctx.restore();
    }
  }

  // Audio passes straight to the speakers. Only the analysis branch reads it.
  function connect(track) {
    if (audio!==track) {
      seed=songHue(round.song?.title || "Katana");
      hue=track.external && !track.bands ? seed : 220;
      low=mid=high=0;
      rings.length=0;
    }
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
    rings.length=0;
    pending.length=0;
    sync();
  }

  function sync() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function burst(x,y,intensity) {
    const size = scene.preview ? .6 : 1;
    if (preferences.rhythm==="water") return ripple(x,y,intensity);
    if (flowing.includes(preferences.rhythm)) return;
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

  const pending=[];
  function key(glyph) {
    if (!audio || audio.paused || preferences.rhythm==="off" || !glyph) return;
    if (pending.length===6) pending.shift();
    pending.push({glyph,word:glyph.parentElement});
    sync();
  }

  function drawKey(glyph) {
    const rect = glyph.getBoundingClientRect();
    focus = {x:rect.left+rect.width/2,y:rect.top+rect.height*.64,time:performance.now()};
    hit = 1;
    burst(focus.x,focus.y,beat);
  }

  function precipitation(ctx,w,h,dt) {
    if (preferences.weather==="sakura") return sakura(ctx,w,h,dt,document.documentElement.classList.contains("light"));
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

  // Use one analyser and draw at the edges, keeping the typing rows clear.
  const flowing=["aurora","silk","meteor","orbit"];
  function drawFlow(ctx,w,h,now,intensity,style) {
    const preview=scene.preview,t=now*.001,light=document.documentElement.classList.contains("light");
    const power=Math.min(1,low*.66+mid*.28+.38*hit+.42*beat);
    const tint=(offset,brightness=68)=>"hsl("+((hue+offset+720)%360)+" 91% "+(light?brightness*.52:brightness)+"%)";
    const amp=f=>{
      if (analyser && !preview) return spectrum[1+Math.floor(f*f*161)]/255;
      const band=f<.32?low:f<.65?mid:high;
      return Math.max(.02,band*(.68+.26*Math.cos(f*41-t*3)+.18*Math.sin(f*21+t*2)));
    };
    ctx.save();
    ctx.globalCompositeOperation=light?"source-over":"lighter";
    ctx.lineJoin="round";
    const grad=ctx.createLinearGradient(0,0,w,0);
    for(let i=0;i<5;i++) grad.addColorStop(i/4,tint(-64+36*i));
    const scale=preview?.48:Math.min(1.45,h/800);
    if (style==="aurora") {
      const n=preview?80:192;
      for(let j=0;j<2;j++) {
        const extent=preview?h*.75:h*.22;
        const path=new Path2D();
        for(let i=0;i<=n;i++) {
          const f=i/n,x=f*w;
          const ridge=.51+.18*Math.sin(6*f+t+j)+.13*Math.sin(14*f-t*.8+j)+.12*Math.cos(23*f+t*.7);
          const y=extent*(ridge+.16*power)+j*extent*.19;
          const depth=extent*(.27+.54*amp(Math.abs(f*2-1))+.29*power);
          const color=tint(-63+128*f+25*j);
          const column=ctx.createLinearGradient(x,y-depth,x,y);
          column.addColorStop(0,"transparent");column.addColorStop(.85,color);column.addColorStop(1,"transparent");
          ctx.fillStyle=column;
          ctx.globalAlpha=intensity*(.28+power*.33)*(.84+.16*Math.cos(f*175+2*t));
          ctx.fillRect(x,y-depth,w/n+.5,depth);
          path.lineTo(x,y-depth*.13);
        }
        ctx.strokeStyle=grad;ctx.lineWidth=1.3;ctx.globalAlpha=intensity*(.31+power*.38);ctx.stroke(path);
      }
      for(let i=0;i<96;i++){
        const f=(i*.618034)%1,y=(.5+.47*Math.sin(i*18.7+t*.2))*h*(preview?.96:.32);
        ctx.globalAlpha=intensity*(.49+.42*Math.cos(t*2+i));
        ctx.fillStyle=tint(f*110-55,85);
        const d=(1.5+high*2+beat)*scale;
        ctx.fillRect(w*f,y,d,d);
      }
    } else if (style==="silk") {
      const ht=preview?h*.42:h*.105;
      ctx.strokeStyle=grad;
      for (let k=0;k<21;k++) {
        const z=k/20;
        ctx.beginPath();
        for(let j=0;j<=144;j++){
          const f=j/144, a=f*tau;
          const wave=Math.sin(a*1.5+z*2+t*1.1)*.52+Math.cos(a*3.2-t+z*1.5)*.24+
            Math.sin(a*6+t*2+z)*(.06+high*.18);
          const v=wave*(.75+power*.9)+.46*(z-.5)+amp(Math.abs(2*f-1))*.18;
          ctx.lineTo(f*w,h-ht*(1.18+v));
        }
        ctx.lineWidth=k%10===0?1.8:1;
        ctx.globalAlpha=intensity*(k%10===0?.84:.19);
        ctx.stroke();
      }
    } else if (style==="orbit") {
      const radius=preview?h*.37:Math.min(w*.26,h*.245);
      const n=preview?60:180;
      ctx.translate(w*.5,preview?h*.52:h*.48);
      for (let i=0;i<3;i++) {
        ctx.save();
        ctx.rotate(i*1.07+t*.12);ctx.beginPath();
        ctx.ellipse(0,0,radius*(1.1+power*.28),radius*.6,0,0,tau);
        ctx.lineWidth=1.4;ctx.strokeStyle=tint(52*i-44);
        ctx.globalAlpha=intensity*.26;ctx.stroke();
        const a=t*(1+i*.36);
        ctx.beginPath();ctx.arc(Math.cos(a)*radius*(1.1+power*.28),Math.sin(a)*radius*.6,scale*(4+beat*3),0,tau);
        ctx.globalAlpha=intensity;ctx.fillStyle=tint(i*40,80);ctx.fill();
        ctx.restore();
      }
      for(let i=0;i<n;i++) {
        const a=tau*i/n, x=Math.cos(a),y=Math.sin(a),energy=amp(Math.abs(i*2/n-1));
        const start=radius*(.94+.08*beat+.04*hit),end=start+radius*(.033+.48*energy**2);
        ctx.strokeStyle=tint(x*58+y*25,72);ctx.globalAlpha=intensity*(.15+.72*y*y);
        ctx.lineWidth=preview?1.4:2.5;
        ctx.beginPath();ctx.moveTo(start*x,start*y);ctx.lineTo(end*x,end*y);ctx.stroke();
        ctx.fillStyle=tint(x*90,80);
        ctx.fillRect(end*1.055*x,end*1.055*y,2*scale,2*scale);
      }
    } else {
      const count=preview?15:44;
      for (let i=0;i<count;i++) {
        const z=(i*.618034)%1;
        const p=(z+t*(.21+z*.32))%1;
        const x=(((i*.3977)%1)*1.48-.45*p)*w,y=(p*1.45-.22)*h;
        const len=(45+100*z+75*power)*scale;
        const color=tint(z*170-70);
        const trail=ctx.createLinearGradient(x,y,x+len,y-len*.74);
        trail.addColorStop(0,color);trail.addColorStop(1,"transparent");
        ctx.strokeStyle=trail;ctx.lineWidth=scale*(1+2*z);
        const dim=!preview && Math.abs(y/h-.5)<.2;
        ctx.globalAlpha=Math.min(1,intensity*(.42+.5*z+.38*power)*(dim?.27:1));
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+len,y-len*.74);ctx.stroke();
        ctx.fillStyle=tint(z*120,89);
        ctx.beginPath();ctx.arc(x,y,scale*(1+2*z+beat*1.6),0,tau);ctx.fill();
      }
    }
    ctx.restore();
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
    if (!preview && !analyser && audio.bands?.length) {
      const level=audio.bands[Math.min(audio.bands.length-3,3*Math.floor(audio.currentTime*10))]/255;
      onset=level>.14 && level>bass+.055 && now-lastBeat>190;
      bass+=(level-bass)*(1-Math.exp(-7*dt));
    }
    const style=preferences.rhythm;
    if (style==="water" || flowing.includes(style)) listenBands(preview,dt,now);
    if (!preview) for (const {glyph,word} of pending) {
      if (glyph.isConnected) drawKey(glyph);
      else if (word?.isConnected) drawKey(word);
    }
    if (onset) {
      lastBeat=now;
      beat=1;
      if (!preview && preferences.rhythm!=="spectrum" && (preferences.rhythm!=="water" || (!pending.length && focus && now-focus.time<450))) {
        if (focus && now-focus.time<600) burst(focus.x,focus.y,.85);
        else if (current) {
          const r=current.getBoundingClientRect();
          burst(r.left+r.width*.5,r.bottom-6,.4);
        }
      }
    }
    const intensity = preferences.rhythmLevel/100;
    if (flowing.includes(style)) return drawFlow(ctx,w,h,now,intensity,style);
    if (preferences.rhythm==="water") return drawWater(ctx,dt,now,intensity,document.documentElement.classList.contains("light"));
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
    if (scene && (scene.canvas!==canvas || scene.rhythm!==preferences.rhythm ||
        scene.weather!==preferences.weather || (!showBeat && !showWeather))) {
      scene.canvas.width=0;
      scene=null;
      particles=[];
      rings.length=0;
    }
    if (!showBeat || preview) pending.length=0;
    if (!showWeather && !showBeat) return;
    const {width:w,height:h}=canvas.getBoundingClientRect();
    if (!w || !h) return;
    const width=Math.round(w*devicePixelRatio),height=Math.round(h*devicePixelRatio);
    if (!scene || canvas.width!==width || canvas.height!==height || scene.w!==w || scene.h!==h) {
      canvas.width=width;
      canvas.height=height;
      weather=[];
      scene={canvas,preview,w,h,ctx:canvas.getContext("2d"),weather:preferences.weather,rhythm:preferences.rhythm};
      scene.ctx.setTransform(width/w,0,0,height/h,0,0);
      lastBeat=0;
    }
    const dt=Math.min(.05,(now-last)/1000);
    last=now;
    scene.ctx.clearRect(0,0,w,h);
    if (showWeather) precipitation(scene.ctx,w,h,dt);
    if (showBeat) rhythm(scene.ctx,w,h,dt,now);
    pending.length=0;
    sync();
  }

  return {sync,connect,stop,key};
})();

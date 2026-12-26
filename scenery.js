"use strict";

// Static artwork is rasterized only when changing landscape or display size.
// The separate transparent effects canvas never needs to redraw the scenery.
const Scenery=(()=>{
  const names={off:"Без пейзажа",fort:"Снежная крепость",sea:"Море",peaks:"Горы",
    woods:"Лес",gate:"Сакура",city:"Неоновый город",dunes:"Пустыня"};
  function paint(canvas,kind,w,h) {
    canvas.width=w; canvas.height=h;
    const c=canvas.getContext("2d");
    const width=Math.max(1100,900*w/h),height=900;
    const X=t=>width*t;
    c.scale(w/width,h/height);
    let state=57611;
    const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
    const rect=(x,y,w,h,fill)=>{c.fillStyle=fill;c.fillRect(x,y,w,h);};
    function poly(points,fill) {
      c.beginPath();
      for(const [x,y] of points)c.lineTo(x,y);
      c.closePath();c.fillStyle=fill;c.fill();
    }
    function line(x,y,u,v,col,size=1) {
      c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle=col;c.lineWidth=size;c.stroke();
    }
    function disk(x,y,r,col){
      c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=col;c.fill();
    }
    function gradient(a,b,...stops) {
      const g=c.createLinearGradient(0,a,0,b);
      stops.forEach((v,i)=>g.addColorStop(i/(stops.length-1),v));
      return g;
    }
    function glow(x,y,r,col){
      const g=c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+"00");
      rect(x-r,y-r,2*r,2*r,g);
    }
    const night=kind==="city",snow=kind==="fort",sea=kind==="sea",forest=kind==="woods",pink=kind==="gate";
    const [sky,sky2,haze,far,mid,ink,sun]={
      fort:["#07182e","#375983","#aecfee","#516f94","#263f5e","#081629","#fff5d5"],
      sea:["#0b1b42","#27578d","#86c6d6","#416983","#163f5d","#081934","#fff6d8"],
      peaks:["#241d43","#c76074","#ffc48e","#94526d","#442f54","#17172f","#ffe1a3"],
      woods:["#092827","#29685e","#aec586","#549481","#235954","#041b20","#ffeeae"],
      gate:["#311838","#c76a8c","#ffbc9b","#955975","#522943","#210f2a","#fff0ca"],
      city:["#130f31","#5e39a2","#f080b7","#673984","#282352","#0c0c25","#ffadbc"],
      dunes:["#2a2340","#be593f","#ffbd67","#ba5741","#8a3837","#28142c","#ffe596"]
    }[kind];
    const mx=X(snow?.25:forest?.55:pink?.76:night?.24:.73),my=sea?211:night?237:forest?250:195;
    rect(0,0,width,height,gradient(0,720,sky,sky2,haze));
    glow(mx,my,410,sun+"60");
    for(let i=0;i<width*.34;i++){
      const x=rand()*width,y=rand()**1.5*380,r=rand()**3*1.6+.32;
      disk(x,y,r,"#fffde8a0");
      if(r>1.8) {line(x-4,y,x+4,y,"#ffffffaa");line(x,y-5,x,y+5,"#ffffffaa");}
    }
    const radius=night?102:forest?58:pink?86:sea?63:74;
    glow(mx,my,2*radius,sun+"85");
    disk(mx,my,radius,sun);
    if(night) for(let j=0;j<7;j++){
      const y=j*11,d=Math.sqrt(radius*radius-y*y);
      rect(mx-d,my+y,d*2,2+j*.8,sky2);
    }
    for(let j=0;j<36;j++) {
      const x=rand()*width,y=125+rand()*300,a=rand()*180+60;
      poly([[x-a,y],[x,y-3-rand()*12],[x+a*.6,y-2],[x+a,y+1],[x-a*.6,y+2]],j%3?haze+"25":sky+"2a");
    }
    function ridge(base,amp,col,steps=12) {
      const knots=Array.from({length:steps+2},()=>rand()-.5);
      const points=[[0,height]];
      for(let x=0;x<=width+5;x+=4) {
        const f=x/width*steps,i=Math.floor(f),p=f-i;
        points.push([x,base+amp*(knots[i]*(1-p)+knots[i+1]*p)+Math.sin(x*.035)*7+5*rand()]);
      }
      poly([...points,[width,height]],col);
    }
    function pine(x,y,s,color,frost=false){
      c.save();c.translate(x,y);c.scale(s,s);
      poly([[-3,1],[0,-143],[4,1]],color);
      for(let i=0;i<11;i++) {
        const t=-146+i*10,d=(i+3)*(2.2+rand());
        for(const sign of [-1,1]) {
          const a=d*sign,b=t+22+rand()*16;
          poly([[0,t],[a*.6,t+20],[a,b],[a*.53,b-4],[a*.61,b],[0,b-6]],color);
          if(s>1.3) for(let j=0;j<4;j++) {
            const k=.3+rand()*.65,p=t+(b-t)*k;
            poly([[a*k,p-1],[a*k+sign*7,p+5+rand()*7],[a*k-sign*4,p+3]],color);
          }
          if(frost) poly([[0,t+1],[a*.63,t+17],[a,b],[a*.52,t+20],[0,t+5]],"#b6d2e873");
        }
      }
      c.restore();
    }
    function water(y,color) {
      rect(0,y,width,height-y,gradient(y,height,color,mid,ink));
      for(let i=0;i<2400;i++){
        const z=rand(),row=y+(height-y)*z;
        const x=i%3?rand()*width:mx+(rand()-.5)*(45+z*250);
        const length=(2+rand()**2*68)*(.25+z);
        const bright=Math.abs(x-mx)<(12+rand()*(40+z*140));
        rect(x-length*.5,row,length,1+z*2,bright?sun+(rand()>.5?"a0":"49"):rand()>.5?haze+"35":ink+"38");
      }
    }
    function roof(x,y,s,levels) {
      c.save();c.translate(x,y);c.scale(s,s);
      for(let n=0;n<levels;n++){
        const w=112-n*14,t=-n*49;
        rect(-w*.76,t-44,1.52*w,46,ink);
        rect(-w*.76,t-32,1.52*w,31,mid);
        for(let i=-Math.floor(w/17);i<=Math.floor(w/17);i++) {
          const a=i*12;
          rect(a-3,t-22,7,12,rand()>.46?"#ffca78":ink);
          rect(a,t-22,1,13,ink);
        }
        rect(-w*.83,t-6,w*1.66,6,ink);
        const top=t-64-(n===levels-1?20:0);
        const edge=new Path2D();
        edge.moveTo(-w,t-47);
        edge.quadraticCurveTo(-w*.67,t-28,0,top);
        edge.quadraticCurveTo(w*.67,t-28,w,t-47);
        edge.lineTo(w*.91,t-33);edge.quadraticCurveTo(0,t-21,-w*.91,t-33);edge.closePath();
        c.fillStyle=ink;c.fill(edge);
        c.strokeStyle=snow?"#cbe5fd":"#f5a982";c.lineWidth=4;
        c.beginPath();c.moveTo(-w,t-48);c.quadraticCurveTo(-w*.67,t-29,0,top);
        c.quadraticCurveTo(w*.67,t-29,w,t-48);c.stroke();
        if(n===levels-1){
          line(0,top,0,top-39,ink,3);
          for(let k=1;k<5;k++)rect(-7,top-6*k,14,2,ink);
          disk(0,top-40,3,sun);
        }
      }
      c.restore();
    }
    function mountain(x,y,span) {
      const l=[],r=[],crags=[];
      for(let i=0;i<=65;i++){
        const t=i/65;
        const dy=span*(.57*t+.12*t*t);
        l.push([x-span*t,y+dy+Math.sin(t*35)*8+rand()*15]);
        r.push([x+span*t,y+dy+Math.sin(t*27)*12+rand()*15]);
        crags.push([x-span*t*(.24+.055*Math.sin(t*42)+rand()*.07),y+dy]);
      }
      poly([...l,...r.slice().reverse()],mid);
      poly([...r,...crags.slice().reverse()],gradient(y,y+span*.43,far,mid));
      const lit=snow?"#dcefff":sun;
      for(const side of [-1,1]) {
        const edge=side<0?l:r;
        for(let i=0;i<32;i++) {
          const a=edge[i],b=edge[i+1],depth=span*(.03+.18*rand())*(1-i/36);
          const base=[a[0]+side*depth*(.1+rand()*.72),a[1]+depth];
          poly([a,b,base],side>0?lit+(i<12?"6d":"29"):"#efeaff28");
        }
        // Break up the snow line with alternating outcrops and gullies.
        const cap=edge.slice(0,10);
        for(let i=9;i>=0;i--) {
          const k=i/9,d=span*(.04+rand()*.06);
          cap.push([crags[9][0]*(1-k)+edge[9][0]*k+side*d*.24,y+span*.12+d]);
        }
        poly([...cap,...crags.slice(0,12).reverse()],side>0?lit+"96":"#cddaf170");
      }
      for(let j=2;j<24;j++) {
        const [u,v]=crags[j],d=span*rand()*.25;
        poly([[u,v],[u+d,v+d*1.1],[u+9,v+16]],mid+"8e");
      }
    }
    if (kind==="dunes") {
      for(let i=0;i<6;i++) {
        const y=380+i*86,x=X(i%2?.27:.76);
        c.fillStyle=gradient(y-95,y+170,i<3?haze:far,i<3?far:ink);
        c.beginPath();c.moveTo(0,900);c.lineTo(0,y+44);
        c.bezierCurveTo(x*.48,y+140,x*.6,y-90,x,y-70);
        c.bezierCurveTo(x+190,y-36,width-170,y+144,width,y+65);c.lineTo(width,900);c.fill();
        c.fillStyle=i<3?mid+"66":ink+"99";c.beginPath();c.moveTo(x,y-70);
        c.bezierCurveTo(x+145,y+26,x-56,y+63,x-245,y+186);
        c.lineTo(width,y+260);c.lineTo(width,y+65);
        c.bezierCurveTo(width-170,y+144,x+190,y-36,x,y-70);c.fill();
      }
      for(let i=0;i<400;i++) disk(rand()*width,rand()*300+600,rand()*1.7,"#ffcc6d98");
    } else if(night) {
      for(let n=0;n<3;n++) {
        const col=[far,mid,ink][n];
        for(let x=-15;x<width;){
          const bw=30+rand()*68,y=455+n*124-rand()*260-100*Math.abs(x/width-.5);
          rect(x,y,bw,900-y,col);rect(x+5,y-12,bw*.65,14,col);
          if(rand()<.34) {line(x+bw*.5,y,x+bw*.5,y-66,col,2);disk(x+bw*.5,y-66,2,"#ff8196");}
          for(let dx=7;dx<bw-6;dx+=9) for(let j=y+12;j<900;j+=13)
            if(rand()<.34) rect(x+dx,j,4,6,rand()>.6?"#90dfff88":"#ffd28b80");
          if(n===2 && rand()<.6){
            const glowColor=rand()<.5?"#fc50bb":"#57e5fd";
            rect(x+4,y+12,3,118,glowColor);glow(x+7,y+65,95,glowColor+"40");
          }
          x+=bw+3;
        }
      }
      water(786,mid);
      for(let i=0;i<220;i++)rect(X(rand()),786+rand()*118,rand()*27,2,i%2?"#ff64c080":"#66deff90");
    } else {
      ridge(415,242,far,11);
      if(!forest && !sea) {
        mountain(X(.19),snow?231:167,X(.56));
        mountain(X(.57),327,X(.35));
      }
      if(sea) {
        ridge(564,128,mid);
        water(568,"#5192b0");
        const x=X(.145);
        poly([[0,600],[x-60,529],[x+56,518],[x+199,620],[0,654]],ink);
        poly([[x-25,539],[x-14,357],[x+14,357],[x+28,539]],"#aab8ca");
        poly([[x-25,539],[x-14,357],[x,357],[x,539]],mid);
        rect(x-24,346,48,16,ink);rect(x-16,321,32,25,sun);
        poly([[x-25,321],[x,295],[x+25,321]],ink);
        poly([[x+14,332],[width,157],[width,394]],"#fff2c818");
        glow(x,333,76,"#ffeab8bf");
        for(let i=0;i<12;i++){
          const a=X(.45+rand()*.32),b=272+rand()*126,s=5+rand()*11;
          c.strokeStyle=ink;c.lineWidth=2;c.beginPath();c.moveTo(a-s,b-3);
          c.quadraticCurveTo(a-3,b-4,a,b+3);c.quadraticCurveTo(a+4,b-4,a+s,b-5);c.stroke();
        }
      } else {
        ridge(546,163,mid,10);
        if(forest || pink) water(632,far);
        if(snow) {
          const x=X(.803);
          poly([[x-260,634],[x-159,413],[x+130,405],[x+265,659]],mid);
          roof(x,432,1.13,5);roof(x-155,515,.68,3);roof(x+161,518,.76,3);
          for(let i=0;i<8;i++)roof(x-250+i*70,570,.45,1);
        }
        if(pink) {
          const x=X(.235),y=463;
          for(const d of [-1,1]){
            poly([[x+102*d,y],[x+124*d,y],[x+150*d,y+312],[x+114*d,y+312]],"#9f303c");
            rect(x+d*132-22,y+250,44,74,ink);
          }
          rect(x-165,y+43,330,16,"#be3645");rect(x-14,y,28,55,"#9f303c");
          poly([[x-207,y-42],[x,y-22],[x+207,y-42],[x+181,y-5],[x,y+8],[x-181,y-5]],"#dc4c4a");
          poly([[x-214,y-56],[x,y-35],[x+214,y-56],[x+200,y-35],[x,y-17],[x-200,y-35]],ink);
          rect(x-12,y+5,24,36,"#291635");
          roof(X(.8),637,.63,4);
        }
      }
      if(!sea && !pink) {
        for(let row=0;row<3;row++){
          const count=w<480?45:110;
          for(let i=0;i<count;i++){
            const t=rand(),z=Math.abs(t-.52)*2;
            if(forest && z<.28+row*.16) continue;
            const y=705+row*105+42*Math.sin(t*7)-84*z;
            const size=(.32+.36*row)*(.55+rand())*(forest?2.45:.85);
            const color=row===0?mid:ink;
            pine(t*width,y+21,size,color,snow && row===2);
            if(forest) poly([[t*width-28,y-7],[t*width+27,y-7],[t*width+72,905],[t*width-74,905]],color);
            else rect(t*width-9,y,23,940-y,color);
          }
        }
        if(forest) {
          for(let i=0;i<12;i++) pine(X(i%2?rand()*.16:1-rand()*.13),995,4+rand()*3,ink);
          for(let j=0;j<130;j++) {
            const x=X(rand()),y=500+rand()*390;
            glow(x,y,12+rand()*19,"#d8ff6a6b");disk(x,y,.8+rand()*2,"#f5ffb1");
          }
        } else ridge(845,99,ink);
        if(snow) {
          ridge(880,59,"#7794ad");
          for(let i=0;i<12;i++)pine(X(i%2?rand()*.15:1-rand()*.17),926,.95+rand()*1.52,ink,true);
        }
      }
      if(pink || sea){
        for(const side of [0,1]) {
          c.save();c.translate(width*side,0);c.scale(side?-1:1,1);
          poly([[0,753],[65,761],[150,822],[294,829],[389,900],[0,900]],ink);
          if(sea) for(let i=0;i<5;i++)pine(rand()*163,840,.5+rand()*1.1,ink);
          if(pink) {
            poly([[0,740],[86,422],[37,256],[185,165],[316,116],[157,146],[0,245]],ink);
            for(let j=0;j<64;j++) {
              const x=rand()*X(side?.29:.34),y=78+Math.cos(x/102+side)*54+rand()*98;
              poly([[0,229],[x,y-4],[x,y+1],[0,245]],ink);
              const tint=["#612345","#a84968","#cb6587","#fa9eb7"][Math.floor(rand()*4)];
              for(let k=0;k<36;k++) {
                const px=x+rand()*76-38,py=y+rand()*40-20;
                disk(px,py,rand()*8+3,tint);
                disk(px-2,py-5,rand()*3+1,"#ffdaed88");
              }
            }
          }
          c.restore();
        }
      }
    }
  }
  let frame=0,stamp="";
  function draw(){
    frame=0;
    const key=preferences.scenery,canvas=$("landscape"),sample=$("scenePreview");
    const active=Object.hasOwn(names,key) && key!=="off";
    canvas.hidden=sample.hidden=$("landscapeLevel").hidden=!active;
    if (!active) {
      if (stamp) canvas.width=sample.width=0;
      stamp="";
      return;
    }
    const w=Math.round(innerWidth*devicePixelRatio),h=Math.round(innerHeight*devicePixelRatio);
    const opacity=preferences.sceneLevel/100;
    canvas.style.opacity=opacity;
    sample.style.opacity=opacity*.52;
    if (stamp!==[key,w,h].join("/") && w && h) {
      paint(canvas,key,w,h);
      sample.width=900;sample.height=300;
      sample.getContext("2d").drawImage(canvas,0,0,900,300);
      stamp=[key,w,h].join("/");
    }
  }
  function sync(){
    for(const b of $("sceneCards").children) b.setAttribute("aria-pressed",b.dataset.scene===preferences.scenery);
    if (!frame) frame=requestAnimationFrame(draw);
  }
  function mount(){
    for(const [key,name] of Object.entries(names)) {
      $("scenery").append(new Option(name,key));
      const b=document.createElement("button"),canvas=document.createElement("canvas");
      b.type="button";b.dataset.scene=key;
      if (key!=="off") paint(canvas,key,300,150);
      b.append(canvas,name);
      b.onclick=()=>{$("scenery").value=key;$("scenery").dispatchEvent(new Event("input"));};
      $("sceneCards").append(b);
    }
    window.addEventListener("resize",sync);
  }
  return {mount,sync};
})();

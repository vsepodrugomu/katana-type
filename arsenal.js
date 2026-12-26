"use strict";

const Arsenal=(()=>{
  const weapons={
    katana:{name:"Катана",effect:"slash",hint:"удар катаной"},
    ember:{name:"Огненный вихрь",effect:"split",hint:"огненный срез"},
    frost:{name:"Первый снег",effect:"shatter",hint:"ледяной срез"},
    moon:{name:"Затмение",effect:"pulse",hint:"лунный импульс"},
    blossom:{name:"Сакура",effect:"scatter",hint:"взмах сакуры"},
    storm:{name:"Гроза",effect:"cross",hint:"двойной удар"},
    axe:{name:"Топор",effect:"split",hint:"удар топором"},
    saw:{name:"Пила",effect:"saw",hint:"распил"},
    nata:{name:"Тесак",effect:"chop",hint:"удар тесаком"}
  };
  const idOf=key=>Object.hasOwn(weapons,key) ? key : "katana";
  const selected=()=>weapons[idOf(preferences.weapon)];
  const effect=()=>preferences.finishFX==="auto" ? selected().effect : preferences.finishFX;

  // Each weapon keeps the same proportions in its card, preview and timer.
  function illustration(type,id) {
    const w=330;
    const paint=name=>"url(#"+id+"-"+name+")";
    const steel=paint("steel"), leather=paint("grip"),wrap=paint("wrap"),dark=paint("dark");
    const pin=(x,y,r=3)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+dark+'"/><circle cx="'+x+'" cy="'+y+'" r="'+r*.58+'" fill="'+steel+'"/>';
    const rect=(x,y,l,h,fill,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+l+'" height="'+h+'" rx="'+r+'" fill="'+fill+'"/>';
    const path=(d,fill)=>'<path d="'+d+'" fill="'+fill+'"/>';
    const grip=Math.round(Math.max(72,w*.17));
    let shape="";
    const blades={
      ember:["#fa542c","#ffd97a","#821c1d","M84 33 Q236 41 328 12 Q304 56 84 54Z"],
      frost:["#5abcec","#d9fbff","#355d99","M83 31 L272 24 326 10 307 32 270 42 83 51Z"],
      moon:["#39364f","#ffdb83","#1e203c","M85 34 Q214 49 329 8 Q292 55 85 51Z"],
      blossom:["#f390b7","#fff1dd","#934764","M85 32 Q213 38 286 26 L326 15 Q303 46 85 50Z"],
      storm:["#26ceb4","#bdfcef","#135668","M84 29 L286 26 329 17 303 38 84 49Z"]
    };
    if (blades[type]) {
      const [color,edge,hilt,outline]=blades[type];
      const disk=(x,y,r,fill)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'"/>';
      const facet="color-mix(in srgb,"+color+" 76%,var(--blade))";
      shape=path(outline,edge);
      if (type==="ember") {
        shape+=path("M85 32Q229 42 328 12Q272 46 85 49Z",facet)
          +path("M89 33L134 41 123 34 180 38 167 34 225 37 215 32 278 26 264 25 322 15Q240 36 85 29Z",hilt)
          +path("M103 47L132 41 126 46 179 40 158 45 234 38Q169 49 103 47",edge)
          +path("M74 29L54 9 77 17 91 9 86 31 107 48 89 47 79 70 69 60 70 44 55 43Z",color);
      } else if (type==="frost") {
        shape+=path("M84 30L270 23 327 10 299 29 260 36 84 47Z",facet)
          +path("M92 30L265 24 208 33 189 29 126 38Z",hilt)
          +path("M90 47L146 31 130 44 222 26 204 39 230 27 259 36 315 15 299 30Z","#ffffff88")
          +path("M71 23L78 3 87 28 103 41 87 48 79 70 71 52 63 42Z",edge);
      } else if (type==="moon") {
        shape+=path("M85 33Q214 47 329 8Q270 53 85 47Z",facet)
          +path("M84 35Q203 49 287 25 Q219 49 84 42Z","#121325")
          +disk(79,40,26,edge)+disk(79,40,21,hilt)+disk(82,37,15,edge)+disk(88,33,14,hilt);
        for(let i=0;i<5;i++)shape+=disk(109+i*13,41,3-i*.45,edge);
      } else if (type==="blossom") {
        shape+=path("M85 31Q209 37 286 25L326 15 Q271 43 85 46Z",facet);
        for(let i=0;i<6;i++) {
          const a=i*Math.PI/3;
          shape+=disk(79+Math.cos(a)*16,39+Math.sin(a)*16,11,color)
            +disk(79+Math.cos(a)*17,39+Math.sin(a)*17,6,edge);
        }
        shape+=disk(79,39,12,hilt);
        for(let i=0;i<6;i++) shape+='<path d="M0 0Q5 -9 13 -4Q9 4 0 0" transform="translate('+(112+i*24)+' '+(40-i%2*4)+')" fill="'+edge+'"/>';
      } else {
        shape+=path("M84 28L287 25 329 17 298 34 84 45Z",facet)
          +path("M84 28L291 25 225 32 238 28 156 37 174 31 84 39Z",hilt)
          +path("M89 43L167 31 150 38 235 28 218 35 301 26 200 40 211 34 132 44 148 37Z",edge)
          +path("M68 35L99 6 86 31 100 32 61 74 72 46 59 45Z",edge);
      }
      shape+=rect(6,30,68,20,hilt,6)+rect(8,30,58,20,wrap,4)+rect(3,29,9,22,edge,3)
        +rect(66,28,8,24,edge,1)+rect(86,30,13,20,steel,2)+rect(90,31,3,18,color)
        +path("M12 32H66V35H12Z","#fff5");
      for(let x=19;x<66;x+=14)shape+=path("M"+x+" 36l5 4-5 4-5-4Z",edge);
      shape+=path("M10 50Q26 65 43 54L59 61Q33 74 10 50",color);
    } else if(type==="axe") {
      // Trace the supplied frame in its original coordinates, then rotate the whole
      // tool as a unit. The hidden section of the haft follows the visible curve.
      return `<svg class="weaponArt hatchet" aria-hidden="true" viewBox="-21 -54 337 142">
        <g transform="rotate(121) translate(-810 -465)" stroke-linejoin="round" stroke-linecap="round">
          <path fill="#604333" stroke="#1b1218" stroke-width="3.3"
            d="M651 272 Q688 330 736 408 L790 474 Q794 479 803 477 Q829 471 826 462 L823 454
               C766 392 690 310 680 250Z"/>
          <path fill="var(--axe-wood)" stroke="#27181a" stroke-width="2.6"
            d="M656 272 Q675 304 710 346 C746 391 774 434 795 454 Q800 460 822 453
               C768 395 693 310 680 251Z"/>
          <path fill="#482c27" opacity=".82" d="M654 270L680 253L685 266Q673 284 663 283Z"/>
          <path fill="none" stroke="#f9dab1" stroke-width="2.7" opacity=".55"
            d="M686 281 Q696 306 737 357L816 450"/>
          <path fill="none" stroke="#896146" stroke-width="2.3" d="M735 375L784 436M788 438L795 446"/>
          <circle cx="797" cy="441" r="4.3" fill="#331b13" stroke="#956c4a" stroke-width="1.6"/>
          <path fill="#140f16" stroke="#100e17" stroke-width="3.8"
            d="M618 222 Q623 216 647 212 C669 208 696 187 714 184 Q727 182 757 217
               Q699 239 680 259 Q663 281 645 280 Q626 248 618 229Z"/>
          <path fill="var(--axe-iron)"
            d="M618 225 Q623 216 649 212 C669 207 698 187 714 185 Q726 183 755 216
               Q698 237 680 249 C655 274 649 272 643 273Z"/>
          <path fill="#817c87" d="M618 224Q621 218 648 212C671 207 697 187 714 185Q727 184 751 212
            Q725 189 715 190C697 194 671 213 649 217Q628 220 619 229Z"/>
          <path fill="none" stroke="#a49ba5" stroke-width="2.1" d="M621 223L649 215Q661 213 691 197"/>
          <path fill="none" stroke="#29232c" stroke-width="3" d="M716 191Q723 191 746 210"/>
        </g></svg>`;
    } else if(type==="saw") {
      const join=grip+17,n=Math.max(12,Math.floor((w-join-13)/8));
      let teeth="M"+(join+8)+" 42";
      for(let j=1;j<=n;j++){
        const x=join+8+(w-join-14)*j/n,y=42+12*j/n;
        teeth+="L"+(x-2)+" "+(y+6)+"L"+x+" "+y;
      }
      shape=path("M"+join+" 26L"+(w-2)+" 10L"+(w-6)+" 54L"+(join+8)+" 42Z",steel)
        +path(teeth+"Z","var(--blade)")
        +path("M"+join+" 24L"+(w-1)+" 7l-2 8L"+join+" 31Z",dark)
        +path("M"+join+" 29L"+(w-3)+" 12v2L"+join+" 30Z","#ffffff80")
        +path("M"+(join+15)+" 34l24-1-7 4h-18Z","var(--grip)")
        +pin(w-23,26,4)+rect(1,26,join+4,20,leather,7)
        +rect(10,27,grip-6,18,wrap,4)+rect(1,25,9,22,steel,3)
        +rect(grip,24,15,24,dark,3)+rect(grip+5,23,4,26,steel,2)+pin(grip-10,36);
    } else if(type==="nata") {
      const x=Math.round(w*.27);
      shape=path("M"+x+" 24L"+(w-4)+" 10Q"+w+" 24 "+(w-9)+" 45Q"+(w-18)+" 63 "+(w-72)+" 62L"+(x+10)+" 50Z",steel)
        +path("M"+x+" 23L"+(w-4)+" 10L"+(w-11)+" 27Q"+(w-19)+" 48 "+(w-72)+" 49L"+x+" 42Z",dark)
        +path("M"+(x+7)+" 28L"+(w-26)+" 15L"+(w-45)+" 20L"+(x+7)+" 30Z","#fff5")
        +path("M"+(x+14)+" 36h38l-12 4h-26Z","var(--grip)")
        +path("M"+(w-99)+" 55q78 5 87-25q-8 39-87 30Z","#fff6")
        +pin(w-36,30,6)
        +path("M1 29Q3 23 10 23L"+x+" 24L"+(x+6)+" 51Q"+(x/2)+" 40 6 55L1 51Z",leather)
        +path("M5 46L"+(x-7)+" 36v7L5 53Z","#170e1966")
        +pin(16,37,5)+pin(x-17,35,5)+pin(x/2,36,4)+rect(x-5,21,13,32,dark,3)+rect(x,22,5,30,steel,1);
    } else {
      shape=path("M"+grip+" 31Q"+(w*.82)+" 38 "+(w-2)+" 21Q"+(w-18)+" 42 "+(w-81)+" 44Q"+(w*.67)+" 53 "+grip+" 46Z",steel)
        +path("M"+grip+" 32Q"+(w*.82)+" 39 "+(w-3)+" 21Q"+(w-28)+" 44 "+grip+" 39Z","#191826aa")
        +rect(0,27,grip,23,leather,8)+rect(6,27,grip-9,23,wrap,5)
        +rect(0,27,9,23,steel,4)+rect(grip-10,27,10,23,steel,2)
        +rect(grip,14,9,49,dark,4)+rect(grip+1,17,3,42,steel,2)+rect(grip+9,29,14,19,steel,2);
    }
    const gradient=(name,colors)=>'<linearGradient id="'+id+'-'+name+'" x2="0" y2="1">'+colors.map((c,i)=>
      '<stop offset="'+(i/(colors.length-1))+'" stop-color="'+c+'"/>').join("")+'</linearGradient>';
    const defs=gradient("steel",["#ffffff","var(--blade)","color-mix(in srgb,var(--blade) 62%,#242430)","var(--blade)","#fff"])
      +gradient("grip",["color-mix(in srgb,var(--grip) 72%,white)","var(--grip)","color-mix(in srgb,var(--grip) 48%,#100e14)"])
      +gradient("dark",["#73737c","#30313b","#191923","#474955"])
      +'<pattern id="'+id+'-wrap" width="17" height="20" patternUnits="userSpaceOnUse">'
      +'<path d="M-5-5L22 25M-5 25L22-5" stroke="#181620bb" stroke-width="5"/>'
      +'<path d="M-3-5L22 24" stroke="white" opacity=".22" stroke-width="1.5"/></pattern>';
    const model='<g id="'+id+'-item">'+shape+'</g>';
    return '<svg class="weaponArt" aria-hidden="true" viewBox="0 0 330 80"><defs>'+defs+model+
      '</defs><use href="#'+id+'-item"/></svg>';
  }

  let field,preview,meter,readout;
  function draw(el,key,id) {
    if(el.dataset.shape===key) return;
    el.dataset.shape=key;
    el.innerHTML=illustration(key,id);
  }
  function clockLabel(sec) {
    return String(Math.floor(sec/60)).padStart(2,"0")+":"+String(sec%60).padStart(2,"0");
  }
  function update(left,duration) {
    if (!meter) return;
    const seconds=Math.ceil(Math.max(left,0)/1000);
    const fraction=Math.min(1,Math.max(0,left/duration));
    meter.style.transform="scaleX("+fraction+")";
    if (readout.dataset.seconds!==String(seconds)) {
      readout.dataset.seconds=seconds;
      readout.textContent=clockLabel(seconds);
      $("weaponBar").classList.toggle("low",seconds<=5 && seconds>0);
    }
  }
  function scale(container,seconds) {
    if(container.dataset.duration===String(seconds)) return;
    container.dataset.duration=seconds;
    const marks=container.querySelector(".timeMarks");
    marks.replaceChildren();
    for(let i=0;i<seconds;i++) marks.append(document.createElement("i"));
  }
  function prepare(seconds) {
    seconds=[15,30,60].includes(seconds) ? seconds : 30;
    scale($("weaponBar"),seconds);
    scale($("timerPreview"),seconds);
    $("demoTime").textContent=clockLabel(Math.ceil(seconds*.6));
  }
  function sync() {
    const type=idOf(preferences.weapon);
    document.documentElement.dataset.weapon=type;
    document.documentElement.dataset.finish=effect();
    $("hitHint").textContent=selected().hint;
    for(const b of $("weaponList").children) b.setAttribute("aria-pressed",b.dataset.kind===type);
    field.hidden=preview.hidden=!preferences.showWeapon;
    draw(field,type,"field");
    draw(preview,type,"demo");
  }
  function mount(){
    field=$("timerWeapon");
    meter=$("weaponBar").querySelector(".weaponTime");
    readout=$("timeLabel");
    preview=$("weaponPreview");
    for(const [key,info] of Object.entries(weapons)){
      const opt=new Option(info.name,key);
      $("weapon").append(opt);
      const b=document.createElement("button");
      b.type="button";
      b.dataset.kind=key;
      b.innerHTML=illustration(key,"pick-"+key);
      b.append(info.name);
      b.onclick=()=>{
        $("weapon").value=key;
        $("weapon").dispatchEvent(new Event("input"));
      };
      $("weaponList").append(b);
    }
    prepare(preferences.seconds);
    update(preferences.seconds*1000,preferences.seconds*1000);
    sync();
  }
  function recoil(demo) {
    const el=demo ? preview : field;
    if(!el?.clientWidth) return;
    const kick={katana:"translateX(4px)",axe:"translateY(3px) rotate(.3deg)",saw:"translateX(-8px)",nata:"rotate(.4deg)"};
    el.getAnimations().forEach(a=>a.cancel());
    el.animate([{transform:"none"},{transform:kick[idOf(preferences.weapon)] || kick.katana,offset:.23},{transform:"none"}],
      {duration:185,easing:"ease-out"});
  }
  return {mount,sync,update,prepare,selected,effect,recoil,illustration,weapons};
})();
if(typeof module!=="undefined") module.exports=Arsenal;

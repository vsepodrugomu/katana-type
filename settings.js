"use strict";

const colorNames = {
  background: "Фон", text: "Слова", active: "Текущее слово", typed: "Верно",
  mistake: "Ошибка", accent: "Интерфейс", caret: "Курсор", past: "Разрезано",
  blade: "Лезвие", grip: "Рукоять", cut: "Удар", spark: "Искры"
};
// Each theme sets every color. Changing themes leaves the other controls alone.
const themes = {
  "Ронин": "000000 aaaab1 f5f4f3 ffd3a2 ff737a ff4856 ff4856 48484d dbdbdf ff4856 ff3449 fff3c9",
  "Сакура": "1e101e c7a3bd fff0fd ffb4d8 ff7079 ff8ec4 ffc68f 775169 ffd3e9 ff79ad ff79b0 fff6cf",
  "Лёд": "081728 91b5cc f2fcff 5be9ef ff897d 65caff 99f8ff 395776 cbfaff 5c97ff 55e2ff e5fcff",
  "Бамбук": "081912 96b8a7 effff5 87efa3 ff897f a4eb76 d1ff86 415e4c cef89e 65c782 a6ee52 fff7b5",
  "Закат": "241419 d8aba0 fff5dd ffbd5d ff706d ff8c52 ffd880 80514c ffd084 ff7343 ff7e27 ffffca",
  "Неон": "110c25 a9a1d0 ffffff 53ffdc ff609e bc96ff 62ffe5 574584 7bf9fc f14bc5 e45aff 89ffff",
  "Бумага": "fff6df 665849 291f1b 006352 b51830 9f2d18 a51f18 b9a687 5b5452 a83a24 c42221 ffa92a",
  "Котик": "19162b bfb5db fff6ec ffd48a ff7e93 caa2ff f7bafd 686081 e8dfff bf98ff d29eff ffe6a8",
  "Мопс": "251b19 d6bba9 fff4de 98e4cf ff8492 ffb577 ffd296 796254 ffe1b4 ff976b ffb26d fff1b6",
  "Зайчик": "102520 a4caba f6ffed ffc4cf ff8086 9ae5b2 ffc9af 507566 d3fae4 f6a8bd a6f3c6 ffe5aa",
  "Снег": "f5f7fc 545e74 111426 1854ad c52146 274589 0051b8 aab5cf 454e70 455fc7 2865ff 1fcdea"
};
const pets={"Котик":"cat","Мопс":"pug","Зайчик":"bunny"};
const decodeTheme = name => Object.fromEntries(themes[name].split(" ").map((hex, i) =>
  [Object.keys(colorNames)[i], "#" + hex]));
const defaults = {
  ...decodeTheme("Ронин"), axeGrip:"#c4a37c", axeBlade:"#43373a", typeface:"Jet", size:100, spacing:0, gap:68, cursor:"bar",
  scenery:"off", sceneLevel:80, songCursor:true, weapon:"katana", showWeapon:true, finishFX:"auto", uiFont:"Plex", uiMotion:"soft",
  errorStyle:"hint", letters:"ink", voice:"steel", volume:80, pitch:100, particles:true, sounds:true,
  catFur:"#b69bef", pugFur:"#ffd69b", bunnyFur:"#fff9ee",
  pet:"cat", showPet:false, keySound:"mechanical", keyVolume:30,
  auto:false, hints:true, length:"all", pack:"common",
  rhythm:reducedMotion.matches ? "off" : "sparks", rhythmLevel:65, weather:"off", density:45
};

function restorePetChoice(saved) {
  // 1.25 used "off" in place of a separate visibility preference.
  if (!saved || typeof saved.showPet==="boolean") return;
  preferences.showPet=Object.values(pets).includes(saved.pet);
  if (!preferences.showPet) preferences.pet=defaults.pet;
}

function luminance(hex) {
  const values = hex.slice(1).match(/../g).map(s => parseInt(s,16) / 255)
    .map(c => c <= .04045 ? c / 12.92 : ((c+.055)/1.055)**2.4);
  return values[0]*.2126 + values[1]*.7152 + values[2]*.0722;
}

// The same symbol is used for the theme preview and the in-game companion.
// Clearing overrides restores the artist's original shading.
function paintPets(pet) {
  $("petCorner").hidden=!preferences.showPet || pet==="off";
  $("petColors").hidden=pet==="off";
  if (pet!=="off") {
    $("petBody").setAttribute("href","#pet-"+pet);
    $("resetFur").disabled=preferences[pet+"Fur"]===defaults[pet+"Fur"];
  }
  const style=document.documentElement.style;
  for (const animal of Object.values(pets)) {
    const key=animal+"Fur", coat=preferences[key];
    $(key).parentElement.hidden=animal!==pet;
    const custom=coat!==defaults[key] && /^#[a-f0-9]{6}$/i.test(coat);
    const dark=custom && luminance(coat)<.2;
    const mix=amount=>"color-mix(in srgb,"+coat+" "+amount+"%,"+(dark ? "#fff4ea" : "#291d34")+")";
    const tones={
      coat, shade:mix(90), tail:mix(80), stripe:mix(62), mark:mix(72),
      light:"color-mix(in srgb,"+coat+" 74%,#fff5e3)",
      ink:dark ? "#fff5e3" : "#271c29"
    };
    for (const [part,tone] of Object.entries(tones))
      style.setProperty("--"+animal+"-"+part,custom ? tone : "");
  }
}

function applyAppearance() {
  const root = document.documentElement;
  const p = preferences;
  for (const key in colorNames) {
    root.style.setProperty(key === "cut" ? "--slash" : "--" + key, p[key]);
  }
  root.style.setProperty("--axe-wood",p.axeGrip);
  root.style.setProperty("--axe-iron",p.axeBlade);
  root.style.setProperty("--face", p.typeface);
  root.style.setProperty("--size", p.size / 100);
  root.style.setProperty("--track", p.spacing / 100 + "em");
  root.style.setProperty("--space", p.gap / 100 + "em");
  root.style.setProperty("--on-accent", luminance(p.accent) > .18 ? "#000" : "#fff");
  root.dataset.face = p.typeface;
  root.dataset.cursor = p.cursor;
  root.dataset.letters=p.letters;
  root.dataset.errorStyle=p.errorStyle;
  root.dataset.motion=p.uiMotion;
  setValue("rhythmInfo",p.rhythm==="water" ?
    "Круги расходятся от букв. Бас и высокие частоты меняют цвет. Без доступа к звуку цвет зависит от названия трека." :
    "В песне эффект реагирует на бас и верные нажатия. Фон виден во всех режимах.");
  root.style.setProperty("--ui",(p.uiFont==="system" ? "" : p.uiFont+",")+'"Segoe UI",Arial,sans-serif');
  Arsenal.sync();
  root.classList.toggle("light", luminance(p.background) > .32);
  Scenery.sync();
  document.querySelector("footer").hidden = !p.hints;
  document.querySelector('meta[name="theme-color"]').content = p.background;
  const bg = luminance(p.background) + .05;
  $("contrast").hidden = !["text","active","typed","mistake"].some(key => {
    const ratio = (luminance(p[key])+.05) / bg;
    return Math.max(ratio, 1/ratio) < 2;
  });
  const pet=Object.values(pets).includes(p.pet) ? p.pet : "off";
  root.dataset.pet=pet;
  paintPets(pet);
  for (const button of document.querySelectorAll("[data-theme]")) {
    const name=button.dataset.theme;
    const colors = decodeTheme(name);
    button.setAttribute("aria-pressed", Object.keys(colors).every(k => colors[k] === p[k]));
  }
}

function sampleWords() {
  const ru = preferences.lang === "ru";
  $("sample").lang = preferences.lang;
  const word = $("sampleWord");
  word.dataset.text = ru ? "катана" : "katana";
  word.replaceChildren();
  for (const c of word.dataset.text.slice(0,2)) {
    const glyph=document.createElement("span");
    glyph.className="glyph typed";
    glyph.dataset.input=c;
    glyph.textContent=c;
    word.append(glyph);
  }
  const caret=document.createElement("span");
  caret.className="caret";
  const showError=!$("textPanel").hidden;
  if (showError) {
    const glyph=document.createElement("span");
    glyph.className="glyph error";
    glyph.textContent=glyph.dataset.expected=word.dataset.text[2];
    const actual=document.createElement("span");
    actual.className="bad";
    actual.textContent=ru ? "р" : "r";
    glyph.append(actual);
    word.append(glyph);
  }
  word.append(caret,word.dataset.text.slice(showError ? 3 : 2));
  $("sampleNext").textContent = ru ? "ветер" : "wind";
  $("counts").textContent = preferences.numbers ?
    "Фразы с числами · Русский — "+NumberPhrases.templates("ru",preferences.length,preferences.pack).length+
      " / English — "+NumberPhrases.templates("en",preferences.length,preferences.pack).length :
    "Русский — " + wordPool("ru", preferences.length,preferences.pack).length.toLocaleString("ru") +
    "  /  English — " + wordPool("en", preferences.length,preferences.pack).length.toLocaleString("ru");
  if (round.start !== null && !finished && (preferences.length !== round.length || preferences.pack !== round.pack))
    $("counts").textContent += ". Изменится со следующего раунда.";
}

function syncSettings() {
  stopDemo();
  // Profiles created before 1.9 stored the animation switch as a boolean.
  if (typeof preferences.letters==="boolean") preferences.letters=preferences.letters?"ink":"none";
  $("soundNote").hidden = true;
  for(const key of ["blade","grip","axeBlade","axeGrip"]) {
    $(key).parentElement.hidden=key.startsWith("axe") !== (preferences.weapon==="axe");
  }
  for (const id in defaults) {
    const el = $(id);
    if (el.type === "checkbox") el.checked = preferences[id];
    else el.value = preferences[id];
    if (el.type === "color") $(id + "Hex").value = preferences[id].toUpperCase();
    if (el.type === "range") el.nextElementSibling.textContent = preferences[id] + "%";
  }
  syncControls();
  TypingSound.sync();
  warmBlade();
  applyAppearance();
  sampleWords();
  Visuals.sync();
}

function setupSettings() {
  Scenery.mount();
  if (window.gameDisplay) {
    $("screenOption").hidden=$("resolution").hidden=false;
    $("fullScreen").onchange=()=>window.gameDisplay.fullScreen($("fullScreen").checked);
    window.gameDisplay.listen(({full,width,height})=>{
      $("fullScreen").checked=full;
      $("resolution").textContent="Разрешение игры · "+width+" × "+height+" пикселей";
    });
  }
  for(const font of $("typeface").options) font.style.fontFamily=font.value+", var(--ui)";
  for(const font of $("uiFont").options) font.style.fontFamily=font.value==="system" ? "system-ui" : font.value;
  Arsenal.mount();
  setupProfiles();
  $("demo").onclick=()=>runDemo(true);
  $("resetFur").onclick=()=>{
    if (!Object.values(pets).includes(preferences.pet)) return;
    const key=preferences.pet+"Fur";
    preferences[key]=defaults[key];
    syncSettings();
    save();
  };
  const furLabels=Object.fromEntries(Object.values(pets).map(pet=>[pet+"Fur","Цвет шерсти"]));
  for (const [key,label] of Object.entries({...colorNames,...furLabels,axeBlade:"Лезвие",axeGrip:"Рукоять"})) {
    const cell = document.createElement("div");
    cell.innerHTML = '<label for="' + key + '">' + label + '</label><input type="color" id="' + key +
      '"><input type="text" spellcheck="false" maxlength="7" aria-label="' + label +
      ' HEX" id="' + key + 'Hex">';
    const group=key in furLabels ? "petColors" :
      ["blade","grip","cut","spark","axeGrip","axeBlade"].includes(key) ? "metal" : "palette";
    $(group).append(cell);
    const hex = $(key+"Hex");
    hex.oninput = () => {
      if (!/^#?[0-9a-f]{6}$/i.test(hex.value)) return;
      preferences[key] = "#" + hex.value.slice(-6).toLowerCase();
      $(key).value = preferences[key];
      applyAppearance();
      save();
    };
    hex.onblur = () => hex.value = preferences[key].toUpperCase();
  }
  $("metal").prepend($("axeBlade").parentElement,$("axeGrip").parentElement);
  for (const name in themes) {
    const colors = decodeTheme(name);
    const b = document.createElement("button");
    b.textContent = name;
    b.dataset.theme=name;
    if (pets[name]) {
      const image=document.createElementNS("http://www.w3.org/2000/svg","svg");
      image.setAttribute("aria-hidden","true");
      image.setAttribute("viewBox","0 0 220 170");
      const use=document.createElementNS(image.namespaceURI,"use");
      use.setAttribute("href","#pet-"+pets[name]);
      image.append(use);
      const palette=document.createElement("span");
      for (const color of [colors.accent,colors.typed,colors.active]) {
        const dot=document.createElement("i");
        dot.style.background=color;
        palette.append(dot);
      }
      b.append(image,palette);
    }
    b.style.background = colors.background;
    b.style.color = colors.active;
    b.style.setProperty("--chip",colors.accent);
    b.onclick = () => {
      Object.assign(preferences,colors);
      if (pets[name]) preferences.pet=pets[name];
      preferences.showPet=!!pets[name];
      syncSettings();
      save();
    };
    $(pets[name] ? "petThemes" : "themes").append(b);
  }
  for (const id in defaults) {
    const el = $(id);
    el.oninput = () => {
      if (el.type === "checkbox") preferences[id] = el.checked;
      else if (el.type === "range") preferences[id] = el.valueAsNumber;
      else preferences[id] = el.value;
      if (id==="pet") preferences.showPet=true;
      if (id==="keyVolume") {
        el.nextElementSibling.textContent=preferences.keyVolume+"%";
        TypingSound.sync();
      } else syncSettings();
      save();
      if (id==="keySound") TypingSound.preview();
      if (["weapon","finishFX","particles"].includes(id)) runDemo(true);
      if (["letters","typeface"].includes(id)) runDemo(false);
    };
  }
  for (const tab of $("tabs").children) {
    tab.onclick = () => {
      stopDemo();
      for (const b of $("tabs").children) {
        b.setAttribute("aria-pressed", b === tab);
        $(b.dataset.panel).hidden = b !== tab;
      }
      $("panels").scrollTop = 0;
      Scenery.sync();
      $("timerPreview").hidden=tab.dataset.panel!=="sword";
      sampleWords();
      Visuals.sync();
    };
  }
  $("tabs").firstElementChild.click();
  $("listenKeys").onclick=()=>TypingSound.preview();
  $("keyVolume").onchange=()=>TypingSound.preview(1);
  $("tryKeys").onkeydown=e=>{
    if (!e.ctrlKey && !e.altKey && !e.metaKey && (e.key.length===1 || e.key==="Backspace")) {
      TypingSound.cancel();
      TypingSound.tap(e.key);
    }
  };
  $("options").addEventListener("close",()=>{
    TypingSound.cancel();
    $("tryKeys").value="";
  });
  $("listen").onclick = () => {
    stopDemo();
    previewStrike();
    play("cut");
    $("soundNote").hidden = preferences.sounds && preferences.volume > 0;
  };
  $("done").onclick = () => $("options").close();
  $("restore").onclick = () => {
    Object.assign(preferences, defaults);
    syncSettings();
    save();
  };
  syncSettings();
}

function setupProfiles() {
  const profiles = preferences.profiles ??= [];
  function render() {
    $("savedProfiles").replaceChildren();
    for (const profile of profiles) {
      const row = document.createElement("div");
      const load = document.createElement("button");
      const remove = document.createElement("button");
      load.textContent = profile.name;
      load.style.background = profile.values.background;
      load.style.color = profile.values.active;
      load.style.borderLeftColor = profile.values.accent;
      load.onclick = () => {
        Object.assign(preferences, defaults, profile.values);
        restorePetChoice(profile.values);
        syncSettings();
        save();
        $("profileStatus").textContent = "Выбран набор «" + profile.name + "».";
      };
      remove.textContent = "Удалить";
      remove.onblur = () => remove.textContent = "Удалить";
      remove.onclick = () => {
        if (remove.textContent === "Удалить") {
          remove.textContent = "Подтвердить";
          return;
        }
        profiles.splice(profiles.indexOf(profile), 1);
        save();
        render();
        $("profileStatus").textContent = "Набор удалён.";
      };
      row.append(load,remove);
      $("savedProfiles").append(row);
    }
  }
  $("newProfile").onsubmit = event => {
    event.preventDefault();
    const name = $("profileName").value.trim();
    if (!name || profiles.some(p => p.name === name)) {
      $("profileStatus").textContent = "Введите уникальное название.";
      return;
    }
    const values = Object.fromEntries(Object.keys(defaults).map(key => [key, preferences[key]]));
    profiles.unshift({name,values});
    save();
    $("profileName").value = "";
    $("profileStatus").textContent = "Набор сохранён.";
    render();
  };
  render();
}


// One-shot, silent preview. Playback never types in the real round or changes its clock.
let demoTimer=0;
function stopDemo(){
  clearTimeout(demoTimer);
  $("options").querySelectorAll(".strike").forEach(fx=>fx.remove());
  if (!demoTimer) return;
  demoTimer=0;
  $("sampleWord").className="active word";
  sampleWords();
}
function previewStrike(){
  const word=$("sampleWord");
  word.textContent=word.dataset.text;
  word.className="word sliced";
  strike(word,preferences.particles);
  demoTimer=setTimeout(stopDemo,640);
}
function runDemo(hit){
  stopDemo();
  if (reducedMotion.matches || !$("options").open) return;
  const word=$("sampleWord");
  const chars=Array.from(word.dataset.text,letter=>{
    const span=document.createElement("span");
    span.textContent=letter;
    span.className="glyph";
    return span;
  });
  const caret=document.createElement("span");
  caret.className="caret";
  word.replaceChildren(caret,...chars);
  let i=0;
  function step(){
    if (!$("options").open) return stopDemo();
    if (i<chars.length) {
      const glyph=chars[i++];
      glyph.dataset.input=glyph.textContent;
      glyph.classList.add("typed");
      glyph.after(caret);
      demoTimer=setTimeout(step,hit?65:118);
    } else if (hit) previewStrike();
    else demoTimer=setTimeout(stopDemo,480);
  }
  demoTimer=setTimeout(step,50);
}

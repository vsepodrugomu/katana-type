"use strict";

const $ = id => document.getElementById(id);
const input = $("input");
const words = $("words");
const preferences = {
  ...defaults, frequentAvailable:true, numbers:false, seconds: 30, lang: "ru", records: {}, player:"Игрок", boards:{}
};
try {
  const saved=JSON.parse(localStorage.getItem("katana-type-v1"));
  Object.assign(preferences,saved);
  restorePetChoice(saved);
  if (!saved?.frequentAvailable && (saved?.pack==="mixed" || (!saved?.mixedAvailable && saved?.pack==="full"))) preferences.pack="common";
  if (saved && !("songCursor" in saved) && saved.typeface==="Dot") preferences.typeface=defaults.typeface;
} catch { /* Local storage may be disabled for file URLs. */ }

function save() {
  try { localStorage.setItem("katana-type-v1", JSON.stringify(preferences)); }
  catch { /* Keep session records in memory. */ }
}

let round, current, pausedAt = null, finished, timer;
function play(effect) {
  if (preferences.sounds) sound(effect);
}

function syncControls() {
  for (const id of ["sounds", "auto", "particles"]) $(id).checked = preferences[id];
  $("numbers").setAttribute("aria-pressed",preferences.numbers);
  $("audio").setAttribute("aria-pressed", preferences.sounds);
  $("audio").title = preferences.sounds ? "Выключить звуковые эффекты" : "Включить звуковые эффекты";
  $("audio").querySelector("use").setAttribute("href", preferences.sounds ? "#sound" : "#mute");
  $("cutHint").hidden = (!round?.ranked && !round?.match && preferences.auto) || finished;
  for (const b of $("durations").children) b.setAttribute("aria-pressed", Number(b.textContent) === (round?.ranked ? round.duration/1000 : preferences.seconds));
  for (const b of $("languages").children) {
    b.setAttribute("aria-pressed", b.lang === (round?.ranked || round?.match ? round.lang : preferences.lang));
    if (b.lang === (round?.ranked || round?.match ? round.lang : preferences.lang)) $("language").querySelector("span").textContent = b.textContent;
  }
}

function syncAutoTyping() {
  const button=$("liveAutoType");
  button.hidden=!round.song || !!round.match;
  button.setAttribute("aria-pressed",String(!!round.autoTyping));
  button.title=round.autoTyping ? "Выключить автопечать" : "Включить автопечать. Результат не сохранится.";
  document.body.classList.toggle("demoSong",!!round.assisted && !round.match);
  document.body.classList.toggle("watchSong",!round.autoTyping && round.song?.mode==="watch" && !round.match);
}

let rowFrame=0;
function reset(intro = false, song = null, race = null, match = null) {
  cancelAnimationFrame(timer);
  cancelAnimationFrame(rowFrame);
  rowFrame=0;
  if (round?.song) stopTrack(round.song.audio, song);
  document.querySelectorAll(".strike").forEach(fx => fx.remove());
  const contest=match || race;
  round = song ? new Lyrics.SongRound(song) : contest ? new Round(contest.lang,contest.seconds,false,"all","common") :
    new Round(preferences.lang, preferences.seconds, intro, preferences.length, preferences.pack, preferences.numbers);
  if (match) {
    if (!song) {
      round.words=CommonWords.deal(CommonWords.lists[match.lang],match.seed,match.mode==="race"?50:2000);
      round.start=match.start;
    }
    round.match=match;
  }
  if (race) {
    round.ranked=race;
    round.words=CommonWords.deal(CommonWords.lists[race.lang],race.seed);
    setValue("raceBadge","Онлайн · "+race.name+" · "+race.seconds+" с · "+(race.lang==="ru"?"Русский":"English"));
  }
  $("raceBadge").hidden=!race;
  $("raceResult").hidden=true;
  setValue("again",race ? "К тренировке" : "Ещё раз");
  $("numbers").hidden=!!race || !!match;
  $("restart").querySelector("kbd").nextSibling.textContent=race ? " к тренировке" : " заново";
  document.body.classList.toggle("inSong", !!song);
  syncAutoTyping();
  $("transport").hidden = $("nowPlaying").hidden = !song;
  $("roundRank").hidden = !!song;
  round.player = race?.player || preferences.player;
  finished = false;
  pausedAt = null;
  input.value = "";
  $("arena").hidden = false;
  Arsenal.prepare(match?.seconds || race?.seconds || preferences.seconds);
  $("results").hidden = true;
  $("notice").textContent = "";
  $("remaining").hidden = !match;
  $("durations").hidden = !!match;
  $("durations").inert = !!race || !!match;
  $("numbers").disabled = $("language").disabled = !!race || !!match;
  syncControls();
  words.classList.toggle("phrases",!!round.numbers);
  words.lang = song ? "und" : round.lang;
  words.replaceChildren();
  addWords(0);
  current = words.querySelector(".word");
  if (song) startTrack(song);
  paintEntry();
  if (match && !song) tick();
  else refresh();
  focusTyping();
}

function focusTyping() {
  if (!finished && matchMedia("(pointer:fine)").matches) input.focus({preventScroll:true});
}

function addWords(first) {
  const batch = document.createDocumentFragment();
  let container=batch;
  for (let i=first;i<round.words.length;i++) {
    const start=round.phraseStarts?.has(i);
    if (i>=first+60 && (!round.numbers || start)) break;
    if (start) {
      container=document.createElement("div");
      container.className="numberPhrase";
      container.lang=round.lang;
      batch.append(container);
    }
    const text=round.words[i];
    const span = document.createElement("span");
    span.className = "word";
    if (round.song) span.dataset.index=i;
    if (round.song) span.lang = /[а-яё]/i.test(text) ? "ru" : "en";
    if (round.numbers && /^[0-9]/.test(text)) {
      // Keep the number next to its noun when wrapping a phrase.
      span.lang="en";
      const quantity=document.createElement("span");
      quantity.lang=round.lang;
      quantity.className="quantity";
      container.append(quantity);
      container=quantity;
    }
    span.dataset.text = span.textContent = text;
    container.append(span);
  }
  words.append(batch);
}

// Keep the active glyph nodes stable across edits, including held Backspace.
let entryView;
function paintEntry() {
  if (!current) return;
  if (entryView?.word!==current || !current.classList.contains("active")) {
    const glyphs=Array.from(round.target,letter=>{
      const span=document.createElement("span");
      span.className="glyph";
      span.textContent=letter;
      return span;
    });
    // Fixed zero-width stops let a key move the cursor without reflowing the text.
    const stops=Array.from({length:glyphs.length+1},(_,i)=>{
      const stop=document.createElement("span");
      stop.className=i===0 ? "caretStop caret" : "caretStop";
      return stop;
    });
    current.classList.add("active");
    current.replaceChildren(stops[0],...glyphs.flatMap((glyph,i)=>[glyph,stops[i+1]]));
    entryView={word:current,glyphs,stops,entry:"",extra:null};
  }
  const {glyphs,stops,entry}=entryView;
  const next=round.entry;
  if (entry===next) return;
  // Round appends or erases a character. Restoring a word starts from "".
  const length=Math.min(next.length,glyphs.length);
  for (let i=Math.min(entry.length,next.length);i<Math.min(glyphs.length,Math.max(entry.length,next.length));i++) {
    const char=glyphs[i], letter=next[i];
    if (char.lastElementChild) char.lastElementChild.remove();
    char.dataset.input=letter || "";
    char.className=!letter ? "glyph" : letter===round.target[i] ? "glyph typed" : "glyph error";
    if (letter && letter!==round.target[i]) {
      char.dataset.expected=round.target[i];
      const actual=document.createElement("span");
      actual.className="bad";
      actual.textContent=letter;
      char.append(actual);
    }
  }
  const before=Math.min(entry.length,glyphs.length);
  if (length!==before) {
    stops[before].classList.remove("caret");
    stops[length].classList.add("caret");
  }
  if (next.length>glyphs.length) {
    if (!entryView.extra) {
      entryView.extra=document.createElement("span");
      entryView.extra.className="extra";
      current.append(entryView.extra);
    }
    entryView.extra.textContent="+"+next.slice(glyphs.length);
  } else if (entryView.extra) {
    entryView.extra.remove();
    entryView.extra=null;
  }
  entryView.entry=next;
}

function alignRows() {
  if (finished || !current) return;
  const items=round.numbers ? words.querySelectorAll(".word") : words.children;
  // Keep the preceding line visible so a strike never covers the next word.
  const top = current.offsetTop - current.offsetHeight - 1;
  let count=0;
  while (count<items.length && items[count].offsetTop<top) count++;
  if (count) {
    const before = current.offsetTop;
    for (const word of Array.from(items).slice(0,count)) {
      let node=word;
      do {
        const parent=node.parentElement;
        node.remove();
        node=parent;
      } while (node!==words && !node.childElementCount);
    }
    const delta = current.offsetTop - before;
    for (const fx of document.querySelectorAll(".strike")) {
      fx.style.top = parseFloat(fx.style.top) + delta + "px";
    }
  }
  const visible=round.numbers && count ? words.querySelectorAll(".word") : items;
  if (visible.length < 35) {
    const remaining=visible.length - Array.from(visible).indexOf(current);
    addWords(round.index + remaining);
  }
}

function setValue(id, text) {
  if ($(id).textContent !== String(text)) $(id).textContent = text;
}

function refresh(now = performance.now()) {
  if (round.song) updateTrack();
  const {left, wpm, accuracy} = round.stats(now);
  setValue("speed", wpm);
  setValue("accuracy", accuracy + "%");
  setValue("remaining", round.match?.mode==="race" ? round.cuts+"/50" : Math.ceil(left / 1000) + " с");
  if (!round.song) Arsenal.update(left,round.duration);
  if (!left) finish(wpm, accuracy);
}

function tick() {
  if (pausedAt !== null || finished) return;
  refresh();
  if (!finished) timer = requestAnimationFrame(tick);
}

function finish(wpm, accuracy) {
  if (finished) return;
  finished = true;
  cancelAnimationFrame(timer);
  document.querySelectorAll(".strike").forEach(fx => fx.remove());
  if (!round.autoTyping && round.exact) round.commit(false);
  play("finish");
  input.blur();
  $("arena").hidden = true;
  $("results").hidden = false;
  $("remaining").hidden = true;
  $("durations").hidden = false;
  $("durations").inert = !!round.match;
  $("numbers").disabled = $("language").disabled = !!round.match;
  $("cutHint").hidden = true;
  if (round.song) stopTrack(round.song.audio);
  if (round.assisted && !round.match) {
    setValue("roundTitle","Трек завершён");
    setValue("again",round.autoTyping ? "Повторить автопечать" :
      round.song.mode==="watch" ? "Слушать снова" : "Ещё раз");
    $("summary").replaceChildren();
    setValue("notice","");
    return;
  }
  if (round.match) Rooms.finish(wpm,accuracy);
  else saveResult(wpm,accuracy);
  if(round.ranked) {
    setValue("roundRank","Общая таблица");
    Online.finish(round);
  }
  const cuts = round.song ? round.cuts + " / " + (round.words.length-round.firstWord) : round.cuts;
  $("notice").textContent = "";
  $("summary").replaceChildren();
  for (const [label, value] of [["WPM", wpm], ["Точность", accuracy + "%"], ["Разрублено", cuts], ["Лучшая серия", round.best]]) {
    const stat = document.createElement("div");
    const number = document.createElement("strong");
    number.textContent = value;
    stat.append(number, label);
    $("summary").append(stat);
  }
}

// The opposite paw can finish lifting while this one strikes.
const petTyping=(()=>{
  let next="Left";
  const animations=new Map();
  function animate(id,frames,duration) {
    animations.get(id)?.cancel();
    animations.set(id,$(id).animate(frames,{duration,easing:"linear"}));
  }
  const moving=()=>!$("petCorner").hidden && !reducedMotion.matches && preferences.uiMotion!=="off";
  function tap(key) {
    TypingSound.tap(key);
    if (!moving()) return;
    const space=key===" ", erase=key==="Backspace";
    const side=erase ? "Right" : next;
    next=side==="Left" ? "Right" : "Left";
    const speed=preferences.uiMotion==="quick" ? 136 : 192;
    // Positions are relative to the shoulder. The right side mirrors the left.
    const x=space ? 22 : erase ? -17 : 1, y=space ? 34 : 24;
    const poses=[
      [0,-20,-11,-25,1,1],
      [.16,x,y,6,1.18,.74],
      [.40,x,y,4,1.11,.82],
      [.78,-22,-16,-31,.97,1.04],
      [1,-20,-11,-25,1,1]
    ];
    animate("paw"+side,poses.map(([offset,x,y,angle,w,h])=>({
      offset,transform:"translate("+x+"px,"+y+"px) rotate("+angle+"deg) scale("+w+","+h+")"
    })),speed);
    const reach=poses.map(([offset,x,y])=>({offset,d:"path('M0 0 L"+x+" "+y+"')"}));
    animate("arm"+side,reach,speed);
    animate("fur"+side,reach,speed);
    animate("pads"+side,[{opacity:1},{opacity:0,offset:.12},{opacity:0,offset:.48},{opacity:1,offset:.76},{opacity:1}],speed);
    animate(space ? "keySpace" : erase ? "keyErase" : "key"+side,[
      {opacity:0},{opacity:1,offset:.16},{opacity:1,offset:.42},{opacity:0}
    ],speed);
    animate("petBody",[{transform:"none"},{transform:"translateY(3px)",offset:.2},{transform:"none"}],speed);
  }
  function celebrate() {
    if (moving()) animate("petBody",[
      {transform:"none"},{transform:"translateY(3px)",offset:.15},{transform:"translateY(-5px)"},{transform:"none"}
    ],220);
  }
  return {tap,celebrate};
})();

function enter(char) {
  if (finished || pausedAt !== null || round.autoTyping || round.song?.mode==="watch") return;
  if (char==="\u00a0" || char==="\u3000") char=" ";
  const now = performance.now();
  if (round.song) {
    if (round.song.audio.paused || round.song.audio.seeking || (round.song.audio.waiting && !(char===" " && round.entry))) return;
    // Input can arrive between two display frames at a word boundary.
    const position=round.elapsed();
    if ((round.loop?.b && position>=round.loop.b) ||
        (round.song.mode==="follow" && position+round.offset>=round.song.starts[round.index+1])) updateTrack();
    if (char!=="Backspace" && (!round.target || round.elapsed() < round.opens)) return;
  }
  if (round.elapsed(now) >= round.duration) return refresh(now);
  if (!round.song) setValue("notice","");
  if (char === "Backspace") {
    const erased=round.backspace(now);
    if (erased) petTyping.tap(char);
    if (round.match && erased==="return") Rooms.scheduleProgress();
    if (erased==="return") {
      const items=words.querySelectorAll(".word");
      const at=current ? Array.prototype.indexOf.call(items,current) : items.length;
      if (current) {
        current.className="word";
        current.textContent=current.dataset.text;
      }
      current=items[at-1];
      current.className="word";
      document.querySelectorAll("body > .strike").forEach(fx=>fx.remove());
      refresh(now);
    }
    paintEntry();
    return;
  }
  if (!round.song) char = char.toLowerCase();
  if (char.length !== 1) return;
  if (!round.song && /[a-zа-яё]/.test(char) && (round.lang === "ru") !== /[а-яё]/.test(char)) {
    $("notice").textContent = round.lang === "ru" ? "Смените раскладку на русскую" : "Смените раскладку на английскую";
    return;
  }
  const ready = round.start === null;
  if (round.song && char !== " " && (round.song.lower ? char.toLowerCase() : char) === round.target[round.entry.length])
    Visuals.key(entryView.glyphs[round.entry.length]);
  const before=round.entry;
  const race=round.match?.mode==="race";
  if (race && char===" " && !round.exact) {
    if (round.entry) setValue("notice","Исправь слово, чтобы продолжить гонку");
    return;
  }
  const result = round.type(char, now, race ? round.index===49 : !round.ranked && !round.match && preferences.auto);
  if (result || before!==round.entry) petTyping.tap(char);
  if (round.match && (result || before!==round.entry)) Rooms.scheduleProgress();
  if (ready && round.start !== null) {
    $("remaining").hidden = !round.song;
    $("durations").hidden = !!round.song;
    $("durations").inert = true;
    $("numbers").disabled = $("language").disabled = true;
    tick();
  }
  if (race && round.cuts===50) {
    const stats=round.stats(now);
    round.finishTime=now;
    return finish(stats.wpm,stats.accuracy);
  }
  if (result) advanceWord(result);
  else paintEntry();
}

function advanceWord(result, silent = false) {
  current.textContent = current.dataset.text;
  current.className = "word " + (result === "cut" ? "sliced" : "skipped");
  const completed=current;
  if (round.numbers) {
    const targets=words.querySelectorAll(".word");
    current=targets[Array.prototype.indexOf.call(targets,current)+1];
  } else current=current.nextElementSibling;
  paintEntry();
  // Coalesce row measurements before the next paint instead of forcing
  // layout in the input handler. Refill immediately at the end of a batch.
  if (!current?.nextElementSibling) alignRows();
  else if (!rowFrame) rowFrame=requestAnimationFrame(()=>{
    rowFrame=0;
    alignRows();
  });
  if (!silent) play(result);
  if (result==="cut") requestAnimationFrame(()=>{
    if (!silent && !finished) petTyping.celebrate();
    if (!finished && completed.isConnected && completed.classList.contains("sliced")) strike(completed,preferences.particles);
  });
}

function setLanguages(open) {
  $("languages").hidden = !open;
  $("language").setAttribute("aria-expanded", open);
}

function restart() {
  if (round.match) return Rooms.again();
  reset(false, round.song);
  input.focus({preventScroll:true});
}
$("again").onclick = $("restart").onclick = restart;
$("numbers").onclick = () => {
  if (round.song || (round.start!==null && !finished)) return;
  preferences.numbers=!preferences.numbers;
  save();
  reset();
};
$("language").onclick = () => setLanguages($("languages").hidden);
document.addEventListener("click", e => {
  if (!e.target.closest(".language")) setLanguages(false);
});
for (const b of $("languages").children) b.onclick = () => {
  preferences.lang = b.lang;
  save();
  setLanguages(false);
  reset();
};
for (const b of $("durations").children) b.onclick = () => {
  preferences.seconds = Number(b.textContent);
  save();
  b.blur();
  reset();
};

function option(id, value) {
  preferences[id] = value;
  save();
  syncControls();
  if (id === "sounds" && value) play("on");
}
$("audio").onclick = () => {
  option("sounds", !preferences.sounds);
  TypingSound.sync();
  $("audio").blur();
  focusTyping();
};

function showDialog(id) {
  if (round.song) pauseForDialog();
  if(round.ranked && !finished) round.ranked.paused=true;
  pausedAt = performance.now();
  cancelAnimationFrame(timer);
  $(id).showModal();
  if (id==="options") Arsenal.sync();
}
$("settings").onclick = () => {
  syncSettings();
  showDialog("options");
};
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.onclick = e => {
    const rect = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < rect.left || e.clientX > rect.right ||
      e.clientY < rect.top || e.clientY > rect.bottom)) dialog.close();
  };
  dialog.onclose = () => {
    if (dialog.id==="room" && Rooms.closed()) return;
    document.activeElement.blur();
    if (round.start !== null && !round.song) round.start += performance.now() - pausedAt;
    pausedAt = null;
    if (dialog.id === "songSetup" && closeSetup()) return;
    if (round.song) resumeAfterDialog();
    if (dialog.id === "options") {
      stopDemo();
      if (!round.ranked && round.start === null && (round.length !== preferences.length || round.pack !== preferences.pack)) reset();
      alignRows();
      document.fonts.ready.then(alignRows);
    }
    if (round.ranked?.paused && !finished) setValue("raceBadge","После паузы · Только локальный зачёт");
    if (round.start !== null && !finished) tick();
    focusTyping();
  };
}

document.addEventListener("keydown", e => {
  if (pausedAt !== null || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const space=e.code==="Space" || e.key===" " || e.key==="Spacebar" || e.key==="\u00a0" || e.key==="\u3000";
  // A click can leave focus on a HUD button. While a word is in progress
  // Space must commit it instead of activating that control a second time.
  if (space && !finished && round.entry && !document.querySelector("dialog[open]")) {
    e.preventDefault();
    focusTyping();
    if (!e.repeat) enter(" ");
    return;
  }
  if (e.target===$("liveRate")) return;
  if ((e.target===$("liveVolume") || e.target===$("liveSeek")) && /^(Arrow|Home|End|Page)/.test(e.key)) return;
  if (!$("languages").hidden) {
    if (e.key === "Escape") setLanguages(false);
    return;
  }
  if (round.match && (e.key==="Escape" || ["Tab","ArrowLeft","ArrowRight","Enter"].includes(e.key) && !e.target.closest("button"))) {
    if (e.key==="Tab") return;
    e.preventDefault();
    if (e.key==="Escape") Rooms.exit();
    if (finished && e.key==="Enter" && !e.repeat) Rooms.again();
    return;
  }
  if (round.song && e.key === "Escape") {
    e.preventDefault();
    reset();
    return;
  }
  if (round.song && !finished && e.key === "F2") {
    e.preventDefault();
    followSong();
    return;
  }
  if (round.song && !finished && (e.key==="ArrowLeft" || e.key==="ArrowRight")) {
    e.preventDefault();
    shiftLyrics(e.key==="ArrowLeft" ? -100 : 100);
    return;
  }
  if (round.song && !finished && e.key === "Enter" && !e.target.closest("button")) {
    e.preventDefault();
    if (!e.repeat) toggleTrack();
    return;
  }
  if (e.key === "Escape" || (e.key === "Tab" && !e.shiftKey && !e.target.closest("button"))) {
    e.preventDefault();
    restart();
    return;
  }
  if (e.key === "Enter" && finished && !e.target.closest("button")) return restart();
  if (space && e.target.closest("button")) return;
  if (finished) return;
  if (space || e.key === "Backspace" || e.key.length === 1) {
    e.preventDefault();
    if (e.target.closest("button")) focusTyping();
    enter(space ? " " : e.key);
  }
});
input.onpaste = e => e.preventDefault();
input.ondrop = e => e.preventDefault();
input.onbeforeinput = e => {
  if (!e.isComposing && e.cancelable && e.inputType==="insertText" && /^[ \u00a0\u3000]$/.test(e.data)) {
    e.preventDefault();
    enter(" ");
    return;
  }
  if (e.inputType === "deleteContentBackward") {
    e.preventDefault();
    enter("Backspace");
  }
};
input.oninput = e => {
  if (e.isComposing) return;
  if (e.inputType === "insertText") {
    for (const char of input.value) enter(char);
  }
  input.value = "";
};
window.addEventListener("resize", alignRows);
document.fonts.ready.then(alignRows);
reset();
setupSettings();
TypingSound.warm();
if (preferences.sounds) prepareSound(false);

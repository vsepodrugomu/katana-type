"use strict";

const $ = id => document.getElementById(id);
const input = $("input");
const words = $("words");
const preferences = {
  ...defaults, seconds: 30, lang: "ru", records: {}
};
try {
  Object.assign(preferences, JSON.parse(localStorage.getItem("katana-type-v1")));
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
  $("audio").setAttribute("aria-pressed", preferences.sounds);
  $("audio").title = preferences.sounds ? "Выключить звук" : "Включить звук";
  $("audio").querySelector("use").setAttribute("href", preferences.sounds ? "#sound" : "#mute");
  $("cutHint").hidden = preferences.auto || finished;
  for (const b of $("durations").children) b.setAttribute("aria-pressed", Number(b.textContent) === preferences.seconds);
  for (const b of $("languages").children) {
    b.setAttribute("aria-pressed", b.lang === preferences.lang);
    if (b.lang === preferences.lang) $("language").querySelector("span").textContent = b.textContent;
  }
}

function reset(intro = false) {
  cancelAnimationFrame(timer);
  document.querySelectorAll(".strike").forEach(fx => fx.remove());
  round = new Round(preferences.lang, preferences.seconds, intro, preferences.length);
  finished = false;
  pausedAt = null;
  input.value = "";
  $("arena").hidden = false;
  $("results").hidden = true;
  $("notice").textContent = "";
  $("remaining").hidden = true;
  $("durations").hidden = false;
  $("language").disabled = false;
  syncControls();
  words.lang = preferences.lang;
  words.replaceChildren();
  addWords(0);
  current = words.firstElementChild;
  paintEntry();
  refresh();
  focusTyping();
}

function focusTyping() {
  if (!finished && matchMedia("(pointer:fine)").matches) input.focus({preventScroll:true});
}

function addWords(first) {
  const batch = document.createDocumentFragment();
  for (const text of round.words.slice(first, first + 60)) {
    const span = document.createElement("span");
    span.className = "word";
    span.dataset.text = span.textContent = text;
    batch.append(span);
  }
  words.append(batch);
}

// Update only changed glyphs. Fast typing should not restart earlier animations.
function paintEntry() {
  if (!current.classList.contains("active")) {
    current.classList.add("active");
    current.replaceChildren();
    for (const letter of round.target) {
      const span = document.createElement("span");
      span.className = "glyph";
      span.textContent = letter;
      current.append(span);
    }
    const caret = document.createElement("span");
    caret.className = "caret";
    current.append(caret);
  }
  const glyphs = current.querySelectorAll(".glyph");
  glyphs.forEach((char, i) => {
    const letter = round.entry[i] || "";
    if ((char.dataset.input || "") === letter) return;
    char.dataset.input = letter;
    char.textContent = round.target[i];
    char.className = "glyph";
    if (!letter) return;
    if (letter === round.target[i]) {
      char.classList.add("typed");
    } else {
      char.classList.add("error");
      char.dataset.expected = round.target[i];
      const actual = document.createElement("span");
      actual.className = "bad";
      actual.textContent = round.entry[i];
      char.append(actual);
    }
  });
  current.querySelector(".extra")?.remove();
  current.insertBefore(current.querySelector(".caret"), glyphs[round.entry.length] || null);
  if (round.entry.length > round.target.length) {
    const extra = document.createElement("span");
    extra.className = "extra";
    extra.textContent = "+" + round.entry.slice(round.target.length);
    current.append(extra);
  }
}

function alignRows() {
  if (finished) return;
  let count = 0;
  let item = words.firstElementChild;
  // Keep the preceding line visible so a strike never covers the next word.
  const top = current.offsetTop - current.offsetHeight - 1;
  while (item && item.offsetTop < top) {
    count++;
    item = item.nextElementSibling;
  }
  if (count) {
    const before = current.offsetTop;
    while (count-- > 0) words.firstElementChild.remove();
    const delta = current.offsetTop - before;
    for (const fx of document.querySelectorAll(".strike")) {
      fx.style.top = parseFloat(fx.style.top) + delta + "px";
    }
  }
  if (words.childElementCount < 35) {
    const remaining = words.childElementCount - Array.from(words.children).indexOf(current);
    addWords(round.index + remaining);
  }
}

function setValue(id, text) {
  if ($(id).textContent !== String(text)) $(id).textContent = text;
}

function refresh(now = performance.now()) {
  const {left, wpm, accuracy} = round.stats(now);
  setValue("speed", wpm);
  setValue("accuracy", accuracy + "%");
  setValue("remaining", Math.ceil(left / 1000) + " с");
  $("progress").style.transform = "scaleX(" + left / round.duration + ")";
  $("progress").classList.toggle("low", left <= 5000);
  if (!left) finish(wpm, accuracy);
}

function tick() {
  if (pausedAt !== null || finished) return;
  refresh();
  if (!finished) timer = requestAnimationFrame(tick);
}

function finish(wpm, accuracy) {
  finished = true;
  cancelAnimationFrame(timer);
  document.querySelectorAll(".strike").forEach(fx => fx.remove());
  if (round.exact) round.commit(false);
  play("finish");
  input.blur();
  $("arena").hidden = true;
  $("results").hidden = false;
  $("remaining").hidden = true;
  $("durations").hidden = false;
  $("language").disabled = false;
  $("cutHint").hidden = true;
  const key = preferences.lang + preferences.seconds;
  const record = wpm > (preferences.records[key] || 0);
  if (record) {
    preferences.records[key] = wpm;
    save();
  }
  $("results").querySelector("h2").textContent = record ? "Новый рекорд!" : "Раунд завершён";
  $("notice").textContent = "";
  $("summary").replaceChildren();
  for (const [label, value] of [["WPM", wpm], ["Точность", accuracy + "%"], ["Разрублено", round.cuts], ["Лучшая серия", round.best]]) {
    const stat = document.createElement("div");
    const number = document.createElement("strong");
    number.textContent = value;
    stat.append(number, label);
    $("summary").append(stat);
  }
}

function enter(char) {
  if (finished || pausedAt !== null) return;
  const now = performance.now();
  if (round.elapsed(now) >= round.duration) return refresh(now);
  $("notice").textContent = "";
  if (char === "Backspace") {
    round.entry = round.entry.slice(0, -1);
    paintEntry();
    return;
  }
  char = char.toLowerCase();
  if (char.length !== 1) return;
  if (/[a-zа-яё]/.test(char) && (preferences.lang === "ru") !== /[а-яё]/.test(char)) {
    $("notice").textContent = preferences.lang === "ru" ? "Смените раскладку на русскую" : "Смените раскладку на английскую";
    return;
  }
  const ready = round.start === null;
  const result = round.type(char, now, preferences.auto);
  if (ready && round.start !== null) {
    if (preferences.sounds) prepareSound();
    $("remaining").hidden = false;
    $("durations").hidden = true;
    $("language").disabled = true;
    tick();
  }
  if (result) {
    current.textContent = current.dataset.text;
    current.className = "word " + (result === "cut" ? "sliced" : "skipped");
    if (result === "cut") strike(current, preferences.particles);
    play(result);
    current = current.nextElementSibling;
    alignRows();
  }
  paintEntry();
}

function setLanguages(open) {
  $("languages").hidden = !open;
  $("language").setAttribute("aria-expanded", open);
}

function restart() {
  reset();
  input.focus({preventScroll:true});
}
$("again").onclick = $("restart").onclick = restart;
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
  $("audio").blur();
  focusTyping();
};

function showDialog(id) {
  pausedAt = performance.now();
  cancelAnimationFrame(timer);
  $(id).showModal();
}
$("settings").onclick = () => {
  syncSettings();
  showDialog("options");
};
$("records").onclick = () => {
  const table = $("scores").querySelector("tbody");
  table.replaceChildren();
  for (const duration of [15,30,60]) {
    const row = table.insertRow();
    row.insertCell().textContent = duration + " с";
    for (const lang of ["ru","en"]) row.insertCell().textContent = preferences.records[lang+duration] || "—";
  }
  showDialog("scores");
};
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.onclick = e => {
    const rect = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < rect.left || e.clientX > rect.right ||
      e.clientY < rect.top || e.clientY > rect.bottom)) dialog.close();
  };
  dialog.onclose = () => {
    document.activeElement.blur();
    if (round.start !== null) round.start += performance.now() - pausedAt;
    pausedAt = null;
    if (dialog.id === "options") {
      if (round.start === null && round.length !== preferences.length) reset();
      alignRows();
      document.fonts.ready.then(alignRows);
    }
    if (round.start !== null && !finished) tick();
    focusTyping();
  };
}

document.addEventListener("keydown", e => {
  if (pausedAt !== null || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (!$("languages").hidden) {
    if (e.key === "Escape") setLanguages(false);
    return;
  }
  if (e.key === "Escape" || (e.key === "Tab" && !e.shiftKey && !e.target.closest("button"))) {
    e.preventDefault();
    restart();
    return;
  }
  if (e.key === "Enter" && finished && !e.target.closest("button")) return restart();
  if (e.key === " " && e.target.closest("button")) return;
  if (finished) return;
  if (e.key === "Backspace" || e.key.length === 1) {
    e.preventDefault();
    if (e.target.closest("button")) focusTyping();
    enter(e.key);
  }
});
input.onpaste = e => e.preventDefault();
input.ondrop = e => e.preventDefault();
input.onbeforeinput = e => {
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

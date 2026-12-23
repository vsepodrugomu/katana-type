"use strict";

const scores = { lang:"ru", seconds:30 };

function localScores(lang, seconds) {
  return preferences.boards[lang + seconds] ??= [];
}

function saveResult(wpm,accuracy) {
  const name = round.player;
  const seconds = round.duration / 1000;
  const rows = localScores(round.lang, seconds);
  const old = name === "Игрок" ? preferences.records[round.lang+seconds] || 0 : 0;
  const improved = wpm > 0 && Leaderboard.record(rows,{name,wpm,accuracy,cuts:round.cuts});
  const rank = rows.findIndex(r=>r.name.toLowerCase()===name.toLowerCase())+1;
  $("roundRank").textContent = name + (rank ? " · место " + rank + " на устройстве" : "") + " → Таблица лидеров";
  if (improved) save();
  return improved && wpm > old;
}

function renderPersonal() {
  const table = $("personal");
  table.replaceChildren();
  for (const seconds of [15,30,60]) {
    const row = table.insertRow();
    row.insertCell().textContent = seconds + " с";
    for (const lang of ["ru","en"]) {
      const current = localScores(lang, seconds).find(r=>r.name.toLowerCase()===preferences.player.toLowerCase());
      const legacy = preferences.player === "Игрок" && preferences.records[lang+seconds];
      row.insertCell().textContent = Math.max(legacy || 0, current?.wpm || 0) || "—";
    }
  }
}

function renderBoard(rows, message = "") {
  const body = $("ranking");
  body.replaceChildren();
  for (const [index,row] of rows.slice(0,10).entries()) {
    const tr = body.insertRow();
    if (row.name.toLowerCase() === preferences.player.toLowerCase()) tr.className = "mine";
    for (const value of [index+1,row.name,row.wpm,row.accuracy+"%",row.cuts]) {
      tr.insertCell().textContent = value;
    }
  }
  $("boardNote").textContent = message || (rows.length ? "" : "Пока нет результатов. Завершите первый раунд.");
}

function updateBoard() {
  const {lang,seconds} = scores;
  $("boardLanguage").value = lang;
  for (const btn of $("boardTime").children)
    btn.setAttribute("aria-pressed", Number(btn.textContent) === seconds);
  renderBoard(localScores(lang,seconds));
}

$("player").textContent = preferences.player;
$("roundRank").onclick = $("records").onclick = () => {
  scores.lang = preferences.lang;
  scores.seconds = preferences.seconds;
  $("nickname").value = preferences.player;
  $("playerNote").textContent = "";
  $("history").open = false;
  renderPersonal();
  updateBoard();
  showDialog("scores");
};
$("playerForm").onsubmit = event => {
  event.preventDefault();
  const name = Leaderboard.nameOf($("nickname").value);
  if (!name) {
    $("playerNote").textContent = "От 1 до 16 символов. Начните с буквы или цифры. Допустимы пробел, дефис и _.";
    return;
  }
  preferences.player = name;
  if (round.start === null) round.player = name;
  $("nickname").value = $("player").textContent = name;
  $("playerNote").textContent = round.start === null ? "Выбран игрок " + name : "Новый ник действует со следующего раунда.";
  save();
  renderPersonal();
  updateBoard();
};
for (const btn of $("boardTime").children) btn.onclick = () => {
  scores.seconds = Number(btn.textContent);
  updateBoard();
};
$("boardLanguage").onchange = e => { scores.lang = e.target.value; updateBoard(); };

"use strict";

const scores = { lang:"ru", seconds:30, numbers:false, player:"" };

const playerLabel=name=>PlayerStats.nickname(preferences,name);
function updatePlayerLabel() {
  const name=playerLabel(preferences.player);
  $("player").textContent=name;
  $("profile").title="Профиль · "+name+" · Изменить ник";
  $("profile").ariaLabel="Профиль "+name;
  if (finished && round) {
    const text=$("roundStats").textContent;
    $("roundStats").textContent=playerLabel(round.player)+text.slice(text.indexOf(" · "));
  }
}

function localScores(lang, seconds, numbers=false) {
  return preferences.boards[PlayerStats.boardKey(lang,seconds,numbers)] ??= [];
}

function saveResult(wpm,accuracy) {
  const name=round.player;
  const stats=PlayerStats.profile(preferences,name);
  const seconds=round.duration/1000;
  let record=false;
  if (!round.song) {
    const rows=localScores(round.lang,seconds,round.numbers);
    const previous=PlayerStats.best(preferences,name,round.lang,seconds,round.numbers);
    record=wpm>previous;
    if (wpm>0) Leaderboard.record(rows,{name,wpm,accuracy,cuts:round.cuts,time:Date.now()});
    const rank=rows.findIndex(r=>r.name.toLowerCase()===name.toLowerCase())+1;
    $("roundRank").textContent=rank ? "Место "+rank+" в таблице" : "Таблица лидеров";
    const mode=(round.lang==="ru" ? "Русский" : "English")+" · "+seconds+" с"+(round.numbers ? " · Цифры" : "");
    setValue("improvement",mode+" · "+(previous ? previous+" → "+wpm+" WPM  (+"+(wpm-previous)+")" : "Первый результат"));
  }
  if (PlayerStats.log(stats,round,wpm,accuracy,record)) {
    save();
    window.playerCloud?.changed(name);
  }
  const {streak}=PlayerStats.summary(stats);
  setValue("roundStats",playerLabel(name)+" · "+(streak ? streak+" "+daysLabel(streak)+" подряд" : "Профиль"));
  $("recordCup").toggleAttribute("hidden",!record);
  $("improvement").hidden=!record;
  $("results").classList.toggle("newBest",record);
  setValue("roundTitle",round.song ? "Песня завершена" : record ? "Новый рекорд!" : "Раунд завершён");
}

function roundLabel(n) {
  if (n%100>=11 && n%100<=14) return "раундов";
  return n%10===1 ? "раунд" : n%10>=2 && n%10<=4 ? "раунда" : "раундов";
}

function daysLabel(n) {
  if (n%100>=11 && n%100<=14) return "дней";
  return n%10===1 ? "день" : n%10>=2 && n%10<=4 ? "дня" : "дней";
}

function renderPersonal() {
  $("personalNumbers").setAttribute("aria-pressed",scores.numbers);
  const table=$("personal");
  table.replaceChildren();
  for (const seconds of [15,30,60]) {
    const row=table.insertRow();
    row.insertCell().textContent=seconds+" с";
    for (const lang of ["ru","en"]) {
      const cell=row.insertCell();
      const best=PlayerStats.best(preferences,scores.player,lang,seconds,scores.numbers);
      const entry=localScores(lang,seconds,scores.numbers).find(r=>r.name.toLowerCase()===scores.player.toLowerCase());
      cell.textContent=best || "—";
      if (entry?.time && entry.wpm===best)
        cell.title=new Date(entry.time).toLocaleString("ru")+" · "+entry.accuracy+"%";
    }
  }
}

function showLatestDay() {
  requestAnimationFrame(()=>{
    const view=$("yearScroll");
    view.scrollLeft=view.scrollWidth;
  });
}

function renderCalendar(stats,summary,today) {
  const grid=$("days"), months=$("months");
  const year=PlayerStats.calendar(stats.days,today);
  const active=year.filter(d=>d.count>0).length;
  setValue("yearSummary",active+" из 365 дней · Лучшая серия "+summary.longest+" "+daysLabel(summary.longest));
  grid.replaceChildren();
  months.replaceChildren();
  const full=new Intl.DateTimeFormat("ru",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
  const names=["Янв","Фев","Мар","Апр","Май","Июн","Июл","Авг","Сен","Окт","Ноя","Дек"];
  const cells=document.createDocumentFragment();
  for (const {date,count,week,weekday,level} of year) {
    const d=new Date(date*86400000);
    if (d.getUTCDate()===1 && week<=51) {
      const month=document.createElement("span");
      month.style.gridColumn=(week+1)+" / span 2";
      month.textContent=names[d.getUTCMonth()];
      months.append(month);
    }
    const cell=document.createElement("button");
    cell.type="button";
    cell.dataset.level=level;
    cell.style.gridArea=(weekday+1)+" / "+(week+1);
    cell.tabIndex=date===today ? 0 : -1;
    if (date===today) cell.setAttribute("aria-current","date");
    cell.setAttribute("aria-label",(date===today ? "Сегодня, " : "")+full.format(d)+" · "+count+" "+roundLabel(count));
    cells.append(cell);
  }
  grid.append(cells);
  let selected=grid.lastElementChild;
  const describe=cell=>setValue("dayDetail",cell.getAttribute("aria-label"));
  function select(cell) {
    selected.tabIndex=-1;
    selected.removeAttribute("data-selected");
    selected=cell;
    selected.tabIndex=0;
    selected.dataset.selected="";
    describe(cell);
  }
  grid.onpointerover=e=>{if (e.target.tagName==="BUTTON") describe(e.target);};
  grid.onpointerleave=()=>describe(selected);
  grid.onfocusin=grid.onclick=e=>{if (e.target.tagName==="BUTTON") select(e.target);};
  grid.onkeydown=e=>{
    const i=Array.prototype.indexOf.call(grid.children,e.target);
    const next={ArrowLeft:i-7,ArrowRight:i+7,ArrowDown:i+1,ArrowUp:i-1,Home:0,End:364}[e.key];
    if (!Number.isInteger(next)) return;
    e.preventDefault();
    grid.children[Math.max(0,Math.min(364,next))].focus();
  };
  select(selected);
  showLatestDay();
}

function renderTrend(recent) {
  const chart=$("trend");
  chart.replaceChildren();
  const n=recent.length;
  setValue("plotLabel",n ? "WPM · "+n+" "+roundLabel(n) : "WPM");
  setValue("trendDetail","");
  if (!n) {
    chart.textContent="Завершите раунд на время, чтобы увидеть график.";
    return;
  }
  function svg(tag,attrs,parent=chart) {
    const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    parent.append(el);
    return el;
  }
  const plot=svg("svg",{viewBox:"0 0 320 110",role:"img","aria-label":"Скорость последних раундов в WPM"});
  const high=Math.max(...recent.map(r=>r.wpm));
  const low=Math.min(...recent.map(r=>r.wpm));
  const top=Math.max(10,Math.ceil(high/10)*10);
  const floor=Math.min(top-10,Math.max(0,Math.floor((low-2)/10)*10));
  for (const y of [10,55,100]) {
    svg("path",{d:"M32 "+y+"H314",stroke:"#34343c"},plot);
    svg("text",{x:25,y:y+4,"text-anchor":"end"},plot).textContent=top-(y-10)*(top-floor)/90;
  }
  const points=recent.map((r,i)=>[n===1 ? 173 : 34+i*278/(n-1),100-(r.wpm-floor)*90/(top-floor)]);
  if (n>1) {
    const line="M"+points.join(" L");
    svg("path",{d:line+" V100 H34 Z",fill:"#ff57641c"},plot);
    svg("path",{d:line,fill:"none",stroke:"#ff6876","stroke-width":2,"stroke-linejoin":"round"},plot);
  }
  const describe=i=>{
    const r=recent[i];
    setValue("trendDetail",shortDate(r.time)+" · "+modeLabel(r)+" · "+r.wpm+" WPM · "+r.accuracy+"%");
  };
  points.forEach(([cx,cy],i)=>{
    svg("circle",{cx,cy,r:recent[i].record ? 3.8 : 2.8,fill:recent[i].record?"#ffc775":"#ff7680",stroke:"#19191e"},plot);
    const width=n===1 ? 278 : 278/(n-1);
    svg("rect",{x:cx-width/2,y:0,width,height:110,fill:"transparent"},plot).onpointerenter=()=>describe(i);
  });
  chart.onpointerleave=()=>describe(n-1);
  describe(n-1);
}

const shortDate=time=>new Date(time).toLocaleDateString("ru",{day:"2-digit",month:"2-digit"});
const modeLabel=r=>r.lang.toUpperCase()+(r.numbers ? " + 123" : "")+" · "+r.seconds+" с";

function renderProfile() {
  const name=scores.player;
  const p=PlayerStats.profile(preferences,name);
  const today=PlayerStats.day();
  const summary=PlayerStats.summary(p,today);
  setValue("profileNameText",playerLabel(name));
  setValue("dayCount",summary.streak);
  setValue("averageWpm",summary.average?.toLocaleString("ru") ?? "—");
  setValue("peakWpm",PlayerStats.peak(preferences,name) || "—");
  setValue("meanAccuracy",summary.accuracy===null ? "—" : summary.accuracy.toLocaleString("ru")+"%");
  renderCalendar(p,summary,today);
  renderTrend(p.recent);
  renderPersonal();
  const duration=p.seconds>=3600 ? Math.floor(p.seconds/3600)+" ч "+Math.floor(p.seconds%3600/60)+" мин" :
    Math.floor(p.seconds/60)+" мин "+p.seconds%60+" с";
  setValue("totals","Раундов на время "+p.count+"   ·   "+duration+"   ·   Разрублено слов "+p.cuts+"   ·   Песен "+p.songs);
  const recent=$("recent");
  recent.replaceChildren();
  for (const r of p.recent.slice(-3).reverse()) {
    const row=recent.insertRow();
    row.title=new Date(r.time).toLocaleString("ru")+(r.record ? " · Новый рекорд" : "");
    for (const value of [shortDate(r.time),modeLabel(r),r.wpm,r.accuracy+"%"])
      row.insertCell().textContent=value;
    if (r.record) row.className="personalBest";
  }
  if (!p.count) {
    const cell=recent.insertRow().insertCell();
    cell.colSpan=4;
    cell.textContent="Здесь появятся результаты";
  }
}

function renderBoard(rows, message = "") {
  const body = $("ranking");
  body.replaceChildren();
  for (const [index,row] of rows.slice(0,scores.online ? 20 : 10).entries()) {
    const tr = body.insertRow();
    if (row.name.toLowerCase() === (scores.online ? playerLabel(scores.player) : scores.player).toLowerCase()) tr.className = "mine";
    for (const value of [index+1,scores.online ? row.name : playerLabel(row.name),row.wpm,row.accuracy+"%",row.cuts]) {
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
  $("boardNumbers").setAttribute("aria-pressed",scores.numbers);
  if (scores.online) return Online.load();
  renderBoard(localScores(lang,seconds,scores.numbers));
}

function scoreTab(profile) {
  $("profilePanel").hidden=!profile;
  $("boardPanel").hidden=profile!==false;
  $("cloudPanel").hidden=profile!==null;
  $("showProfile").setAttribute("aria-pressed",profile===true);
  $("showBoard").setAttribute("aria-pressed",profile===false);
  $("showCloud").setAttribute("aria-pressed",profile===null);
  $("changeNick").hidden=profile===null;
  if (profile===null) {
    editPlayer(false);
    window.playerCloud?.draw();
  }
  $("scores").scrollTop=0;
  if (profile) showLatestDay();
}

function editPlayer(open,rename=false) {
  $("editPlayer").setAttribute("aria-expanded",open && !rename);
  $("changeNick").setAttribute("aria-expanded",open && rename);
  $("playerForm").hidden=!open;
  $("nickname").value=rename ? playerLabel(scores.player) : "";
  $("nickLabel").textContent=rename ? "Новый ник" : "Игрок";
  $("saveNick").textContent=rename ? "Сохранить" : "Выбрать";
  setValue("playerNote",!open ? "" : rename ? "Рекорды и календарь останутся с вами." :
    "Введите ник другого игрока. Для нового ника создастся отдельный профиль.");
  if (open) $("nickname").select();
}

function openScores(profile,player=preferences.player) {
  scores.player=player;
  Online.mode(false);
  scores.lang=preferences.lang;
  scores.seconds=preferences.seconds;
  scores.numbers=preferences.numbers;
  editPlayer(false);
  renderProfile();
  updateBoard();
  scoreTab(profile);
  showDialog("scores");
}

updatePlayerLabel();
$("changeNick").onclick=()=>editPlayer($("changeNick").getAttribute("aria-expanded")!=="true",true);
$("editPlayer").onclick=()=>editPlayer($("editPlayer").getAttribute("aria-expanded")!=="true");
$("showProfile").onclick=()=>scoreTab(true);
$("showBoard").onclick=()=>scoreTab(false);
$("profile").onclick=()=>openScores(true);
$("roundStats").onclick=()=>openScores(true,round.player);
$("records").onclick=()=>openScores(false);
$("roundRank").onclick=()=>openScores(false,round.player);
const invalidName="Начните с буквы или цифры. Допустимы русские и английские буквы, цифры, пробел, дефис и _. До 16 символов.";

// Keep the local ID unchanged so the Drive binding, race key and history stay together.
function renamePlayer(player,raw) {
  const name=Leaderboard.nameOf(raw);
  if (!name) return invalidName;
  if (name.toLowerCase()==="игрок") return "«Игрок» — гостевое имя. Выберите другой ник.";
  const existing=PlayerStats.findPlayer(preferences,name);
  if (existing && existing.toLowerCase()!==player.toLowerCase())
    return "Этот ник уже занят другим игроком на этом устройстве.";
  (preferences.nicknames ??= {})[PlayerStats.keyOf(player)]=name;
  updatePlayerLabel();
  save();
  renderProfile();
  updateBoard();
  window.playerCloud?.changed(player);
  return "";
}

$("playerForm").onsubmit = event => {
  event.preventDefault();
  const raw=$("nickname").value;
  if ($("changeNick").getAttribute("aria-expanded")==="true") {
    const error=renamePlayer(scores.player,raw);
    if (!error) editPlayer(false);
    setValue("playerNote",error || "Ник сохранён");
    return;
  }
  const label=Leaderboard.nameOf(raw);
  if (!label) return setValue("playerNote",invalidName);
  const name=PlayerStats.findPlayer(preferences,label) || label;
  preferences.player = scores.player = name;
  if (round.start === null) round.player = name;
  updatePlayerLabel();
  editPlayer(false);
  $("playerNote").textContent = round.start === null || finished ? "Выбран игрок " + playerLabel(name) : "Смена игрока действует со следующего раунда.";
  save();
  renderProfile();
  updateBoard();
  window.playerCloud?.changed(name);
};
for (const id of ["personalNumbers","boardNumbers"]) $(id).onclick=()=>{
  scores.numbers=!scores.numbers;
  renderPersonal();
  updateBoard();
};
for (const btn of $("boardTime").children) btn.onclick = () => {
  scores.seconds = Number(btn.textContent);
  updateBoard();
};
$("boardLanguage").onchange = e => { scores.lang = e.target.value; updateBoard(); };

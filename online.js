"use strict";

const Online=(()=>{
  const base="https://katana-type-scores.taitzininja.workers.dev/v1/";
  let revision=0, busy=false;
  const messages={
    taken:"Этот ник занят. Нажмите «Изменить ник» и выберите другой.",
    name:"Сначала выберите свой ник в профиле.",
    slow:"Слишком частые запросы. Попробуйте через минуту.",
    expired:"Время попытки вышло. Начните новый онлайн-раунд.",
    score:"Результат не прошёл проверку.",
    local:"Не удалось сохранить ключ игрока на этом устройстве.",
    unavailable:"Нет связи с рейтингом. Локальные тренировки доступны."
  };
  const problem=e=>messages[e.message] || messages.unavailable;
  const status=text=>setValue("raceStatus",text);
  function key(player,create=false) {
    const id="katana-online-"+PlayerStats.keyOf(player);
    try {
      let value=localStorage.getItem(id);
      if (!value && create) {
        value=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,"0")).join("");
        localStorage.setItem(id,value);
      }
      return value;
    } catch { if(create) throw Error("local"); }
  }
  async function send(path,auth,data) {
    const options={signal:AbortSignal.timeout(10000),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"};
    if(auth) Object.assign(options,{method:"POST",headers:{Authorization:"Bearer "+auth,"Content-Type":"application/json"},body:JSON.stringify(data)});
    const response=await fetch(base+path,options);
    const value=await response.json();
    if(!response.ok) throw Error(value.error);
    return value;
  }
  function mode(online) {
    ++revision;
    scores.online=online;
    $("localBoard").setAttribute("aria-pressed",!online);
    $("globalBoard").setAttribute("aria-pressed",online);
    for(const id of ["racePanel","raceStatus","racePrivacy","reloadBoard"]) $(id).hidden=!online;
    $("localHint").hidden=$("boardNumbers").hidden=online;
    status("");
  }
  function label(){
    const name=playerLabel(scores.player);
    setValue("raceTitle",name+" · "+(scores.lang==="ru"?"Русский":"English")+" · "+scores.seconds+" с");
    const guest=name.toLowerCase()==="игрок";
    setValue("startRace",guest?"Выбрать ник":"Соревноваться");
    $("startRace").disabled=busy || (!finished && round.start!==null);
    $("removeRace").hidden=!key(scores.player);
    $("removeRace").disabled=busy;
    setValue("removeRace","Удалить мои онлайн-результаты");
    status(!finished && round.start!==null ? "Завершите или сбросьте текущий раунд перед стартом." : "");
  }
  async function load() {
    label();
    const version=++revision;
    renderBoard([],"Загружаем рейтинг…");
    try {
      const {rows}=await send("board?lang="+scores.lang+"&seconds="+scores.seconds);
      if(version!==revision) return;
      if(!Array.isArray(rows) || rows.some(r=>!Leaderboard.nameOf(r.name) ||
         ![r.wpm,r.cuts,r.accuracy].every(Number.isSafeInteger))) throw Error();
      renderBoard(rows,rows.length ? "" : "Пока нет результатов. Можно занять первое место.");
    } catch(e) { if(version===revision) renderBoard([],problem(e)); }
  }
  async function begin(){
    if (busy) return;
    const player=scores.player,name=playerLabel(player),{lang,seconds}=scores;
    if (name.toLowerCase()==="игрок") return editPlayer(true,true);
    const version=revision;
    busy=true;label();status("Готовим слова…");
    try {
      const auth=key(player,true);
      const {ticket,seed}=await send("start",auth,{name,lang,seconds});
      if(!ticket || !Number.isInteger(seed)) throw Error();
      if(version!==revision || !$("scores").open || $("boardPanel").hidden || name!==playerLabel(player)) return;
      $("scores").addEventListener("close",()=>reset(false,null,{lang,seconds,player,name,ticket,seed,marks:""}),{once:true});
      $("scores").close();
    } catch(e) { if (version===revision) status(problem(e)); }
    finally {busy=false;$("startRace").disabled=$("removeRace").disabled=false;}
  }
  async function finish(match){
    const race=match.ranked;
    $("raceResult").hidden=false;
    const show=text=>{if(round===match) setValue("raceResult",text);};
    if(race.paused) return show("После паузы результат остался на устройстве.");
    if(!match.cuts) return show("Для рейтинга нужно хотя бы одно верное слово.");
    show("Сохраняем результат в общей таблице…");
    try {
      const {record,best}=await send("finish",key(race.player,true),{ticket:race.ticket,marks:race.marks,hits:match.hits,misses:match.misses});
      show((record?"Новый онлайн-рекорд":"Ваш лучший онлайн-результат")+" · "+best.wpm+" WPM");
      if(scores.online && $("scores").open) load();
    } catch(e) {show(problem(e)+" Результат сохранён локально.");}
  }
  $("startRace").onclick=begin;
  $("removeRace").onblur=()=>setValue("removeRace","Удалить мои онлайн-результаты");
  $("removeRace").onclick=async()=>{
    if(busy) return;
    if($("removeRace").textContent!=="Подтвердить удаление") {
      setValue("removeRace","Подтвердить удаление");
      return status("Удалить все ваши онлайн-рекорды и освободить ник? Локальный профиль останется.");
    }
    const version=revision;
    busy=true;$("removeRace").disabled=$("startRace").disabled=true;
    try {
      await send("remove",key(scores.player,true),{});
      if(version===revision) {load();status("Онлайн-результаты удалены.");}
    } catch(e){if(version===revision)status(problem(e));}
    finally{busy=false;$("removeRace").disabled=$("startRace").disabled=false;}
  };
  $("globalBoard").onclick=()=>{mode(true);updateBoard();};
  $("localBoard").onclick=()=>{mode(false);updateBoard();};
  $("reloadBoard").onclick=load;
  $("scores").addEventListener("close",()=>{revision++;});
  $("roundRank").onclick=()=>{
    openScores(false,round.player);
    if(round.ranked){mode(true);scores.lang=round.lang;scores.seconds=round.duration/1000;updateBoard();}
  };
  return {mode,load,finish};
})();

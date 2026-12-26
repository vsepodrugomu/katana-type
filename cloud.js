"use strict";

(() => {
  const api=window.cloudAccount;
  if (!api) return;
  let status={},busy="",message="",review=null,confirm="",retry=false;
  const matching=()=>status.player?.toLowerCase()===preferences.player.toLowerCase();
  const playing=()=>round.start!==null && !finished;
  const snapshot=()=>CloudData.snapshot(preferences,preferences.player);
  const date=t=>new Date(t).toLocaleString("ru",{dateStyle:"short",timeStyle:"short"});
  function describe(data) {
    if (!data) return "Сохранения нет";
    const peak=Math.max(0,...Object.values(data.bests).map(r=>r.wpm),...Object.values(data.legacy));
    const count=data.stats.count+data.stats.songs;
    return (data.nickname || data.name)+" · "+count+" "+roundLabel(count)+" · "+peak+" WPM";
  }

  const nick=$("accountNick"),note=$("accountNickNote");
  function accountPlayer() {
    return status.email && status.player ? status.player : preferences.player;
  }
  nick.oninput=()=>{note.textContent="";};
  $("accountNickForm").onsubmit=event=>{
    event.preventDefault();
    if (nick.disabled) return;
    const player=accountPlayer();
    const error=renamePlayer(player,nick.value);
    note.dataset.error=String(!!error);
    if (error) {
      note.textContent=error;
      nick.focus();
      return;
    }
    nick.value=playerLabel(player);
    note.textContent="Ник сохранён в игре. В общем рейтинге он обновится после успешного онлайн-раунда.";
  };

  function draw() {
    const signed=!!status.email, paused=signed && !matching();
    const conflict=paused ? null : review;
    const locked=!!busy || playing();
    $("showCloud").textContent=conflict ? "Аккаунт •" : "Аккаунт";
    $("profile").classList.toggle("cloudAttention",!!conflict);
    const player=accountPlayer();
    const label=playerLabel(player);
    const identity=JSON.stringify([player,label]);
    if (nick.dataset.identity!==identity) {
      nick.dataset.identity=identity;
      nick.value=label.toLowerCase()==="игрок" ? "" : label;
      note.textContent="";
    }
    setValue("cloudIdentity",signed ? status.email : "Локальный профиль · "+label);
    setValue("cloudInfo",paused ? "Синхронизация приостановлена. Выберите игрока «"+playerLabel(status.player)+"», чтобы продолжить." :
      signed ? "Сверяем прогресс при запуске и после раунда. "+(status.last ? "Последняя синхронизация "+date(status.last)+"." : "") :
      status.configured ? "Войдите в браузере. Если на Диске ещё нет сохранения, игра создаст копию этого профиля." :
      "Для входа владельцу игры нужно подключить OAuth-клиент Google типа Desktop app. Пока можно играть локально.");
    let text=message;
    if (busy) text=busy==="login" ? "Завершите вход в браузере…" : busy==="sync" ? "Сверяем прогресс…" : "Подождите…";
    else if (playing()) text="Завершите раунд, чтобы управлять синхронизацией.";
    else if (conflict) {
      const existing=review.remote && CloudData.snapshot(preferences,review.remote.name);
      text=confirm==="push" ? "Заменить копию на Диске прогрессом с этого компьютера?" :
        confirm==="pull" ? "Загрузить с Диска? Локальные данные этого ника будут заменены ("+describe(existing)+")." :
        "Выберите, какую копию сохранить. Результаты не суммируются.";
      setValue("cloudHere",describe(review.local));
      setValue("cloudThere",describe(review.remote)+(review.modified ? " · "+date(review.modified) : ""));
    }
    setValue("cloudState",text);
    $("cloudConflict").hidden=!conflict;
    $("cloudConfig").hidden=signed || (!!status.configured && !status.customizable) || busy==="login";
    setValue("cloudConfig",status.configured ? "Сменить JSON клиента" : "Выбрать JSON клиента");
    $("cloudLogin").hidden=signed || !status.configured || busy==="login";
    $("cloudCancel").hidden=busy!=="login";
    $("cloudLogout").hidden=!signed;
    $("cloudSync").hidden=!signed || paused;
    $("cloudPush").hidden=!conflict;
    $("cloudPull").hidden=!conflict?.remote;
    setValue("cloudPush",confirm==="push" ? "Подтвердить запись" : "Сохранить с ПК на Диск");
    setValue("cloudPull",confirm==="pull" ? "Подтвердить загрузку" : "Загрузить с Диска");
    for (const b of $("cloudPanel").querySelectorAll("button")) b.disabled=locked && b.id!=="cloudCancel";
    nick.disabled=$("saveAccountNick").disabled=!!(busy || paused || conflict || (signed && playing()));
  }

  async function send(action,payload) {
    const reply=await api.action(action,payload);
    if (reply?.status) status=reply.status;
    if (!reply || reply.error) throw Error(reply?.error || "Нет ответа от игры.");
    return reply.result;
  }

  function apply(data) {
    const next=structuredClone(preferences);
    CloudData.restore(next,data);
    // Persist first so a full disk or disabled storage never acknowledges a failed restore.
    try {
      localStorage.setItem("katana-type-backup",JSON.stringify(CloudData.snapshot(preferences,data.name)));
      localStorage.setItem("katana-type-v1",JSON.stringify(next));
    } catch { throw Error("Нет места для восстановления профиля. Освободите место и повторите."); }
    Object.assign(preferences,next);
    scores.player=next.player;
    updatePlayerLabel();
    if (round.start===null) round.player=next.player;
    editPlayer(false);
    renderProfile();
    updateBoard();
  }

  async function run(action,choice) {
    if (busy) { if (action==="sync") retry=true; return; }
    busy=action;
    const expected=review;
    review=null;
    confirm=message="";
    draw();
    try {
      if (action!=="sync") await send(action,action==="login" ? snapshot() : undefined);
      if (action==="logout") message="Вы вышли из Google на этом компьютере.";
      if (status.email && matching() && ["login","status","sync"].includes(action)) {
        busy="sync";
        draw();
        const local=snapshot();
        const res=await send("sync",{local,choice,expected:choice ? expected : undefined});
        if (!matching() || !CloudData.same(local,snapshot())) { retry=matching(); return; }
        if (res.action==="pull") {
          if (playing()) { message="Новая копия на Диске. Сверьте прогресс после раунда."; return; }
          apply(res.data);
          await send("accept",snapshot());
          message="Профиль загружен с Диска.";
        } else if (res.action==="choose" || res.action==="missing") {
          review={local,remote:res.remote,modified:res.modified};
        } else message=res.action==="push" ? "Прогресс сохранён на Диске." : "Обе копии совпадают.";
      }
    } catch (e) {
      message=e.message || "Синхронизация недоступна.";
    } finally {
      busy="";
      draw();
      if (retry) {
        retry=false;
        if (matching() && !playing()) void run("sync");
      }
    }
  }

  function choose(action) {
    if (confirm!==action) { confirm=action; draw(); return; }
    void run("sync",action);
  }
  $("showCloud").hidden=false;
  $("showCloud").onclick=()=>scoreTab(null);
  $("cloudConfig").onclick=()=>run("configure");
  $("cloudLogin").onclick=()=>run("login");
  $("cloudCancel").onclick=()=>api.action("cancel");
  $("cloudSync").onclick=()=>run("sync");
  $("cloudLogout").onclick=()=>run("logout");
  $("cloudPush").onclick=()=>choose("push");
  $("cloudPull").onclick=()=>choose("pull");
  $("scores").addEventListener("close",()=>{confirm=""; delete nick.dataset.identity;});
  function changed(name) {
    if (matching() && name.toLowerCase()===status.player.toLowerCase()) void run("sync");
    else draw();
  }
  window.playerCloud={changed,draw};
  window.addEventListener("online",()=>changed(preferences.player));
  void run("status");
})();

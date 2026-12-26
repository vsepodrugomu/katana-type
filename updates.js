"use strict";

(async()=>{
  const updates=window.gameUpdates;
  if (!updates) return;
  const state=await updates.action("state");
  if (!state?.portable && !state?.mac) return;
  const macHint="Выберите DMG для своего Mac на GitHub и замените игру в папке «Программы».";
  const button=$("updateButton"),auto=$("checkOnStart");
  const popup=$("newRelease");
  let action,automatic,atStartup=false,installOnReady=false,pending;
  const later=()=>{
    if ($("later").disabled) return;
    installOnReady=false;
    if (action==="cancel") updates.action("cancel");
    popup.close();
  };
  $("later").onclick=later;
  popup.oncancel=event=>{event.preventDefault();later();};
  popup.onclick=null;
  $("updateNow").onclick=()=>{
    if (action==="releases") { updates.action(action); popup.close(); return; }
    if (!["download","install"].includes(action)) return;
    installOnReady=action==="download";
    $("updateNow").disabled=true;
    updates.action(action);
  };
  function announce(version,notes,size) {
    if (action!=="download" && action!=="releases") return;
    // Let an active round or another dialog finish first.
    if (round?.match || document.querySelector("dialog[open]") || (!finished && round.start!==null)) {
      pending=setTimeout(()=>announce(version,notes,size),800);
      return;
    }
    $("releaseVersion").textContent="Katana Type  "+version;
    if (state.mac) $("updateNow").textContent="Открыть GitHub";
    $("releaseStatus").textContent=state.mac ? macHint : Math.ceil(size/1e6)+" МБ · После загрузки игра перезапустится.";
    const items=notes?.length ? notes : ["Доступна новая версия Katana Type."];
    $("releaseNotes").replaceChildren(...items.map(text=>{
      const item=document.createElement("li");
      item.textContent=text;
      return item;
    }));
    showDialog("newRelease");
  }
  function render({current,phase,version,size,percent,message,notes}) {
    const available=["available","downloading","ready"].includes(phase);
    $("settings").classList.toggle("hasUpdate",available);
    $("settings").title=available?"Настройки · Доступна версия "+version:"Настройки";
    $("gameVersion").textContent="Katana Type "+current;
    const [next,label,description]={
      idle:["check","Проверить обновления",""],
      checking:[null,"Проверяем…","Ищем новую версию на GitHub."],
      current:["check","Проверить ещё раз","Установлена последняя версия."],
      available:state.mac ? ["releases","Скачать "+version+" для Mac",macHint] : ["download","Скачать "+version+" · "+Math.ceil(size/1e6)+" МБ","После загрузки вы сможете выбрать, когда перезапустить игру."],
      downloading:["cancel","Отменить","Загрузка версии "+version+" · "+percent+"%"],
      ready:["install","Обновить и перезапустить","Версия "+version+" загружена. Текущий раунд завершится. Настройки и рекорды сохранятся."],
      installing:[null,"Обновляем…","Проверяем файл перед перезапуском."],
      error:["check","Повторить проверку",""]
    }[phase];
    action=next;
    button.textContent=label;
    button.disabled=!action;
    $("updateStatus").textContent=message || description;
    $("updateProgress").hidden=phase!=="downloading";
    $("updateProgress").value=percent || 0;
    if (phase==="available" && atStartup) {
      atStartup=false;
      announce(version,notes,size);
    }
    if (phase==="error" || phase==="current") atStartup=false;
    if (!popup.open || state.mac) return;
    $("releaseBar").hidden=phase!=="downloading";
    $("releaseBar").value=percent || 0;
    $("releaseStatus").textContent=message || (phase==="available" ?
      Math.ceil(size/1e6)+" МБ · После загрузки игра перезапустится." : description);
    $("updateNow").disabled=!["download","install"].includes(next);
    $("updateNow").textContent=phase==="downloading" ? "Загрузка…" : "Обновить";
    $("later").disabled=phase==="installing";
    $("later").textContent=phase==="downloading" ? "Отменить" : "Позже";
    if (phase==="ready" && installOnReady) {
      installOnReady=false;
      $("updateNow").disabled=true;
      updates.action("install");
    }
  }
  updates.listen(render);
  render(state);
  $("updater").hidden=false;
  $("settings").addEventListener("click",()=>{
    if ($("settings").classList.contains("hasUpdate"))
      document.querySelector('#tabs [data-panel="play"]').click();
  });
  auto.checked=preferences.checkOnStart??true;
  auto.onchange=()=>{
    preferences.checkOnStart=auto.checked;
    save();
    clearTimeout(automatic);
  };
  button.onclick=()=>{
    clearTimeout(automatic);
    clearTimeout(pending);
    atStartup=false;
    if (action) updates.action(action);
  };
  if (auto.checked && state.phase==="idle")
    automatic=setTimeout(()=>{atStartup=true;updates.action("check");},600);
})().catch(()=>{ $("updater").hidden=true; });

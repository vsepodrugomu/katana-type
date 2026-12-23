"use strict";

(async()=>{
  const updates=window.gameUpdates;
  if (!updates) return;
  const state=await updates.action("state");
  if (!state?.portable) return;
  const button=$("updateButton"),auto=$("checkOnStart");
  let action,automatic;
  function render({current,phase,version,size,percent,message}) {
    const available=["available","downloading","ready"].includes(phase);
    $("settings").classList.toggle("hasUpdate",available);
    $("settings").title=available?"Настройки · Доступна версия "+version:"Настройки";
    $("gameVersion").textContent="Katana Type "+current;
    const [next,label,description]={
      idle:["check","Проверить обновления",""],
      checking:[null,"Проверяем…","Ищем новую версию на GitHub."],
      current:["check","Проверить ещё раз","Установлена последняя версия."],
      available:["download","Скачать "+version+" · "+Math.ceil(size/1e6)+" МБ","После загрузки вы сможете выбрать, когда перезапустить игру."],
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
    if (action) updates.action(action);
  };
  if (auto.checked && state.phase==="idle")
    automatic=setTimeout(()=>updates.action("check"),2500);
})().catch(()=>{ $("updater").hidden=true; });

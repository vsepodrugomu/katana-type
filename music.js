"use strict";

const setup = $("songSetup");
const editor = $("lyrics");
const monitor = new Audio();
monitor.preload = "none";
let draft, nextSong, request, resumeTrack = false;
let recognizing = false;
let revision = 0;
let linkMode = false, openedLink, linkVersion = 0;
const sourceDrafts = new Map();
const clockText = seconds => Math.floor(seconds/60) + ":" + String(Math.floor(seconds%60)).padStart(2,"0");

function cancelSearch() {
  if (recognizing) {
    recognizing = false;
    window.vocal.cancel();
    $("voiceProgress").hidden = true;
    setValue("recognize","Распознать вокал");
  }
  request?.abort();
  request = null;
  revision++;
  $("searchLyrics").textContent = "Найти текст";
}

function preview(message) {
  if (message !== undefined) setValue("lyricStatus", message);
  $("markTools").hidden = !draft?.ready;
  $("recognize").disabled = !draft?.ready || $("vocalLanguage").value === "off";
  const ready = draft?.ready && !!draft.audio.external === linkMode &&
    (!linkMode || draft.href===openedLink?.href);
  $("searchLyrics").disabled = !ready || !$("title").value.trim();
  $("startSong").disabled = true;
  setValue("syncType", "");
  if (!ready) return;
  const {audio} = draft;
  try {
    const data = Lyrics.parse(editor.value, audio.duration * 1000, {
      lower:$("lower").checked, strip:$("strip").checked
    });
    draft.data = data;
    if (!data.words.length) {
      if (editor.value.trim()) setValue("syncType","Нет слов в пределах трека");
      return;
    }
    setValue("syncType", "Слов " + data.words.length + " · " + (data.timed ? "По меткам" : "Примерный ритм"));
    $("startSong").disabled = false;
  } catch {
    setValue("syncType","Сократите текст");
  }
}

function loadText(value, source) {
  cancelSearch();
  if (value.length > editor.maxLength) return preview("Слишком длинный текст. Вставьте нужный фрагмент.");
  editor.value = value;
  editor.setSelectionRange(0,0);
  preview(source);
}

async function prepareVocal(bytes,version) {
  // Whisper can hallucinate short phrases even on completely silent MP3s.
  const context = new OfflineAudioContext(1,1,16000);
  const clip = await context.decodeAudioData(bytes.buffer.slice(0));
  let audible=false;
  for (let c=0;c<clip.numberOfChannels && !audible;c++) {
    const channel = clip.getChannelData(c);
    audible=channel.some(sample=>Math.abs(sample)>.001);
  }
  if (!audible || version!==revision) return null;
  if (!$("cleanVoice").checked) return bytes;
  const mono=await VoiceFilter.isolate(clip.getChannelData(0),
    clip.numberOfChannels>1 ? clip.getChannelData(1) : null,percent=>{
      if (version!==revision) return false;
      setValue("lyricStatus","Приглушаем аккомпанемент · "+percent+"%");
      return true;
    });
  if (!mono || version!==revision) return null;
  setValue("lyricStatus","Распознаём вокал на компьютере…");
  return VoiceFilter.wav(mono);
}

async function recognizeVocal() {
  cancelSearch();
  const version = revision;
  const language = $("vocalLanguage").value;
  if (!draft?.ready || !draft.file || !window.vocal || language === "off") return;
  const {file} = draft;
  if (file.size > 128*1024*1024 || draft.audio.duration > 1800)
    return preview("Для распознавания нужен трек до 30 минут и 128 МБ. Можно вставить текст.");
  recognizing = true;
  $("voiceProgress").hidden = false;
  $("voiceProgress").removeAttribute("value");
  setValue("recognize","Отменить");
  preview("Распознаём вокал на компьютере… Можно сразу вставить свой текст.");
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (version !== revision) return;
    const prepared = await prepareVocal(bytes,version);
    if (version !== revision) return;
    if (!prepared) return preview("В записи тишина. Выберите другой MP3 или вставьте текст.");
    const value = await window.vocal.recognize(prepared,language);
    if (version !== revision) return;
    if (value === null) throw new Error("Voice engine");
    if (!value) return preview("Не удалось разобрать вокал. Выберите язык или вставьте текст.");
    loadText(value,"Whisper · Проверьте слова и время перед игрой.");
  } catch {
    if (version === revision) preview("Распознавание недоступно. Вставьте текст или откройте LRC / TXT.");
  } finally {
    if (version === revision) cancelSearch();
  }
}

function fallback(message) {
  if (setup.open && draft?.file && window.vocal && $("vocalLanguage").value !== "off" && !editor.value.trim())
    return recognizeVocal();
  preview(message);
}

async function searchLyrics() {
  cancelSearch();
  const artist = $("artist").value.trim();
  const title = $("title").value.trim();
  if (!title || !draft?.ready) return fallback("Укажите название песни или вставьте текст.");
  const params = new URLSearchParams({track_name:title});
  if (artist) params.set("artist_name",artist);
  const controller = request = new AbortController();
  const timeout = setTimeout(()=>controller.abort(), 9000);
  preview("Ищем в LRCLIB… Можно сразу вставить свой текст.");
  $("searchLyrics").textContent = "Отменить";
  try {
    const response = await fetch("https://lrclib.net/api/search?" + params, {
      signal:controller.signal, credentials:"omit", referrerPolicy:"no-referrer", redirect:"error"
    });
    if (!response.ok) throw new Error("LRCLIB");
    const rows = await response.json();
    if (request !== controller) return;
    const key = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
    const difference = item => Math.abs(item.duration - draft.audio.duration);
    const matches = rows.filter(r => key(r.trackName) === key(title) &&
      (r.syncedLyrics?.trim() || r.plainLyrics?.trim()) &&
      difference(r) < (artist ? 10 : 3));
    matches.sort((a,b) => Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics) || difference(a) - difference(b));
    const result = matches[0];
    if (!result) return fallback("Совпадений нет. Уточните название, откройте LRC или вставьте текст.");
    const value = result.syncedLyrics?.trim() || result.plainLyrics;
    if (!Lyrics.parse(value,draft.audio.duration*1000,{strip:true}).words.length)
      return fallback("Не удалось прочитать текст. Вставьте свои слова.");
    loadText(value, "LRCLIB · " + result.artistName + " — " + result.trackName);
  } catch {
    if (request === controller) fallback("Поиск недоступен. Вставьте текст или откройте LRC / TXT.");
  } finally {
    clearTimeout(timeout);
    if (request === controller) cancelSearch();
  }
}

function releaseAudio(audio) {
  if (audio.external) return audio.dispose();
  audio.pause();
  audio.onloadedmetadata = audio.onerror = null;
  URL.revokeObjectURL(audio.src);
  audio.removeAttribute("src");
  audio.load();
}

async function selectTrack(file) {
  if (linkMode) setSource(false);
  cancelSearch();
  monitor.pause();
  monitor.removeAttribute("src");
  monitor.load();
  if (draft && draft.audio !== round.song?.audio) releaseAudio(draft.audio);
  const audio = new Audio();
  audio.preload = "metadata";
  const item = draft = {audio,file,ready:false};
  const version = revision;
  $("chooseTrack").querySelector("span").textContent = file.name;
  setValue("trackLength","");
  const names = file.name.replace(/\.mp3$/i,"").split(/\s+[-–—]\s+/);
  $("artist").value = names.length > 1 ? names.shift().slice(0,160) : "";
  $("title").value = names.join(" - ").slice(0,160);
  editor.value = "";
  preview("Читаем MP3…");
  function invalid() {
    if (draft !== item) return;
    cancelSearch();
    draft.ready = false;
    preview("Не удалось воспроизвести MP3. Выберите другой файл.");
  }
  audio.onerror = invalid;
  const tags = MP3.read(file).catch(()=>({}));
  audio.onloadedmetadata = async () => {
    const meta = await tags;
    if (draft !== item || audio.error) return;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return invalid();
    item.ready = true;
    monitor.src = audio.src;
    $("seekTrack").max = audio.duration;
    $("seekTrack").value = 0;
    setValue("position","0:00");
    setValue("trackLength",clockText(audio.duration));
    if (version !== revision) return preview();
    if (meta.title) $("title").value = meta.title.slice(0,160);
    if (meta.artist) $("artist").value = meta.artist.slice(0,160);
    if (meta.lyrics) {
      loadText(meta.lyrics,"Текст из MP3");
      if (!$("startSong").disabled) return;
      editor.value = "";
    }
    if ($("lookup").checked && setup.open) searchLyrics();
    else fallback("Вставьте текст, откройте LRC / TXT или нажмите «Найти текст».");
  };
  audio.src = URL.createObjectURL(file);
}

if (window.vocal) {
  $("vocalTools").hidden = false;
  $("cleanLabel").hidden = false;
  $("cleanVoice").checked = preferences.cleanVoice ?? true;
  $("cleanVoice").onchange = e => {
    preferences.cleanVoice = e.target.checked;
    save();
    if (recognizing) {
      cancelSearch();
      preview("Настройка изменена. Запустите распознавание снова.");
    }
  };
  $("vocalLanguage").value = preferences.vocalLanguage || "auto";
  $("vocalLanguage").onchange = e => {
    preferences.vocalLanguage = e.target.value;
    save();
    if (recognizing) {
      cancelSearch();
      preview("Распознавание остановлено. Запустите снова с выбранным языком.");
    } else preview();
  };
  window.vocal.progress(n => {
    if (!recognizing) return;
    $("voiceProgress").value = n;
    setValue("lyricStatus","Распознаём вокал на компьютере · " + n + "%");
  });
  $("recognize").onclick = () => {
    if (!recognizing) return recognizeVocal();
    cancelSearch();
    preview("Распознавание остановлено.");
  };
}
function setSource(useLink) {
  if (linkMode === useLink) return;
  linkVersion++;
  cancelSearch();
  monitor.pause();
  sourceDrafts.set(linkMode,{draft,lyrics:editor.value,artist:$("artist").value,title:$("title").value});
  linkMode=useLink;
  setup.classList.toggle("linkMode",useLink);
  $("fileMode").setAttribute("aria-pressed",!useLink);
  $("urlMode").setAttribute("aria-pressed",useLink);
  $("linkPanel").hidden=!useLink;
  $("attachPlayer").hidden=!window.mediaBridge;
  const saved=sourceDrafts.get(useLink);
  draft=saved?.draft;
  sourceDrafts.delete(useLink);
  editor.value=saved?.lyrics || "";
  $("title").value=saved?.title || "";
  $("artist").value=saved?.artist || "";
  if (!useLink && draft && !draft.ready && !draft.audio.error) return selectTrack(draft.file);
  preview(useLink ? "Звук остаётся в плеере. Для игры найдите текст или вставьте его." : "Выберите MP3.");
  $(useLink?"trackURL":"chooseTrack").focus();
}

$("fileMode").onclick = () => setSource(false);
$("urlMode").onclick = () => setSource(true);
$("trackURL").oninput = () => {
  cancelSearch();
  linkVersion++;
  openedLink=null;
  $("linkActions").hidden=true;
  preview("Откройте ссылку и выберите способ синхронизации.");
  setValue("linkHelp","Вставьте ссылку на отдельную песню и нажмите «Открыть».");
};
$("openTrack").onsubmit = async event => {
  event.preventDefault();
  const link=trackLink($("trackURL").value);
  if (!link) return setValue("linkHelp","Нужна HTTPS-ссылка на трек из VK, SoundCloud, Яндекс Музыки или Spotify.");
  const epoch=++linkVersion;
  if (window.mediaBridge) {
    const success=await window.mediaBridge.open(link.href);
    if (!success) return setValue("linkHelp","Не удалось открыть ссылку. Проверьте браузер по умолчанию.");
  } else window.open(link.href,"_blank","noopener,noreferrer");
  if (epoch!==linkVersion) return;
  openedLink=link;
  $("linkActions").hidden=false;
  $("linkDuration").value="";
  setValue("linkHelp",link.service+" · Запустите песню в плеере. "+(window.mediaBridge ?
    "Подключите активный трек Windows или укажите длительность для ручного старта." :
    "Укажите длительность и нажмите «Вручную»."));
};

function useLinkClock(duration,session=null) {
  cancelSearch();
  monitor.pause();
  if (draft && draft.audio!==round.song?.audio) releaseAudio(draft.audio);
  const audio=new LinkClock(openedLink.service,duration,session,window.mediaBridge);
  draft={audio,ready:true,href:openedLink.href};
  editor.value="";
  $("artist").value=session?.artist || "";
  $("title").value=session?.title || "";
  $("linkDuration").value=clockText(duration);
  setValue("linkHelp",openedLink.service+" · "+clockText(duration)+" · "+(session ?
    "Подключён активный трек. Проверьте название. "+(session.seek?"Игра запустит его сначала.":"Перемотайте плеер к началу вручную.") :
    "Ручной таймер. Запустите песню и игру одновременно. Пауза управляет только игрой."));
  if (session && $("lookup").checked) searchLyrics();
  else preview("Введите название для поиска или вставьте текст.");
}
$("attachPlayer").onclick = async () => {
  if (!openedLink || !window.mediaBridge) return;
  const epoch=++linkVersion;
  setValue("linkHelp","Подключаем активный плеер Windows…");
  const session=await window.mediaBridge.attach().catch(()=>null);
  if (epoch!==linkVersion) {
    if (session) window.mediaBridge.disconnect(session.id);
    return;
  }
  if (!session || !(session.duration>0 && session.duration<=86400)) {
    if (session) window.mediaBridge.disconnect(session.id);
    return setValue("linkHelp","Windows не видит длительность трека. Включите его и повторите или укажите время вручную.");
  }
  useLinkClock(session.duration,session);
};
$("manualClock").onclick = () => {
  const m=$("linkDuration").value.trim().match(/^(\d{1,3}):([0-5]\d)$/);
  if (!m || !(Number(m[1])+Number(m[2]))) return setValue("linkHelp","Введите длительность, например 3:45.");
  if (openedLink) useLinkClock(Number(m[1])*60+Number(m[2]));
};
$("music").onclick = () => {
  showDialog("songSetup");
  $(linkMode?"trackURL":"chooseTrack").focus();
};
$("chooseTrack").onclick = () => $("mp3").click();
$("chooseTrack").ondragover = event => event.preventDefault();
$("chooseTrack").ondrop = event => {
  event.preventDefault();
  const file = event.dataTransfer.files[0];
  if (file && /\.mp3$/i.test(file.name)) selectTrack(file);
  else preview("Перетащите файл MP3.");
};
$("importLyrics").onclick = () => $("lyricsFile").click();
$("mp3").onchange = e => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) selectTrack(file);
};
$("lyricsFile").onchange = async e => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  cancelSearch();
  const version = revision;
  if (file.size > 600000) return preview("Файл слишком большой. Вставьте нужный фрагмент.");
  try {
    const bytes = await file.arrayBuffer();
    if (revision !== version) return;
    let text;
    try { text = new TextDecoder("utf-8",{fatal:true}).decode(bytes); }
    catch { text = new TextDecoder("windows-1251").decode(bytes); }
    loadText(text,file.name);
  } catch {
    if (revision === version) preview("Не удалось прочитать файл. Вставьте текст вручную.");
  }
};
$("searchLyrics").onclick = () => {
  if (!request) return searchLyrics();
  cancelSearch();
  preview("Поиск отменён.");
};
editor.oninput = event => {
  cancelSearch();
  if (event.inputType === "insertFromPaste" && editor.selectionStart === editor.value.length)
    editor.setSelectionRange(0,0);
  preview("Выберите строку и нажмите «Метка строки», когда она зазвучит.");
};
monitor.ontimeupdate = () => {
  $("seekTrack").value = monitor.currentTime;
  setValue("position",clockText(monitor.currentTime));
};
monitor.onplay = () => setValue("listenTrack","Пауза");
monitor.onpause = () => setValue("listenTrack","Слушать");
$("seekTrack").oninput = e => { monitor.currentTime = e.target.valueAsNumber; };
$("listenTrack").onclick = () => {
  if (!monitor.paused) return monitor.pause();
  monitor.playbackRate = Number($("rate").value);
  monitor.play().catch(() => preview("Не удалось начать прослушивание."));
};
$("rate").onchange = () => { monitor.playbackRate = Number($("rate").value); };
$("markLine").onclick = () => {
  cancelSearch();
  const start = editor.value.slice(0,editor.selectionStart).lastIndexOf("\n") + 1;
  const old = editor.value.slice(start).match(/^(?:\[\d+:\d+(?:[.:]\d+)?\] *)*/)[0];
  const t = monitor.currentTime;
  const tag = "[" + clockText(t).padStart(5,"0") + "." + String(Math.floor(t*100)%100).padStart(2,"0") + "] ";
  editor.setRangeText(tag,start,start+old.length);
  const end = editor.value.indexOf("\n",start);
  const next = end === -1 ? editor.value.length : end+1;
  editor.focus();
  editor.setSelectionRange(next,next);
  preview(end === -1 ? "Последняя строка отмечена." : "Курсор на следующей строке. Нажмите снова в начале её звучания.");
};
$("artist").oninput = $("title").oninput = () => {
  cancelSearch();
  preview("Для поиска по новым данным нажмите «Найти текст».");
};
for (const id of ["lookup","lower","strip"]) {
  const field = $(id);
  field.checked = preferences[id] ?? true;
  field.onchange = () => {
    preferences[id] = field.checked;
    save();
    if (id === "lookup" && !field.checked && request) {
      cancelSearch();
      preview("Автопоиск отключён.");
    } else preview();
  };
}
preview("Выберите песню. Сначала проверим текст внутри MP3.");
$("startSong").onclick = () => {
  cancelSearch();
  nextSong = {...draft.data,audio:draft.audio,lower:$("lower").checked,
    title:[$("artist").value.trim(),$("title").value.trim()].filter(Boolean).join(" — ") || "MP3",
    rate:draft.audio.external ? 1 : Number($("rate").value)};
  setup.close();
};
function closeSetup() {
  linkVersion++;
  monitor.pause();
  if (request || recognizing) {
    cancelSearch();
    preview("Поиск отменён.");
  }
  if (!nextSong) return false;
  const song = nextSong;
  nextSong = null;
  resumeTrack = false;
  reset(false,song);
  return true;
}

function playTrack(audio) {
  Visuals.connect(audio);
  audio.play().catch(error => {
    if (error.name !== "AbortError" && round.song?.audio === audio)
      setValue("notice","Не удалось запустить трек. Выберите другой MP3.");
  });
}
function startTrack(song) {
  const {audio,title,rate} = song;
  $("lag").hidden=$("lead").hidden=!audio.external;
  if (audio.external) audio.offset=0;
  audio.currentTime = 0;
  audio.playbackRate = rate;
  setValue("trackName",audio.external ? audio.service+" · "+title : title);
  $("trackName").title = title;
  $("togglePause").hidden = $("pause").hidden = false;
  playTrack(audio);
  timer = requestAnimationFrame(tick);
}
function stopTrack(audio, next) {
  audio.pause();
  Visuals.stop();
  if (next !== undefined && audio !== next?.audio && audio !== draft?.audio &&
      audio !== sourceDrafts.get(!linkMode)?.draft?.audio) releaseAudio(audio);
  $("togglePause").hidden = $("pause").hidden = $("jump").hidden = true;
  $("lag").hidden=$("lead").hidden=true;
}
function toggleTrack() {
  const audio = round.song.audio;
  if (audio.paused) playTrack(audio);
  else audio.pause();
  focusTyping();
}
function pauseForDialog() {
  const audio = round.song.audio;
  resumeTrack = !audio.paused;
  audio.pause();
}
function resumeAfterDialog() {
  if (resumeTrack && !finished) playTrack(round.song.audio);
  resumeTrack = false;
}

function updateTrack() {
  const {audio,starts,ends} = round.song;
  const now = round.elapsed();
  while (round.target && now >= round.deadline) {
    const result = round.commit(false);
    advanceWord(result, result === "skip");
  }
  const paused = audio.paused;
  const wait = starts[round.index] - now;
  const label = paused ? "Продолжить" : "Пауза";
  if ($("pause").ariaLabel !== label) {
    $("pause").ariaLabel = label;
    $("pause").querySelector("path").setAttribute("d",paused ?
      "M3 1h2v1h2v1h2v2h2v1h2v1h2v2h-2v1h-2v1H9v2H7v1H5v1H3z" : "M2 1h4v14H2zm8 0h4v14h-4z");
  }
  setValue("songTime",clockText(now/1000) + " / " + clockText(audio.duration));
  setValue("jump",round.index ? "Пропустить паузу" : "Пропустить вступление");
  const canJump=wait>3500 && (!audio.external || audio.session?.seek);
  if ($("jump").hidden === !!canJump) $("jump").hidden=!canJump;
  const toggleLabel = $("togglePause").querySelector("span");
  if (toggleLabel.textContent !== label) toggleLabel.textContent = label;
  let message = "";
  if (audio.error) message = audio.external ? "Плеер отключён или сменил трек. Откройте «Музыка»." : "Ошибка воспроизведения. Выберите другой MP3.";
  else if (audio.unsupported) message = "Плеер не принял команду. Подстройте время стрелками.";
  else if (paused) message = "Пауза · Enter для продолжения";
  else if (!round.target) message = "Все слова пройдены";
  else if (wait > 650) message = "До слова " + Math.ceil(wait / 1000) + " с";
  else if (preferences.hints && !preferences.auto && !round.index) message = "Пробел — удар катаной";
  setValue("notice",message);
  if (!current) return;
  current.classList.toggle("waiting", wait > 650);
  const span = ends[round.index] - starts[round.index];
  current.style.setProperty("--beat", Math.min(1, Math.max(0,1 + wait / span)));
}

$("lag").onclick = () => { round.song.audio.adjust(-.5); focusTyping(); };
$("lead").onclick = () => { round.song.audio.adjust(.5); focusTyping(); };
$("jump").onclick = () => {
  round.song.audio.currentTime = Math.max(0,(round.song.starts[round.index] - 1000)/1000);
  focusTyping();
};
$("pause").onclick = $("togglePause").onclick = toggleTrack;
$("leave").onclick = () => reset();
$("replay").onclick = restart;
document.addEventListener("visibilitychange", () => {
  if (document.hidden && round.song && !round.song.audio.external) {
    resumeTrack = false;
    round.song.audio.pause();
  }
});

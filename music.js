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
    const aligned=draft.aligned;
    if (aligned && aligned.text===editor.value && data.words.length===aligned.times.starts.length)
      Object.assign(data,aligned.times);
    draft.data = data;
    if (!data.words.length) {
      if (editor.value.trim()) setValue("syncType","Нет слов в пределах трека");
      return;
    }
    setValue("syncType", "Слов " + data.words.length + " · " + (data.timed ? "По меткам" : "Примерный ритм"));
    if (audio.error) return;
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

async function recognizeVocal(align=false) {
  cancelSearch();
  const version = revision;
  const language = $("vocalLanguage").value;
  if (!draft?.ready || !draft.file || !window.vocal || language === "off") return;
  const {file} = draft;
  const original=align ? draft.data : null;
  if (file.size > 128*1024*1024 || draft.audio.duration > 1800)
    return preview("Для распознавания нужен трек до 30 минут и 128 МБ. Можно вставить текст.");
  recognizing = true;
  $("voiceProgress").hidden = false;
  $("voiceProgress").removeAttribute("value");
  setValue("recognize","Отменить");
  preview(align?"Сопоставляем текст с вокалом…":"Распознаём вокал на компьютере… Можно сразу вставить свой текст.");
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
    if (original) {
      const heard=Lyrics.parse(value,draft.audio.duration*1000,{strip:true,lower:true});
      const times=SongSearch.align(original,heard);
      if (!times) return preview("Мало совпадений с вокалом. Сохранили исходный текст с примерным временем.");
      draft.aligned={text:editor.value,times};
      return preview("Текст синхронизирован с вокалом · Whisper");
    }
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
  const controller = request = new AbortController();
  preview("Ищем метки времени в LRCLIB… Можно сразу вставить свой текст.");
  $("searchLyrics").textContent = "Отменить";
  try {
    const duration=draft.audio.duration;
    const match=await SongSearch.find(title,artist,duration,controller.signal,message=>{
      if (request===controller) preview(message);
    });
    if (request!==controller) return;
    if (!match || !Lyrics.parse(match.value,duration*1000,{strip:true}).words.length)
      return fallback("Текст не найден. Попробуйте поиск на Genius или откройте LRC.");
    loadText(match.value,match.source+" · "+match.artist+" — "+match.title+
      (match.timed?" · По меткам":" · Время примерное"));
    if (!match.timed && draft.file && window.vocal && $("vocalLanguage").value!=="off")
      recognizeVocal(true);
  } catch {
    if (request===controller) fallback("Поиск не дал результата. Попробуйте Genius или вставьте текст.");
  } finally {
    if (request===controller) cancelSearch();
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
      if (!$("startSong").disabled) {
        if (!draft.data.timed && window.vocal && $("vocalLanguage").value!=="off" && setup.open) recognizeVocal(true);
        return;
      }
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
    if (!recognizing) return recognizeVocal(!!draft.data?.words.length && !draft.data.timed);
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
  clearTimeout(loadDelay);
  if (!useLink) sourceDrafts.get(true)?.draft?.audio.pause();
  const saved=sourceDrafts.get(useLink);
  draft=saved?.draft;
  sourceDrafts.delete(useLink);
  editor.value=saved?.lyrics || "";
  $("title").value=saved?.title || "";
  $("artist").value=saved?.artist || "";
  if (!useLink && draft && !draft.ready && !draft.audio.error) return selectTrack(draft.file);
  if (useLink && draft && !draft.ready) loadLink();
  else preview(useLink ? "После загрузки трека игра подберёт текст с метками времени." : "Выберите MP3.");
  draft?.audio.place?.();
  $(useLink?"trackURL":"chooseTrack").focus();
}

let readerFrame;
function closeGenius() {
  if ($("geniusPanel").hidden) return;
  cancelAnimationFrame(readerFrame);
  window.streamView.closeGenius();
  $("geniusPanel").hidden=true;
  setup.classList.remove("reading");
  draft?.audio.place?.();
  editor.focus();
}
if (window.streamView?.searchGenius) {
  $("genius").hidden=false;
  $("genius").onclick=async()=>{
    const query=[$("artist").value,$("title").value].join(" ").trim();
    if (!query) return preview("Укажите исполнителя или название для поиска на Genius.");
    cancelSearch();
    monitor.pause();
    if (draft?.audio.external) draft.audio.pause();
    setup.classList.add("reading");
    setup.scrollTop=0;
    $("geniusPanel").hidden=false;
    setValue("readerHint","Откройте песню и выделите нужный текст. Сайт может запросить проверку доступа.");
    let last="";
    function place() {
      const {x,y,width,height}=$("readerBox").getBoundingClientRect();
      const box={x:Math.round(x),y:Math.round(y),width:Math.floor(width),height:Math.floor(height)};
      const key=JSON.stringify(box);
      if (key!==last) window.streamView.bounds("genius",box);
      last=key;
      readerFrame=requestAnimationFrame(place);
    }
    const loaded=window.streamView.searchGenius(query);
    place();
    if (!await loaded && !$("geniusPanel").hidden)
      setValue("readerHint","Genius не ответил. Вернитесь к песне и попробуйте другой источник.");
  };
  $("backSong").onclick=closeGenius;
  $("takeLyrics").onclick=async()=>{
    const text=(await window.streamView.selection()).trim();
    if ($("geniusPanel").hidden) return;
    if (!text) return setValue("readerHint","Сначала выделите слова песни на странице.");
    closeGenius();
    loadText(text,"Genius · Выделенный текст");
    if (draft?.file && draft.ready && !draft.data.timed && $("vocalLanguage").value!=="off")
      recognizeVocal(true);
  };
  setup.addEventListener("cancel",event=>{
    if ($("geniusPanel").hidden) return;
    event.preventDefault();
    closeGenius();
  });
}

$("fileMode").onclick = () => setSource(false);
$("urlMode").onclick = () => setSource(true);
let loadDelay;
$("trackURL").oninput = () => {
  clearTimeout(loadDelay);
  cancelSearch();
  linkVersion++;
  if (draft) draft.audio.dispose();
  draft=null;
  openedLink=null;
  $("streamBox").hidden=true;
  $("artist").value=$("title").value=editor.value="";
  preview("");
  setValue("linkHelp","Вставьте HTTPS-ссылку на трек или прямую ссылку на MP3.");
  if (trackLink($("trackURL").value)) loadDelay=setTimeout(loadLink,350);
};
$("openTrack").onsubmit = event => {
  event.preventDefault();
  clearTimeout(loadDelay);
  loadLink();
};
function loadLink() {
  if (!setup.open || !linkMode) return;
  const link=trackLink($("trackURL").value);
  if (!link) return setValue("linkHelp","Нужна ссылка на отдельную песню в SoundCloud, VK, Яндекс Музыке или файл MP3.");
  if (link.service==="Spotify")
    return setValue("linkHelp","Spotify не разрешает встраивание в игры. Выберите свой MP3 или доступный трек в другом сервисе.");
  const version=++linkVersion;
  cancelSearch();
  if (draft) draft.audio.dispose();
  openedLink=link;
  const placeholder=draft={ready:false,href:link.href};
  const rev=revision;
  setValue("linkHelp",link.service+" · Загружаем плеер…");
  preview("Ждём название и длительность песни.");
  placeholder.audio=openStream(link,(audio,names)=>{
    if (version!==linkVersion || draft!==placeholder) return;
    placeholder.ready=true;
    setValue("linkHelp",link.service+" · "+clockText(audio.duration)+" · Время слов привязано к плееру.");
    if (rev!==revision) return preview();
    $("title").value=names.title.slice(0,160);
    $("artist").value=names.artist.slice(0,160);
    if ($("lookup").checked && names.title) searchLyrics();
    else preview("Вставьте текст или откройте LRC / TXT.");
  },message=>{
    if (version!==linkVersion || draft!==placeholder) return;
    setValue("linkHelp",message);
    if (placeholder.audio?.error) {
      placeholder.ready=false;
      cancelSearch();
    }
    if (!placeholder.ready) preview("");
  });
  if (["VK Музыка","Яндекс Музыка"].includes(link.service) && window.streamView)
    setValue("linkHelp",link.service+" · Если нужно, запустите трек в плеере ниже. Игра дождётся данных о времени.");
}
$("music").onclick = () => {
  showDialog("songSetup");
  draft?.audio.dock?.(false);
  draft?.audio.place?.();
  if (linkMode && draft && !draft.ready) loadLink();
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
  preview(linkMode ? "Для точного времени используйте метки LRC. Без меток ритм примерный." :
    "Выберите строку и нажмите «Метка строки», когда она зазвучит.");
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
  closeGenius();
  clearTimeout(loadDelay);
  if (linkMode) {
    draft?.audio.pause();
    draft?.audio.place?.();
  }
  linkVersion++;
  monitor.pause();
  if (request || recognizing) {
    cancelSearch();
    preview("Поиск отменён.");
  }
  if (!nextSong && round.song?.audio.disposed) {
    resumeTrack=false;
    reset();
    return true;
  }
  if (!nextSong && !finished) round.song?.audio.dock?.(true);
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
  $("lyricCue").hidden=false;
  const {audio,title,rate} = song;
  audio.dock?.(true);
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
  $("lyricCue").hidden=true;
  audio.dock?.(false);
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

function followSong() {
  if (!round.song || finished || !round.catchUp()) return;
  words.replaceChildren();
  addWords(round.index);
  current=words.firstElementChild;
  paintEntry();
  focusTyping();
}
$("followSong").onclick=followSong;

function updateTrack() {
  const {audio,starts,ends} = round.song;
  const now = round.elapsed();
  const cue=round.cue(now);
  const upcoming=now<starts[cue];
  if (round.lastCue!==cue || round.upcoming!==upcoming) {
    round.lastCue=cue;
    round.upcoming=upcoming;
    setValue("cueLabel",upcoming ? "Дальше" : cue<round.words.length ? "Сейчас" : "Финал");
    setValue("cueWord",round.words[cue] || "");
    setValue("cueNext",round.words.slice(cue+1,cue+6).join("  "));
  }
  const behind=cue>round.index && cue<round.words.length;
  if ($("followSong").hidden===behind) $("followSong").hidden=!behind;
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
  const canJump=wait>3500;
  if ($("jump").hidden === !!canJump) $("jump").hidden=!canJump;
  const toggleLabel = $("togglePause").querySelector("span");
  if (toggleLabel.textContent !== label) toggleLabel.textContent = label;
  let message = "";
  if (audio.error) message = audio.external ? "Плеер недоступен. Откройте «Музыка» и проверьте ссылку." : "Ошибка воспроизведения. Выберите другой MP3.";
  else if (audio.blocked) message = "Не удалось запустить трек. Проверьте плеер в меню «Музыка».";
  else if (audio.waiting) message = "Загружаем звук…";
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

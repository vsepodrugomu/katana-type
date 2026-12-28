"use strict";

const setup = $("songSetup");
const editor = $("lyrics");
const monitor = new Audio();
monitor.preload = "none";
let draft, nextSong, request, resumeTrack = false;
let recognizing = false,voiceJob;
let revision = 0;
let linkMode = false, openedLink, linkVersion = 0;
let paired,loadingFile=false;
const sourceDrafts = new Map();
function paintCover(id,audio) {
  const img=$(id), cover=audio?.cover || null;
  if (img.art===cover) return;
  if (img.localURL) URL.revokeObjectURL(img.localURL);
  img.art=cover;
  img.hidden=true;
  img.localURL=null;
  img.removeAttribute("src");
  if (!cover) return;
  const src=typeof cover==="string" ? cover :
    (img.localURL=URL.createObjectURL(new Blob([cover.bytes],{type:cover.mime})));
  img.onload=()=>{ if (img.art===cover && img.naturalWidth) img.hidden=false; };
  img.onerror=()=>{ if (img.art===cover) img.hidden=true; };
  img.src=src;
}
function updateCover(audio,cover) {
  if (!cover || audio.disposed) return;
  if (typeof cover==="string") {
    if (cover.length>4096 || !/^https:\/\//i.test(cover)) return;
    let url;
    try { url=new URL(cover); } catch { return; }
    if (url.username || url.password || url.port ||
        !/(^i\.ytimg\.com$|\.(sndcdn\.com|userapi\.com|vk\.com|vk\.ru|vkuser\.net|vk-cdn\.net|vkuserphoto\.ru|yandex\.net|yandex\.ru|yandex\.com|yastatic\.net)$)/i.test(url.hostname)) return;
  } else if (!(cover.bytes instanceof Uint8Array) || !cover.mime?.startsWith("image/")) return;
  audio.cover=cover;
  if (draft?.audio===audio) paintCover("setupCover",audio);
  if (round.song?.audio===audio && !finished) paintCover("liveCover",audio);
}

function setMusicVolume(value) {
  const percent=Number.isFinite(value) ? Math.min(100,Math.max(0,Math.round(value))) : 70;
  preferences.trackVolume=percent;
  for (const id of ["trackVolume","liveVolume"]) {
    $(id).value=percent;
    $(id).nextElementSibling.textContent=percent+"%";
  }
  const tracks=new Set([monitor,draft?.audio,round.song?.audio,sourceDrafts.get(!linkMode)?.draft?.audio]);
  for (const audio of tracks) if (audio && !audio.disposed) audio.volume=percent/100;
}
for (const id of ["trackVolume","liveVolume"]) {
  $(id).oninput=e=>{ setMusicVolume(e.target.valueAsNumber); save(); };
}
$("liveVolume").onchange=focusTyping;
setMusicVolume(preferences.trackVolume);
const clockText = seconds => Math.floor(seconds/60) + ":" + String(Math.floor(seconds%60)).padStart(2,"0");

function cancelSearch() {
  if (recognizing) {
    recognizing = false;
    voiceJob?.abort();
    voiceJob=null;
    window.vocal.cancel();
    $("voiceProgress").hidden = true;
    setValue("recognize","Распознать вокал");
  }
  request?.abort();
  request = null;
  closeGenius();
  revision++;
  $("searchLyrics").textContent = "Найти текст";
}

function preview(message) {
  paintCover("setupCover",draft?.audio);
  const video=draft?.audio?.service==="YouTube";
  for (const id of ["vocalTools","cleanLabel","scanHint","voicePrivacy"]) $(id).hidden=video || !window.vocal;
  if (message !== undefined) setValue("lyricStatus", message);
  setup.classList.toggle("localAudio",!!draft?.file);
  $("scanHint").hidden=video || !window.vocal || !!draft?.file;
  $("markTools").hidden = $("markLine").hidden = !draft?.file || !draft.ready;
  setup.classList.toggle("loaded",!!draft?.ready);
  $("lookupSettings").querySelector("summary").textContent=video ? "Настроить поиск" : "Настроить поиск и распознавание";
  if (!draft?.ready || !draft.file) $("monitorCue").replaceChildren();
  $("recognize").disabled = video || !draft?.ready || $("vocalLanguage").value === "off";
  if (!recognizing) setValue("recognize",editor.value.trim() ? "Сверить с вокалом" : "Распознать вокал");
  if (!recognizing && draft?.audio?.error) $("recognize").disabled=true;
  const ready = draft?.ready && !!draft.href === linkMode &&
    (!linkMode || draft.href===openedLink?.href);
  $("searchLyrics").disabled = !ready || !$("title").value.trim();
  $("autoTypeSong").disabled = $("songRoom").disabled = $("startSong").disabled = true;
  setValue("startSong",$("songMode").value==="watch"?"Слушать":"Играть");
  setValue("syncType", "");
  if (!ready) return;
  const {audio} = draft;
  try {
    const data = Lyrics.parse(editor.value, audio.duration * 1000, {
      lower:$("lower").checked, strip:$("strip").checked
    });
    const aligned=draft.aligned;
    if (aligned && aligned.text===editor.value) {
      if (data.words.length!==aligned.times.starts.length)
        aligned.times=SongSearch.align(data,aligned.reference,aligned.threshold) || aligned.times;
      if (data.words.length===aligned.times.starts.length)
        Object.assign(data,aligned.times,{syncSource:aligned.source});
    }
    draft.data = data;
    TrackView.updatePreview();
    if (!data.words.length) {
      if (editor.value.trim()) setValue("syncType","Нет слов в пределах трека");
      return;
    }
    setValue("syncType", "Слов " + data.words.length + " · " +
      (data.syncSource || (data.timed ? "По меткам" : "Примерный ритм")));
    if (audio.error || request) return;
    if (recognizing) setValue("startSong","Играть без сверки");
    $("songRoom").disabled = !draft.file || !!audio.external;
    $("autoTypeSong").disabled = $("startSong").disabled = false;
  } catch {
    setValue("syncType","Сократите текст");
  }
}

function loadText(value, source) {
  cancelSearch();
  if (value.length > editor.maxLength) return preview("Слишком длинный текст. Вставьте нужный фрагмент.");
  if (draft) draft.aligned=null;
  editor.value = value;
  editor.setSelectionRange(0,0);
  preview(source);
}

function applyTiming(reference,source,threshold,matched=null,method=null) {
  const times=matched || SongSearch.align(Lyrics.parse(editor.value,draft.audio.duration*1000,{
    lower:$("lower").checked,strip:$("strip").checked
  }),reference,threshold);
  if (!times) return false;
  draft.aligned={text:editor.value,times,source,threshold,reference};
  preview((draft.geniusText===editor.value ? "Genius" : "Текст")+" · метки "+source+
    (method==="umxhq" ? " по вокалу" : method==="mix" ? " по оригиналу" : "")+
    " · совпало "+Math.round(times.coverage*100)+"% слов");
  return true;
}

// The audio handle and the original playback buffer stay on the main thread.
async function processVoice(left,right,clean,signal,includeBands=false) {
  signal.throwIfAborted();
  const progress=percent=>{
    if (signal.aborted) return false;
    $("voiceProgress").value=percent;
    setValue("lyricStatus","Отделяем вокал от музыки · "+percent+"%");
    return true;
  };
  let worker;
  try {
    worker=new Worker("vocal-filter.js");
  } catch {
    return VoiceFilter.prepare(left,right,clean,progress,includeBands);
  }
  let abort;
  try {
    const result=await new Promise((resolve,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener("abort",abort,{once:true});
      worker.onmessage=({data})=>{
        if (data.failed) reject(new Error("Filter failed"));
        else if (data.percent!==undefined) progress(data.percent);
        else resolve(data.clip);
      };
      worker.onerror=e=>{e.preventDefault();reject(new Error("Worker unavailable"));};
      worker.postMessage({left,right,clean,includeBands});
    });
    signal.throwIfAborted();
    if (result) {
      $("voiceProgress").removeAttribute("value");
      setValue("lyricStatus",result.method==="umxhq" ? "Вокал отделён. Распознаём слова…" :
        result.method==="filter" ? "Используем запасной фильтр. Распознаём слова…" : "Распознаём оригинал…");
    }
    return result;
  } catch {
    signal.throwIfAborted();
    return VoiceFilter.prepare(left,right,clean,progress,includeBands);
  } finally {
    worker.terminate();
    signal.removeEventListener("abort",abort);
  }
}

function prepareVocal(clip,clean,signal,includeBands=false) {
  return processVoice(clip.getChannelData(0),clip.numberOfChannels>1 ? clip.getChannelData(1) : null,clean,signal,includeBands);
}

function canAnalyze() {
  return draft?.ready && draft.audio.service!=="YouTube" && window.vocal && $("vocalLanguage").value!=="off" &&
    (draft.file || (draft.audio.external && window.vocal.playerAudio));
}

async function linkSamples(item,signal) {
  const audio=item.audio;
  audio.pause();
  if (audio.service==="MP3") {
    setValue("lyricStatus","Читаем MP3 по ссылке…");
    const bytes=await window.vocal.directMP3(item.href);
    signal.throwIfAborted();
    if (bytes?.length) {
      try {
        const clip=await new OfflineAudioContext(1,1,16000).decodeAudioData(bytes.slice().buffer);
        return {clip};
      } catch { signal.throwIfAborted(); }
    }
  }
  monitor.pause();
  setValue("lyricStatus","Подключаем звук встроенного плеера…");
  const samples=await LinkVoice.listen(audio,signal,position=>{
    if (signal.aborted) return;
    $("voiceProgress").value=100*position/audio.duration;
    setValue("lyricStatus","Слушаем трек · "+clockText(position)+" / "+clockText(audio.duration)+" · не перематывайте");
  });
  signal.throwIfAborted();
  $("voiceProgress").removeAttribute("value");
  return {samples};
}

async function recognizeVocal(align=false) {
  cancelSearch();
  const version = revision;
  const chosen = $("vocalLanguage").value;
  if (!canAnalyze()) return;
  const item=draft;
  const {file}=item;
  const language=chosen==="auto" && align ? SongSearch.languageHint(item.data.words.join(" ")) : chosen;
  const clean=$("cleanVoice").checked;
  const key=language+"-"+clean;
  // Keep the text, never the audio, for each language/filter pair on this track.
  const transcripts=item.transcripts ??= new Map();
  const cached=transcripts.get(key) || (chosen==="auto" && transcripts.get("auto-"+clean));
  if (cached) {
    if (!align && !cached.fast) return loadText(cached.value,"Whisper · Используем готовую расшифровку.");
    if (align && applyTiming(cached.heard,"Whisper",.35,null,cached.method)) return;
    if (align && cached.checkedText===editor.value) return preview("Мало совпадений. Проверьте текст или смените язык и фильтр.");
  }
  if (file?.size > 128*1024*1024 || draft.audio.duration > 1800)
    return preview("Для распознавания нужен трек до 30 минут и 128 МБ. Можно вставить текст.");
  recognizing = true;
  const job=voiceJob=new AbortController();
  $("voiceProgress").hidden = false;
  $("voiceProgress").removeAttribute("value");
  setValue("recognize","Отменить");
  preview(align?"Сопоставляем текст с вокалом…":"Распознаём вокал на компьютере… Можно сразу вставить свой текст.");
  try {
    const {clip,samples}=file ? {clip:await TrackView.decode(item)} : await linkSamples(item,job.signal);
    job.signal.throwIfAborted();
    // A second pass uses the same captured samples, even for an embedded player.
    const prepare=(filter,bands)=>clip ? prepareVocal(clip,filter,job.signal,bands) :
      processVoice(samples,null,filter,job.signal,bands);
    let filtered=clean;
    let prepared=await prepare(filtered,!file);
    if (!prepared && clean && version===revision) {
      filtered=false;
      prepared=await prepare(false,!file);
    }
    if (version !== revision) return;
    if (!prepared) return preview(file ? "В записи тишина. Выберите другой MP3 или вставьте текст." :
      "Плеер не передал слышимый звук. Используйте MP3 или метки LRC.");
    if (prepared.bands) item.audio.bands=prepared.bands;
    const candidates=[];
    const original=align && Lyrics.parse(editor.value,item.audio.duration*1000,{
      lower:$("lower").checked,strip:$("strip").checked
    });
    const hint=chosen==="auto" && !align ? SongSearch.languageHint($("title").value) : "auto";
    async function listen({bytes,leadMs,method},lang,fast) {
      const value=await window.vocal.recognize(bytes,lang,fast,leadMs);
      if (version!==revision || !value) return;
      const heard=Lyrics.parse(value,item.audio.duration*1000,{strip:true,lower:true});
      if(!heard.words.length) return;
      const times=align && SongSearch.align(original,heard,.35);
      const quality=SongSearch.voiceQuality(heard.words,hint==="auto" ? lang : hint);
      candidates.push({value,heard,times,quality,fast,method});
    }
    await listen(prepared,language,align);
    if(version!==revision) return;
    const first=candidates[0];
    const uncertain=align ? !(first?.times?.coverage>=.9) : !first || first.quality<.45;
    // Only trust the fast pass when the supplied text independently confirms it.
    if (uncertain && (align || filtered || hint!=="auto")) {
      $("voiceProgress").removeAttribute("value");
      try {
        const raw=filtered;
        preview(raw ? "Сравниваем с оригинальной записью…" : "Уточняем слова и время…");
        const retry=raw ? await prepare(false,false) : prepared;
        job.signal.throwIfAborted();
        const retryLanguage=hint!=="auto" ? hint : align && !raw ? chosen : language;
        if (retry) await listen(retry,retryLanguage,false);
      } catch(e) { if (!first) throw e; }
      if (revision!==version) return;
    }
    candidates.sort((a,b)=>(b.times?.coverage || 0)-(a.times?.coverage || 0) || b.quality-a.quality);
    const best=candidates[0];
    if (!best) return preview("Вокал не удалось разобрать. Выберите язык или вставьте текст.");
    transcripts.set(key,{value:best.value,heard:best.heard,fast:best.fast,method:best.method,checkedText:align ? editor.value : null});
    if (align) {
      if (best.times && applyTiming(best.heard,"Whisper",.35,
          original.words.every((word,i)=>word===item.data?.words[i]) &&
          original.words.length===item.data?.words.length ? best.times : null,best.method)) return;
      return preview("Мало совпадений с вокалом. Сохранили исходный текст и метки.");
    }
    const source=best.method==="umxhq" ? "Open-Unmix + Whisper" : best.method==="filter" ? "Фильтр + Whisper" : "Whisper";
    loadText(best.value,source+" · "+(best.quality<.45 ? "Возможно, слышен аккомпанемент. Проверьте язык и текст." :
      "Проверьте слова и время перед игрой."));
  } catch (error) {
    if (version === revision) preview(file ? "Распознавание недоступно. Вставьте текст или откройте субтитры." :
      (/^[А-ЯЁ]/.test(error.message) ? error.message : "Нет доступа к звуку плеера. Попробуйте MP3 или метки LRC."));
  } finally {
    if (version === revision) { cancelSearch(); preview(); }
  }
}

function fallback(message) {
  if (setup.open && canAnalyze() && !editor.value.trim())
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
    },window.streamView?.searchGenius && $("preferGenius").checked ? lookupGenius : null);
    if (request!==controller) return;
    if (!match || !Lyrics.parse(match.value,duration*1000,{strip:true}).words.length)
      return fallback("Текст не найден. Попробуйте поиск на Genius или откройте LRC.");
    loadText(match.value,match.source+" · "+match.artist+" — "+match.title+
      (match.timed?" · По меткам":" · Время примерное"));
    draft.geniusText=match.source==="Genius" ? editor.value : null;
    if (match.reference) {
      try {
        const timed=Lyrics.parse(match.reference.value,duration*1000,{strip:true,lower:true});
        if (applyTiming(timed,"LRCLIB",.65)) return;
        if (timed.words.length && timed.timed && !canAnalyze())
          return loadText(match.reference.value,"Версии текста различаются. Используем слова и метки LRCLIB.");
      } catch { /* Continue with the vocal track if the supplied LRC is malformed. */ }
    }
    if (!draft.data.timed && canAnalyze())
      recognizeVocal(true);
  } catch {
    if (request===controller) fallback("Поиск не дал результата. Попробуйте Genius или вставьте текст.");
  } finally {
    if (request===controller) { cancelSearch(); preview(); }
  }
}

function releaseAudio(audio) {
  if (audio.external) return audio.dispose();
  audio.pause();
  audio.onloadedmetadata = audio.ondurationchange = audio.onerror = null;
  URL.revokeObjectURL(audio.src);
  audio.removeAttribute("src");
  audio.load();
}

async function selectTrack(file,source=null) {
  if (linkMode && !source) setSource(false);
  if (!file?.size) return preview("Этот файл пуст. Выберите другой MP3.");
  cancelSearch();
  monitor.pause();
  monitor.removeAttribute("src");
  monitor.load();
  if (draft && draft.audio !== round.song?.audio) releaseAudio(draft.audio);
  const audio = new Audio();
  audio.volume=preferences.trackVolume/100;
  audio.preload = "metadata";
  const item = draft = {audio,file,ready:false,href:source?.href};
  const keep=source?.keep && editor.value.trim();
  const version = revision;
  if (!source) {
    $("chooseTrack").querySelector("span").textContent = file.name;
    setValue("trackLength","");
  }
  const names=SongSearch.fileInfo(file.name);
  $("artist").value=source?.artist || names.artist;
  $("title").value=source?.title || names.title;
  if (!keep) editor.value = "";
  preview("Читаем MP3…");
  const timeout=setTimeout(()=>{if (!item.ready) invalid();},20000);
  function invalid() {
    clearTimeout(timeout);
    if (draft !== item) return;
    cancelSearch();
    draft.ready = false;
    preview("Не удалось воспроизвести MP3. Выберите другой файл.");
  }
  audio.onerror = invalid;
  const tags = Promise.race([MP3.read(file).catch(()=>({})),new Promise(r=>setTimeout(()=>r({}),3000))]);
  audio.onloadedmetadata = audio.ondurationchange = async () => {
    const meta = await tags;
    if (draft !== item || audio.error || item.ready) return;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    clearTimeout(timeout);
    item.ready = true;
    updateCover(audio,meta.cover);
    monitor.src = audio.src;
    void TrackView.overview(item);
    $("seekTrack").max = audio.duration;
    $("seekTrack").value = 0;
    setValue("position","0:00");
    if (source) setValue("linkHelp",(source.paired?"Свой MP3":"MP3 по ссылке")+" · "+clockText(audio.duration)+" · Встроенный плеер");
    else setValue("trackLength",clockText(audio.duration));
    if (version !== revision) return preview();
    if (meta.title) $("title").value = meta.title.slice(0,160);
    if (meta.artist) $("artist").value = meta.artist.slice(0,160);
    if (keep) {
      preview("Сохранили текст. Проверьте метки для этой записи.");
      if (setup.open && !draft.data?.timed && canAnalyze()) recognizeVocal(true);
      return;
    }
    if (meta.lyrics) {
      loadText(meta.lyrics,"Текст из MP3");
      if (!$("startSong").disabled) {
        if (!draft.data.timed && window.vocal && $("vocalLanguage").value!=="off" && setup.open) recognizeVocal(true);
        return;
      }
      editor.value = "";
    }
    if ($("lookup").checked && setup.open) searchLyrics();
    else fallback("Вставьте текст, откройте субтитры или нажмите «Найти текст».");
  };
  audio.src = URL.createObjectURL(file.type==="audio/mpeg"?file:file.slice(0,file.size,"audio/mpeg"));
  audio.load();
}

if (window.vocal) {
  $("scanHint").hidden=false;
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
    if (!recognizing) return recognizeVocal(!!draft.data?.words.length);
    cancelSearch();
    preview("Распознавание остановлено.");
  };
}
function stopFileRequest() {
  if (loadingFile) window.vocal?.cancel();
  loadingFile=false;
}
function setSource(useLink) {
  if (linkMode === useLink) return;
  stopFileRequest();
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
  if (draft?.file && draft.ready) {
    monitor.src=draft.audio.src;
    $("seekTrack").max=draft.audio.duration;
    $("seekTrack").value=0;
    TrackView.updatePreview();
  }
  if (useLink && (draft && !draft.ready || !draft && trackLink($("trackURL").value))) loadLink();
  else preview(draft?.ready ? "" : useLink ? "После загрузки трека игра подберёт текст с метками времени." : "Выберите MP3.");
  draft?.audio.place?.();
  $(useLink?"trackURL":"chooseTrack").focus();
}

let readerFrame;
async function lookupGenius(title,artist,signal,interactive=false) {
  signal.throwIfAborted();
  const stop=()=>window.streamView.closeGenius();
  signal.addEventListener("abort",stop,{once:true});
  try {
    return await window.streamView.searchGenius({title,artist,interactive});
  } finally {
    signal.removeEventListener("abort",stop);
  }
}
function closeGenius() {
  if ($("geniusPanel").hidden) return;
  cancelAnimationFrame(readerFrame);
  $("geniusPanel").hidden=true;
  setup.classList.remove("reading");
  draft?.audio.place?.();
  editor.focus();
}
function cancelGenius() {
  cancelSearch();
  preview("Поиск на Genius отменён.");
}

async function syncGenius(title,artist,reference) {
  if (!draft?.ready || !draft.data?.words.length || draft.data.timed) return;
  if (reference?.timed && applyTiming(reference,reference.syncSource || "Метки песни",.65)) return;
  if ($("lookup").checked && title) {
    const controller=request=new AbortController();
    $("searchLyrics").textContent="Отменить";
    preview("Genius · Сопоставляем слова с метками LRCLIB…");
    try {
      const match=await SongSearch.library(title,artist,draft.audio.duration,controller.signal);
      if (request!==controller) return;
      if (match?.timed) {
        const timed=Lyrics.parse(match.value,draft.audio.duration*1000,{strip:true,lower:true});
        if (applyTiming(timed,"LRCLIB",.65)) return;
      }
    } catch { if (request!==controller) return; }
    finally { if (request===controller) { cancelSearch(); preview(); } }
  }
  if (canAnalyze()) return recognizeVocal(true);
  preview("Genius · Подходящих меток нет. Время примерное.");
}

if (window.streamView?.searchGenius) {
  $("genius").hidden=false;
  $("geniusOption").hidden=false;
  $("genius").onclick=async()=>{
    const title=$("title").value.trim(),artist=$("artist").value.trim();
    if (!title && !artist) return preview("Укажите исполнителя или название для поиска на Genius.");
    cancelSearch();
    const controller=request=new AbortController();
    const reference=draft?.data;
    monitor.pause();
    if (draft?.audio.external) draft.audio.pause();
    setup.classList.add("reading");
    setup.scrollTop=0;
    $("geniusPanel").hidden=false;
    setValue("readerHint","Ищем совпадение. Если версий несколько, откройте нужную. Текст загрузится сам.");
    let last="";
    function place() {
      const {x,y,width,height}=$("readerBox").getBoundingClientRect();
      const box={x:Math.round(x),y:Math.round(y),width:Math.floor(width),height:Math.floor(height)};
      const key=JSON.stringify(box);
      if (key!==last) window.streamView.bounds("genius",box);
      last=key;
      readerFrame=requestAnimationFrame(place);
    }
    const loaded=lookupGenius(title,artist,controller.signal,true);
    place();
    const text=await loaded.catch(()=>"");
    if (request!==controller) return;
    closeGenius();
    if (!text) {
      cancelSearch();
      return preview("Genius недоступен. Попробуйте «Найти текст» или откройте LRC.");
    }
    loadText(text,"Genius · Текст загружен");
    if (draft) draft.geniusText=editor.value;
    await syncGenius(title,artist,reference);
  };
  $("backSong").onclick=cancelGenius;
  setup.addEventListener("cancel",event=>{
    if ($("geniusPanel").hidden) return;
    event.preventDefault();
    cancelGenius();
  });
}

$("fileMode").onclick = () => linkMode ? setSource(false) : chooseMP3();
$("urlMode").onclick = () => setSource(true);
let loadDelay;
$("trackURL").onpaste=event=>{
  const text=event.clipboardData?.getData("text/plain") || "";
  const url=sharedLink(text);
  if (url!==text && trackLink(url)) {
    event.preventDefault();
    $("trackURL").value=url;
    $("trackURL").dispatchEvent(new Event("input"));
  }
};
function clearLink() {
  stopFileRequest();
  cancelSearch();
  linkVersion++;
  if (draft) {
    if (draft.file) {
      monitor.pause();
      monitor.removeAttribute("src");
      monitor.load();
      draft.audio.disposed=true;
    }
    releaseAudio(draft.audio);
  }
  draft=null;
  openedLink=null;
  $("streamBox").hidden=true;
}
function pairing(link) {
  $("localLink").hidden=!link;
  $("unpairMP3").hidden=!paired || paired.href!==link?.href;
  setValue("pairMP3",$("unpairMP3").hidden?"Привязать свой MP3":"Заменить MP3");
}
function useLocalLink(file,link) {
  if (!file?.size || !/\.mp3$/i.test(file.name)) return preview("Выберите непустой MP3.");
  if (!setup.open || !linkMode || !link || trackLink($("trackURL").value)?.href!==link.href) return;
  paired={href:link.href,file};
  loadLink();
}
$("pairMP3").onclick=async()=>{
  const link=trackLink($("trackURL").value);
  if (!link) return;
  if (!window.streamView?.chooseMP3) {
    $("pairInput").onchange=e=>{useLocalLink(e.target.files[0],link);e.target.value="";};
    return $("pairInput").click();
  }
  try {
    const picked=await window.streamView.chooseMP3();
    if (picked?.error) return preview(picked.error);
    if (picked) useLocalLink(new File([picked.bytes],picked.name,{type:"audio/mpeg"}),link);
  } catch {preview("Не удалось прочитать файл MP3.");}
};
$("unpairMP3").onclick=()=>{paired=null;loadLink();};
$("trackURL").oninput = () => {
  clearTimeout(loadDelay);
  const link=trackLink($("trackURL").value);
  pairing(link);
  if (link && draft?.href===link.href) {
    if (!draft.ready) loadDelay=setTimeout(loadLink,100);
    return;
  }
  clearLink();
  $("artist").value=$("title").value=editor.value="";
  preview("");
  setValue("linkHelp","Вставьте HTTPS-ссылку на трек или прямую ссылку на MP3.");
  if (link) loadDelay=setTimeout(loadLink,100);
};
$("openTrack").onsubmit = event => {
  event.preventDefault();
  clearTimeout(loadDelay);
  loadLink();
};
async function loadLink() {
  if (!setup.open || !linkMode) return;
  clearTimeout(loadDelay);
  const link=trackLink($("trackURL").value);
  pairing(link);
  if (!link) return setValue("linkHelp","Нужна ссылка на видео YouTube, трек SoundCloud, VK, Яндекс Музыки или файл MP3.");
  const same=openedLink?.href===link.href;
  clearLink();
  const version=linkVersion,rev=revision;
  openedLink=link;
  if (!same) $("artist").value=$("title").value=editor.value="";
  const keepText=same && !!editor.value.trim();
  preview("Ждём название и длительность песни.");
  if (paired?.href===link.href) {
    setValue("linkHelp","Открываем свой MP3…");
    return selectTrack(paired.file,{...link,paired:true,keep:same,artist:$("artist").value,title:$("title").value});
  }
  if (link.service==="Spotify") {
    preview("");
    return setValue("linkHelp","Для этой ссылки привяжите свой MP3. Игра воспроизведёт файл и распознает вокал локально.");
  }
  setValue("linkHelp",link.service+" · Загружаем трек…");
  if (link.service==="MP3" && window.vocal?.directMP3) {
    // Decode one local copy for playback, scrubbing, waveform and Whisper.
    // Slow or very large resources can still use the streaming audio element.
    loadingFile=true;
    let timer;
    const bytes=await Promise.race([window.vocal.directMP3(link.href).catch(()=>null),
      new Promise(resolve=>{timer=setTimeout(resolve,3000);})]);
    clearTimeout(timer);
    if (version!==linkVersion || !setup.open || !linkMode) return;
    if (!bytes) stopFileRequest();
    loadingFile=false;
    if (bytes?.length) {
      let name=new URL(link.href).pathname.split("/").pop();
      try { name=decodeURIComponent(name); } catch {}
      return selectTrack(new File([bytes],name,{type:"audio/mpeg"}),{...link,keep:keepText || revision!==rev});
    }
  }
  const placeholder=draft={ready:false,href:link.href};
  function identify(names) {
    if (!names?.title || draft!==placeholder || version!==linkVersion || rev!==revision ||
        placeholder.ready || keepText || !setup.open) return;
    $("artist").value=names.artist.slice(0,160);
    $("title").value=names.title.slice(0,160);
    preview("Трек определён. Ждём длительность записи.");
  }
  if (window.streamView?.metadata && ["YouTube","SoundCloud"].includes(link.service))
    window.streamView.metadata(link.href).then(identify,()=>{});
  placeholder.audio=openStream(link,(audio,names)=>{
    if (version!==linkVersion || draft!==placeholder) return;
    placeholder.ready=true;
    setValue("linkHelp",link.service+" · "+clockText(audio.duration)+(link.service==="YouTube" ?
      " · Используйте поиск текста или файл субтитров. Распознавание звука отключено." :
      " · Время слов привязано к плееру."));
    if (rev!==revision || keepText) return preview("Трек загружен. Сохранили ваш текст.");
    if (names.title) $("title").value=names.title.slice(0,160);
    if (names.artist) $("artist").value=names.artist.slice(0,160);
    if (!$("title").value) return preview("Укажите название для поиска текста или откройте субтитры.");
    if ($("lookup").checked) searchLyrics();
    else preview("Вставьте текст или откройте субтитры.");
  },message=>{
    if (draft!==placeholder) return;
    setValue("linkHelp",message);
    if (placeholder.audio?.error) {
      placeholder.ready=false;
      cancelSearch();
    }
    if (!placeholder.ready) preview("");
  },identify);
  preview();
  placeholder.audio.volume=preferences.trackVolume/100;
  if (["VK Музыка","Яндекс Музыка"].includes(link.service) && window.streamView)
    setValue("linkHelp",link.service+" · Если нужно, запустите трек в плеере ниже. Игра дождётся данных о времени.");
}
$("music").onclick = () => {
  showDialog("songSetup");
  TrackView.updatePreview();
  draft?.audio.dock?.(false);
  draft?.audio.place?.();
  if (linkMode && trackLink($("trackURL").value) && (!draft?.ready || draft.audio.error)) loadLink();
  $(linkMode?"trackURL":"chooseTrack").focus();
};
async function chooseMP3() {
  if (!window.streamView?.chooseMP3) return $("mp3").click();
  const previous=draft;
  try {
    const result=await window.streamView.chooseMP3();
    if (!result || !setup.open || linkMode || previous!==draft) return;
    if (result.error) return preview(result.error);
    await selectTrack(new File([result.bytes],result.name,{type:"audio/mpeg"}));
  } catch {
    preview("Не удалось открыть окно выбора. Перетащите файл MP3 на кнопку.");
  }
}
$("chooseTrack").onclick = chooseMP3;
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
    loadText(Lyrics.subtitleText(text),file.name);
    if (draft?.ready && !draft.data?.timed && draft.data?.words.length && canAnalyze())
      void recognizeVocal(true);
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
  preview(!draft?.file ? "Нажмите «Сверить с вокалом» или откройте LRC с готовыми метками." :
    "Выберите строку и нажмите «Метка строки», когда она зазвучит.");
};
let previewFrame;
function followPreview() {
  cancelAnimationFrame(previewFrame);
  if (!setup.open || !draft?.file || !draft.ready) return;
  TrackView.updatePreview();
  if (!monitor.paused) previewFrame=requestAnimationFrame(followPreview);
}
monitor.ontimeupdate=TrackView.updatePreview;
for (const [id,delta] of [["backPreview",-5],["nextPreview",5]]) {
  $(id).onclick=()=>{
    if (!draft?.ready || !draft.file) return;
    monitor.currentTime=Math.max(0,Math.min(draft.audio.duration,monitor.currentTime+delta));
    TrackView.updatePreview();
  };
}
if (Array.from($("rate").options).some(o=>o.value===preferences.songRate)) $("rate").value=preferences.songRate;
function saveRate() {
  preferences.songRate=$("rate").value;
  monitor.playbackRate=Number(preferences.songRate);
  save();
}
$("liveRate").innerHTML=$("rate").innerHTML;
$("liveRate").onchange=()=>{
  if (!round.song || finished) return;
  round.setRate(Number($("liveRate").value));
  $("rate").value=$("liveRate").value;
  saveRate();
  focusTyping();
};
monitor.onplay = () => {setValue("listenTrack","Пауза");followPreview();};
monitor.onpause = () => setValue("listenTrack","Слушать");
$("seekTrack").oninput = e => { monitor.currentTime = e.target.valueAsNumber; };
$("listenTrack").onclick = () => {
  if (!monitor.paused) return monitor.pause();
  monitor.playbackRate = Number($("rate").value);
  monitor.play().catch(() => preview("Не удалось начать прослушивание."));
};
$("rate").onchange = saveRate;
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
for (const id of ["lookup","preferGenius","lower","strip"]) {
  const field = $(id);
  field.checked = preferences[id] ?? true;
  field.onchange = () => {
    preferences[id] = field.checked;
    save();
    if ((id === "lookup" || id==="preferGenius") && !field.checked && request) {
      cancelSearch();
      preview("Поиск остановлен.");
    } else preview();
  };
}
preview("Выберите песню. Сначала проверим текст внутри MP3.");
$("songRoom").onclick=()=>{
  if (!draft?.file || $("startSong").disabled) return;
  const item={...draft.data,file:draft.file,lower:$("lower").checked,
    title:[$("artist").value.trim(),$("title").value.trim()].filter(Boolean).join(" — ") || "MP3",
    duration:draft.audio.duration,offset:draft.offset || 0};
  setup.addEventListener("close",()=>Rooms.track(item),{once:true});
  setup.close();
};
$("songMode").value=["follow","watch"].includes(preferences.songMode)?preferences.songMode:"manual";
$("songMode").onchange=()=>{
  preferences.songMode=$("songMode").value;
  save();
  preview();
};
$("startSong").onclick = $("autoTypeSong").onclick = e => {
  cancelSearch();
  const autoType=e.currentTarget===$("autoTypeSong");
  nextSong = {...draft.data,audio:draft.audio,autoType,mode:autoType ? "manual" : $("songMode").value,lower:$("lower").checked,
    title:[$("artist").value.trim(),$("title").value.trim()].filter(Boolean).join(" — ") || "MP3",
    peaks:draft.peaks,offset:draft.offset || 0,
    rate:draft.audio.external ? 1 : Number($("rate").value)};
  setup.close();
};
function closeSetup() {
  stopFileRequest();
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
  scrubbing=false;
  $("lyricCue").hidden=false;
  const {audio,title,rate} = song;
  paintCover("liveCover",audio);
  audio.volume=preferences.trackVolume/100;
  audio.dock?.(true);
  $("timelineRow").hidden=$("correction").hidden=false;
  $("liveRate").hidden=!!audio.external;
  $("practice").hidden=!!audio.external;
  clearPractice();
  $("liveRate").value=String(rate);
  $("liveSeek").max=audio.duration;
  $("liveSeek").value=0;
  TrackView.draw($("gameWave"),song.peaks);
  shiftLyrics(0);
  if (audio.external) audio.offset=0;
  audio.currentTime = round.match ? Math.max(0,(performance.now()-round.match.start)/1000) : 0;
  audio.playbackRate = rate;
  setValue("trackName",audio.external ? audio.service+" · "+title : title);
  $("trackName").title = title;
  $("togglePause").hidden = $("pause").hidden = false;
  playTrack(audio);
  timer = requestAnimationFrame(tick);
}
function stopTrack(audio, next) {
  paintCover("liveCover",null);
  clearSongCursor();
  $("lyricCue").hidden=true;
  audio.dock?.(false);
  audio.pause();
  Visuals.stop();
  if (next !== undefined && audio !== next?.audio && audio !== draft?.audio &&
      audio !== sourceDrafts.get(!linkMode)?.draft?.audio) releaseAudio(audio);
  $("liveAutoType").hidden = $("togglePause").hidden = $("pause").hidden = $("jump").hidden = true;
  $("timelineRow").hidden=$("correction").hidden=$("liveRate").hidden=true;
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

$("liveAutoType").onclick=()=>{
  if (!round.song || round.match || finished) return;
  round.setAutoTyping(!round.autoTyping);
  syncAutoTyping();
  rebuildSong();
  refresh();
};

function followSong() {
  if (!round.song || finished || !round.catchUp()) return;
  rebuildSong();
}
function rebuildSong() {
  clearSongCursor();
  words.replaceChildren();
  addWords(round.index);
  current=words.firstElementChild;
  paintEntry();
  focusTyping();
}
$("followSong").onclick=followSong;

let markedWord;
function clearSongCursor() {
  markedWord?.classList.remove("songMark");
  markedWord=null;
  $("cueWord").classList.remove("songMark");
}
function moveSongCursor(cue,now,behind) {
  const {starts,ends}=round.song;
  const guide=!round.autoTyping && round.song.mode==="watch";
  if ((!guide && (!preferences.songCursor || !behind)) || cue>=starts.length || now<starts[cue]) return clearSongCursor();
  const offset=cue-Number(words.firstElementChild?.dataset.index);
  const target=words.children[offset];
  if (target!==markedWord) {
    clearSongCursor();
    markedWord=target;
    target?.classList.add("songMark");
  }
  const progress=Math.min(1,Math.max(0,(now-starts[cue])/(ends[cue]-starts[cue])));
  const x=(progress*100).toFixed(2)+"%";
  target?.style.setProperty("--song-x",x);
  // Keep the guide visible in the cue strip even several lines behind.
  $("cueWord").classList.add("songMark");
  $("cueWord").style.setProperty("--song-x",x);
}
function clearPractice() {
  if (round.song) round.loop=null;
  setValue("loopA","A · Начало");
  setValue("loopB","B · Конец");
  $("loopB").disabled=$("loopClear").hidden=true;
  $("liveSeek").parentElement.classList.remove("looping");
}
$("loopA").onclick=()=>{
  if (!round.song || finished || round.song.audio.external) return;
  clearPractice();
  round.loop={a:round.elapsed()};
  setValue("loopA","A "+clockText(round.loop.a/1000));
  $("loopB").disabled=$("loopClear").hidden=false;
  focusTyping();
};
$("loopB").onclick=()=>{
  if (!round.loop || finished) return;
  const {a}=round.loop,b=round.elapsed();
  if (b-a<1000) {setValue("loopB","Минимум 1 с");return focusTyping();}
  round.loop.b=b;
  const bar=$("liveSeek").parentElement;
  bar.style.setProperty("--loopStart",a/round.duration*100+"%");
  bar.style.setProperty("--loopEnd",b/round.duration*100+"%");
  bar.classList.add("looping");
  setValue("loopB","B "+clockText(b/1000));
  focusTyping();
};
$("loopClear").onclick=()=>{clearPractice();focusTyping();};
// A normal word boundary uses the same cut, pet and key effects as typing.
// Seeking over several words must not play a burst of missed keys.
function typeAlong(cue,now,audio) {
  const sound=!audio.paused && !audio.waiting && !audio.seeking && !scrubbing;
  if (cue!==round.index) {
    const cut=current && cue===round.index+1 && !!round.entry && sound;
    round.index=cue;
    round.entry="";
    if (cut) advanceWord("cut");
    else rebuildSong();
  }
  const prefix=round.autoPrefix(cue,now);
  if (!current || prefix===round.entry) return;
  const previous=round.entry.length;
  round.entry=prefix;
  paintEntry();
  if (sound && prefix.length>previous) {
    petTyping.tap(prefix.at(-1));
    Visuals.key(entryView.glyphs[prefix.length-1]);
  }
}

function updateTrack() {
  const {audio,starts} = round.song;
  if (round.loop?.b && round.elapsed()>=round.loop.b) {
    const ended=audio.ended;
    round.seek(round.loop.a/1000);
    rebuildSong();
    if(ended) playTrack(audio);
  }
  const position=round.elapsed();
  const now=position+round.offset;
  const cue=round.cue(position);
  const upcoming=now<starts[cue];
  const watch=!round.autoTyping && round.song.mode==="watch";
  if (round.autoTyping) typeAlong(cue,now,audio);
  else if (!upcoming && cue<round.words.length && (watch || round.song.mode==="follow")) {
    const old=round.index;
    const completed=round.exact;
    if (watch && cue<old) {
      round.index=cue;
      rebuildSong();
    } else if (cue>old && round.catchUp(cue)) {
      // Keep rows anchored during normal playback. Rebuilding the entire
      // passage for every word makes the cursor jump to the left margin.
      const target=words.children[cue-Number(words.firstElementChild?.dataset.index)];
      if (!target || !current) rebuildSong();
      else {
        const previous=current;
        previous.textContent=previous.dataset.text;
        previous.className="word"+(watch?"":completed?" sliced":" skipped");
        current=target;
        paintEntry();
        alignRows();
      }
    }
  }
  if (round.lastCue!==cue || round.upcoming!==upcoming) {
    round.lastCue=cue;
    round.upcoming=upcoming;
    setValue("cueLabel",upcoming ? "Дальше" : cue<round.words.length ? "Сейчас" : "Финал");
    setValue("cueWord",round.words[cue] || "");
    setValue("cueNext",round.words.slice(cue+1,cue+6).join("  "));
  }
  const behind=cue>round.index && cue<round.words.length;
  moveSongCursor(cue,now,behind);
  const allowFollow=behind && !round.autoTyping && !watch && round.song.mode!=="follow";
  if ($("followSong").hidden===allowFollow) $("followSong").hidden=!allowFollow;
  const paused = audio.paused;
  const wait = starts[round.index] - now;
  const label = paused ? "Продолжить" : "Пауза";
  if ($("pause").ariaLabel !== label) {
    // Embedded players acknowledge playback asynchronously, sometimes after
    // the initial animation frame has already stopped.
    Visuals.sync();
    $("pause").ariaLabel = label;
    $("pause").querySelector("path").setAttribute("d",paused ?
      "M3 1.5 14 8 3 14.5Z" : "M2 1h4v14H2zm8 0h4v14h-4z");
  }
  // Paint the lyric cursor every frame. Avoid invalidating the entire
  // waveform on every refresh of high-frequency displays.
  if (!scrubbing && (round.seekPaint===undefined || Math.abs(position-round.seekPaint)>=33 ||
      paused!==round.seekPaused || audio.ended && round.seekPaint!==position)) {
    round.seekPaint=position;
    round.seekPaused=paused;
    $("liveSeek").value=position/1000;
    TrackView.show($("liveSeek"),position/1000,audio.duration);
    setValue("songTime",clockText(position/1000)+" / "+clockText(audio.duration));
  }
  setValue("jump",round.index ? "Пропустить паузу" : "Пропустить вступление");
  const canJump=!round.loop?.b && wait>3500 && starts[round.index]-round.offset<round.duration;
  if ($("jump").hidden === !!canJump) $("jump").hidden=!canJump;
  const toggleLabel = $("togglePause").querySelector("span");
  if (toggleLabel.textContent !== label) toggleLabel.textContent = label;
  let message = "";
  if (scrubbing) message=round.assisted ? "Отпустите, чтобы продолжить с этого места." : "Отпустите, чтобы начать с этого места. Счёт начнётся заново.";
  else if (audio.error) message = audio.external ? "Плеер недоступен. Откройте «Музыка» и проверьте ссылку." : "Ошибка воспроизведения. Выберите другой MP3.";
  else if (audio.blocked && audio.service==="YouTube") message = "Нажмите ▶ в плеере YouTube, чтобы продолжить.";
  else if (audio.blocked) message = "Не удалось запустить трек. Проверьте плеер в меню «Музыка».";
  else if (audio.waiting) message = "Загружаем звук…";
  else if (paused) message = "Пауза · Enter для продолжения";
  else if (!round.target) message = "Все слова пройдены";
  else if (wait > 650) message = "До слова " + Math.ceil(wait / 1000) + " с";
  else if (round.autoTyping) message="Автопечать · без зачёта";
  else if (watch) message="Авто · только курсор";
  else if (round.assisted) message="Тренировка без зачёта · начните трек заново для записи результата";
  else if (preferences.hints && (round.match || !preferences.auto) && !round.index) message = "Пробел — "+Arsenal.selected().hint;
  setValue("notice",message);
  if (!current) return;
  current.classList.toggle("waiting", wait > 650);

}

function shiftLyrics(ms) {
  const song=round.song;
  if (!song || finished) return;
  song.offset=Math.min(30000,Math.max(-30000,round.offset+ms));
  if (draft?.audio===song.audio) draft.offset=song.offset;
  const amount=(song.offset/1000).toFixed(1).replace(".",",");
  setValue("shift","Текст "+(song.offset>0 ? "+" : "")+amount+" с");
  focusTyping();
}
$("lag").onclick=()=>shiftLyrics(-100);
$("lead").onclick=()=>shiftLyrics(100);
$("shift").onclick=()=>shiftLyrics(-round.offset);

for (const id of ["liveSeek","seekTrack"]) {
  const slider=$(id);
  slider.onpointermove=e=>{
    const rect=slider.getBoundingClientRect();
    const part=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
    const at=part*Number(slider.max);
    const data=id==="liveSeek" ? round.song : draft?.data;
    const offset=id==="liveSeek" ? round.offset : draft?.offset || 0;
    const i=data?.ends.findIndex(t=>t>at*1000+offset);
    const word=data?.words[i] || "";
    slider.parentElement.style.setProperty("--at",part*100+"%");
    slider.parentElement.dataset.hint=clockText(at)+(word ? " · "+word.slice(0,16) : "");
  };
}
let scrubbing=false;
$("liveSeek").oninput=e=>{
  if (!round.song || finished) return;
  scrubbing=true;
  const at=e.target.valueAsNumber,duration=round.duration/1000;
  TrackView.show(e.target,at,duration);
  setValue("songTime",clockText(at)+" / "+clockText(duration));
};
$("liveSeek").onchange=e=>{
  scrubbing=false;
  if (!round.song || finished) return;
  clearPractice();
  round.seek(e.target.valueAsNumber);
  round.seekPaint=undefined;
  rebuildSong();
  refresh();
};
$("liveSeek").onpointercancel=()=>{scrubbing=false;};
window.addEventListener("resize",()=>{
  if (setup.open) TrackView.updatePreview();
  if (round.song && !finished) TrackView.draw($("gameWave"),round.song.peaks);
});
$("jump").onclick = () => {
  clearPractice();
  round.seek((round.song.starts[round.index]-round.offset-1000)/1000,true);
  focusTyping();
};
$("pause").onclick = $("togglePause").onclick = toggleTrack;
$("leave").onclick = () => reset();
$("replay").onclick = restart;
document.addEventListener("visibilitychange", () => {
  if (document.hidden && draft?.audio?.service==="YouTube" && draft.audio!==round.song?.audio) draft.audio.pause();
  if (document.hidden && !round.match && round.song && (!round.song.audio.external || round.song.audio.service==="YouTube")) {
    resumeTrack = false;
    round.song.audio.pause();
  }
});

"use strict";

const setup = $("songSetup");
const editor = $("lyrics");
const monitor = new Audio();
monitor.preload = "none";
let draft, nextSong, request, resumeTrack = false;
let recognizing = false,voiceJob;
let revision = 0;
let linkMode = false, openedLink, linkVersion = 0;
const sourceDrafts = new Map();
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
  if (message !== undefined) setValue("lyricStatus", message);
  $("markTools").hidden = $("markLine").hidden = linkMode || !draft?.ready;
  setup.classList.toggle("loaded",!!draft?.ready);
  if (!draft?.ready || linkMode) $("monitorCue").replaceChildren();
  $("recognize").disabled = !draft?.ready || $("vocalLanguage").value === "off";
  if (!recognizing) setValue("recognize",editor.value.trim() ? "Сверить с вокалом" : "Распознать вокал");
  if (!recognizing && draft?.audio?.error) $("recognize").disabled=true;
  const ready = draft?.ready && !!draft.audio.external === linkMode &&
    (!linkMode || draft.href===openedLink?.href);
  $("searchLyrics").disabled = !ready || !$("title").value.trim();
  $("startSong").disabled = true;
  setValue("startSong","Играть");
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
    $("startSong").disabled = false;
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

function applyTiming(reference,source,threshold) {
  const original=Lyrics.parse(editor.value,draft.audio.duration*1000,{
    lower:$("lower").checked,strip:$("strip").checked
  });
  const times=SongSearch.align(original,reference,threshold);
  if (!times) return false;
  draft.aligned={text:editor.value,times,source,threshold,reference};
  preview((draft.geniusText===editor.value ? "Genius" : "Текст")+" · метки "+source+
    " · совпало "+Math.round(times.coverage*100)+"% слов");
  return true;
}

function unfiltered(clip) {
  const left=clip.getChannelData(0);
  if (clip.numberOfChannels<2) return VoiceFilter.wav(left);
  const right=clip.getChannelData(1);
  return VoiceFilter.wav(left.map((sample,i)=>(sample+right[i])/2));
}

async function prepareVocal(bytes,version,item=null) {
  // Whisper can hallucinate short phrases even on completely silent MP3s.
  const clip = item ? await TrackView.decode(item) :
    await new OfflineAudioContext(1,1,16000).decodeAudioData(bytes.slice().buffer);
  let audible=false;
  for (let c=0;c<clip.numberOfChannels && !audible;c++) {
    const channel = clip.getChannelData(c);
    audible=channel.some(sample=>Math.abs(sample)>.001);
  }
  if (!audible || version!==revision) return null;
  if (!$("cleanVoice").checked) return unfiltered(clip);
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

function canAnalyze() {
  return draft?.ready && window.vocal && $("vocalLanguage").value!=="off" &&
    (draft.file || (draft.audio.external && window.vocal.playerAudio));
}

async function prepareLink(item,version,signal) {
  const audio=item.audio;
  audio.pause();
  if (audio.service==="MP3") {
    setValue("lyricStatus","Читаем MP3 по ссылке…");
    const bytes=await window.vocal.directMP3(item.href);
    signal.throwIfAborted();
    if (bytes?.length) {
      try { return await prepareVocal(bytes,version); }
      catch { signal.throwIfAborted(); }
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
  if (!samples.some(v=>Math.abs(v)>.001)) return null;
  $("voiceProgress").removeAttribute("value");
  const mono=$("cleanVoice").checked ? await VoiceFilter.isolate(samples,null,n=>{
    if (signal.aborted) return false;
    setValue("lyricStatus","Приглушаем аккомпанемент · "+n+"%");
    return true;
  }) : samples;
  signal.throwIfAborted();
  setValue("lyricStatus","Распознаём вокал на компьютере…");
  return VoiceFilter.wav(mono);
}

async function recognizeVocal(align=false) {
  cancelSearch();
  const version = revision;
  const chosen = $("vocalLanguage").value;
  if (!canAnalyze()) return;
  const item=draft;
  const {file}=item;
  const language=chosen==="auto" && align ? SongSearch.languageHint(item.data.words.join(" ")) : chosen;
  const key=language+"-"+$("cleanVoice").checked;
  // Reuse a transcription only for this exact open track and analysis configuration.
  const cached=item.transcript;
  if (align && cached && (cached.key===key || (chosen==="auto" && cached.key==="auto-"+$("cleanVoice").checked))) {
    if (applyTiming(cached.heard,"Whisper",.35)) return;
    if (cached.key===key && cached.checkedText===editor.value) return preview("Мало совпадений. Проверьте текст или смените язык и фильтр.");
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
    const prepared=file ? await prepareVocal(null,version,item) :
      await prepareLink(draft,version,job.signal);
    if (version !== revision) return;
    if (!prepared) return preview(file ? "В записи тишина. Выберите другой MP3 или вставьте текст." :
      "Плеер не передал слышимый звук. Используйте MP3 или метки LRC.");
    const candidates=[];
    const original=align && Lyrics.parse(editor.value,item.audio.duration*1000,{
      lower:$("lower").checked,strip:$("strip").checked
    });
    async function listen(bytes,lang) {
      const value=await window.vocal.recognize(bytes,lang);
      if (version!==revision || !value) return;
      const heard=Lyrics.parse(value,item.audio.duration*1000,{strip:true,lower:true});
      if(!heard.words.length) return;
      const times=align && SongSearch.align(original,heard,.35);
      const quality=SongSearch.voiceQuality(heard.words,lang);
      candidates.push({value,heard,times,quality});
    }
    await listen(prepared,language);
    if(version!==revision) return;
    const first=candidates[0];
    const hint=chosen==="auto" && !align ? SongSearch.languageHint($("title").value) : "auto";
    const uncertain=align ? !(first?.times?.coverage>=.72) : !first || first.quality<.45;
    // Keep both candidates so a worse second decode can never replace a good one.
    if (uncertain && ((file && $("cleanVoice").checked) || (align && chosen==="auto" && language!=="auto"))) {
      $("voiceProgress").removeAttribute("value");
      try {
        if (file && $("cleanVoice").checked) {
          preview("Сравниваем с оригиналом без фильтра…");
          const clip=await TrackView.decode(item);
          if(revision!==version) return;
          await listen(unfiltered(clip),hint==="auto" ? language : hint);
        } else {
          preview("Проверяем автоопределение языка…");
          await listen(prepared,"auto");
        }
      } catch(e) { if (!first) throw e; }
      if (revision!==version) return;
    }
    candidates.sort((a,b)=>(b.times?.coverage || 0)-(a.times?.coverage || 0) || b.quality-a.quality);
    const best=candidates[0];
    if (!best) return preview("Вокал не удалось разобрать. Выберите язык или вставьте текст.");
    item.transcript={key,heard:best.heard,checkedText:align ? editor.value : null};
    if (align) {
      if (best.times && applyTiming(best.heard,"Whisper",.35)) return;
      return preview("Мало совпадений с вокалом. Сохранили исходный текст и метки.");
    }
    loadText(best.value,"Whisper · "+(best.quality<.45 ? "Возможно, слышен аккомпанемент. Проверьте язык и текст." :
      "Проверьте слова и время перед игрой."));
  } catch (error) {
    if (version === revision) preview(file ? "Распознавание недоступно. Вставьте текст или откройте субтитры." :
      (/^[А-ЯЁ]/.test(error.message) ? error.message : "Нет доступа к звуку плеера. Попробуйте MP3 или метки LRC."));
  } finally {
    if (file) item.decode=null;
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

async function selectTrack(file) {
  if (linkMode) setSource(false);
  if (!file?.size) return preview("Этот файл пуст. Выберите другой MP3.");
  cancelSearch();
  monitor.pause();
  monitor.removeAttribute("src");
  monitor.load();
  if (draft && draft.audio !== round.song?.audio) releaseAudio(draft.audio);
  const audio = new Audio();
  audio.volume=preferences.trackVolume/100;
  audio.preload = "metadata";
  const item = draft = {audio,file,ready:false};
  const version = revision;
  $("chooseTrack").querySelector("span").textContent = file.name;
  setValue("trackLength","");
  const names=SongSearch.fileInfo(file.name);
  $("artist").value=names.artist;
  $("title").value=names.title;
  editor.value = "";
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
    monitor.src = audio.src;
    void TrackView.overview(item);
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
  if (trackLink($("trackURL").value)) loadDelay=setTimeout(loadLink,500);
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
    if ($("lookup").checked) searchLyrics();
    else preview("Вставьте текст или откройте субтитры.");
  },message=>{
    if (version!==linkVersion || draft!==placeholder) return;
    setValue("linkHelp",message);
    if (placeholder.audio?.error) {
      placeholder.ready=false;
      cancelSearch();
    }
    if (!placeholder.ready) preview("");
  });
  placeholder.audio.volume=preferences.trackVolume/100;
  if (["VK Музыка","Яндекс Музыка"].includes(link.service) && window.streamView)
    setValue("linkHelp",link.service+" · Если нужно, запустите трек в плеере ниже. Игра дождётся данных о времени.");
}
$("music").onclick = () => {
  showDialog("songSetup");
  TrackView.updatePreview();
  draft?.audio.dock?.(false);
  draft?.audio.place?.();
  if (linkMode && draft && !draft.ready) loadLink();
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
  preview(linkMode ? "Нажмите «Сверить с вокалом» или откройте LRC с готовыми метками." :
    "Выберите строку и нажмите «Метка строки», когда она зазвучит.");
};
let previewFrame;
function followPreview() {
  cancelAnimationFrame(previewFrame);
  if (!setup.open || linkMode || !draft?.ready) return;
  TrackView.updatePreview();
  if (!monitor.paused) previewFrame=requestAnimationFrame(followPreview);
}
monitor.ontimeupdate=TrackView.updatePreview;
for (const [id,delta] of [["backPreview",-5],["nextPreview",5]]) {
  $(id).onclick=()=>{
    if (!draft?.ready || linkMode) return;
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
$("startSong").onclick = () => {
  cancelSearch();
  nextSong = {...draft.data,audio:draft.audio,lower:$("lower").checked,
    title:[$("artist").value.trim(),$("title").value.trim()].filter(Boolean).join(" — ") || "MP3",
    peaks:draft.peaks,offset:draft.offset || 0,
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
  scrubbing=false;
  $("lyricCue").hidden=false;
  const {audio,title,rate} = song;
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
  audio.currentTime = 0;
  audio.playbackRate = rate;
  setValue("trackName",audio.external ? audio.service+" · "+title : title);
  $("trackName").title = title;
  $("togglePause").hidden = $("pause").hidden = false;
  playTrack(audio);
  timer = requestAnimationFrame(tick);
}
function stopTrack(audio, next) {
  clearSongCursor();
  $("lyricCue").hidden=true;
  audio.dock?.(false);
  audio.pause();
  Visuals.stop();
  if (next !== undefined && audio !== next?.audio && audio !== draft?.audio &&
      audio !== sourceDrafts.get(!linkMode)?.draft?.audio) releaseAudio(audio);
  $("togglePause").hidden = $("pause").hidden = $("jump").hidden = true;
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
  if (!preferences.songCursor || !behind || now<starts[cue]) return clearSongCursor();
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
function updateTrack() {
  const {audio,starts,ends} = round.song;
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
  if (round.lastCue!==cue || round.upcoming!==upcoming) {
    round.lastCue=cue;
    round.upcoming=upcoming;
    setValue("cueLabel",upcoming ? "Дальше" : cue<round.words.length ? "Сейчас" : "Финал");
    setValue("cueWord",round.words[cue] || "");
    setValue("cueNext",round.words.slice(cue+1,cue+6).join("  "));
  }
  const behind=cue>round.index && cue<round.words.length;
  moveSongCursor(cue,now,behind);
  if ($("followSong").hidden===behind) $("followSong").hidden=!behind;
  const paused = audio.paused;
  const wait = starts[round.index] - now;
  const label = paused ? "Продолжить" : "Пауза";
  if ($("pause").ariaLabel !== label) {
    $("pause").ariaLabel = label;
    $("pause").querySelector("path").setAttribute("d",paused ?
      "M3 1.5 14 8 3 14.5Z" : "M2 1h4v14H2zm8 0h4v14h-4z");
  }
  if (!scrubbing) {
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
  if (scrubbing) message="Отпустите, чтобы начать с этого места. Счёт начнётся заново.";
  else if (audio.error) message = audio.external ? "Плеер недоступен. Откройте «Музыка» и проверьте ссылку." : "Ошибка воспроизведения. Выберите другой MP3.";
  else if (audio.blocked) message = "Не удалось запустить трек. Проверьте плеер в меню «Музыка».";
  else if (audio.waiting) message = "Загружаем звук…";
  else if (paused) message = "Пауза · Enter для продолжения";
  else if (!round.target) message = "Все слова пройдены";
  else if (wait > 650) message = "До слова " + Math.ceil(wait / 1000) + " с";
  else if (preferences.hints && !preferences.auto && !round.index) message = "Пробел — "+Arsenal.selected().hint;
  setValue("notice",message);
  if (!current) return;
  current.classList.toggle("waiting", wait > 650);
  const span = ends[round.index] - starts[round.index];
  current.style.setProperty("--beat", Math.min(1, Math.max(0,1 + wait / span)));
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
  if (document.hidden && round.song && !round.song.audio.external) {
    resumeTrack = false;
    round.song.audio.pause();
  }
});

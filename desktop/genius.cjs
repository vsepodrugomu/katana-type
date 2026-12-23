"use strict";

const {clean}=require("../song-search.js");
const {setTimeout:wait}=require("node:timers/promises");

function songURL(href) {
  try {
    const url=new URL(href);
    if (!/^https:\/\/(www\.)?genius\.com$/.test(url.origin) || url.username || url.password ||
        !/^\/[^/]+-lyrics\/?$/i.test(url.pathname)) return null;
    return url.origin+url.pathname;
  } catch { return null; }
}

function chooseSong(cards,title,artist) {
  const key=s=>clean(s).normalize("NFKC").toLowerCase().replace(/ё/g,"е").replace(/[^\p{L}\p{N}]+/gu,"");
  function matches(value,query) {
    if (!query) return false;
    if (key(value)===query) return true;
    // Russian results frequently include a second title in Latin script.
    const pair=value.match(/^(.+?)\s+\(([^()]+)\)$/);
    return !!pair && /[а-яё]/i.test(pair[1])!==/[а-яё]/i.test(pair[2]) &&
      !/remix|live|cover|demo|version|acoustic|ремикс|версия/i.test(pair[2]) &&
      (key(pair[1])===query || key(pair[2])===query);
  }
  const name=key(title),who=key(artist);
  const urls=new Set();
  for (const [href,song,singer] of cards) {
    const url=songURL(href);
    if (url && matches(song,name) && matches(singer,who)) urls.add(url);
  }
  return urls.size===1 ? [...urls][0] : null;
}

// Runs in a separate JS world. Only collect text and plain search metadata.
function inspectPage() {
  if (document.readyState==="loading") return null;
  if (location.pathname.startsWith("/search")) {
    return {cards:Array.from(document.querySelectorAll('a[href*="-lyrics"]')).slice(0,60).map(a=>{
      const [song="",singer=""]=a.innerText.split("\n").map(v=>v.trim()).filter(Boolean);
      return [a.href.slice(0,2048),song.slice(0,350),singer.slice(0,350)];
    })};
  }
  const parts=[];
  for (const section of document.querySelectorAll('[data-lyrics-container="true"]')) {
    const copy=section.cloneNode(true);
    for (const el of copy.querySelectorAll('script,style,button,svg,noscript,[hidden],[aria-hidden="true"],[data-exclude-from-selection="true"]')) el.remove();
    for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
    parts.push(copy.textContent);
  }
  const value=parts.join("\n").replace(/[\u200b-\u200f\ufeff]/g,"")
    .split(/\r?\n/).map(s=>s.trim()).filter(s=>s && !/^\[[^\]]+\]$/.test(s)).join("\n");
  if (value.length<=150000 && /\p{L}/u.test(value)) return {value};
  return null;
}

async function readSong(wc,{title,artist,interactive},active) {
  const query=[clean(artist),clean(title)].filter(Boolean).join(" ");
  const deadline=Date.now()+14000;
  let failed=false,opened=false,previous="",firstResults=0;
  function navigate(url) {
    wc.loadURL(url).catch(error=>{ if (error.code!=="ERR_ABORTED") failed=true; });
  }
  navigate("https://genius.com/search?"+new URLSearchParams({q:query}));
  while (active() && !failed && (interactive || Date.now()<deadline)) {
    await wait(350);
    if (!active()) return "";
    const url=wc.getURL();
    if (!/^https:\/\/(www\.)?genius\.com\//i.test(url)) continue;
    const inspection=wc.executeJavaScriptInIsolatedWorld(32,[{code:"("+inspectPage.toString()+")()"}])
      .catch(()=>null);
    const data=await Promise.race([inspection,wait(1000,null)]);
    if (!active() || url!==wc.getURL()) continue;
    if (data?.cards && !opened) {
      if (data.cards.length && !firstResults) firstResults=Date.now();
      const match=chooseSong(data.cards,title,artist);
      if (match) {
        opened=true;
        navigate(match);
      } else if (!interactive && firstResults && Date.now()-firstResults>1600) return "";
    } else if (data?.value && songURL(url)) {
      // Wait for dynamically inserted verses to finish rendering.
      if (previous===data.value) return previous;
      previous=data.value;
    }
  }
  return "";
}

module.exports={readSong,chooseSong,songURL};

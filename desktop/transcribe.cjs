"use strict";

const path = require("node:path");
const {spawn} = require("node:child_process");
const os = require("node:os");

function format(ms) {
  return "[" + String(Math.floor(ms / 60000)).padStart(2,"0") + ":" +
    (ms % 60000 / 1000).toFixed(3).padStart(6,"0") + "]";
}

// Whisper can include a pause in the first or last token of a phrase.
// Only trim sustained quiet edges in the game's own mono 16 kHz PCM copy.
// No timing is inferred from silence, a click or a continuous backing track.
function tighten(words,bytes,leadMs) {
  if (!bytes || bytes.length<364) return;
  const pcm=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (pcm.getUint32(0)!==0x52494646 || pcm.getUint32(36)!==0x64617461 ||
      pcm.getUint16(20,true)!==1 || pcm.getUint16(22,true)!==1 ||
      pcm.getUint32(24,true)!==16000 || pcm.getUint16(34,true)!==16) return;
  const energy=new Float32Array(Math.floor((bytes.length-44)/320));
  for (let frame=0,p=44; frame<energy.length; frame++) {
    let sum=0;
    for (let n=0;n<160;n++,p+=2) {
      const sample=pcm.getInt16(p,true);
      sum+=sample*sample;
    }
    energy[frame]=sum/160;
  }
  for (const word of words) {
    const lo=Math.max(0,Math.ceil((word.start-leadMs)/10));
    const hi=Math.min(energy.length,Math.floor((word.end-leadMs)/10));
    if (hi-lo<26) continue;
    let peak=0;
    for(let i=lo;i<hi;i++) peak=Math.max(peak,energy[i]);
    const floor=Math.max(90*90,peak*.0025);
    let first=-1,last=-1,run=0;
    for(let i=lo;i<hi;i++) {
      run=energy[i]>floor ? run+1 : 0;
      if (run<4) continue;
      if (first<0) first=i-3;
      last=i+1;
    }
    if (first<0 || last-first<8) continue;
    if (first-lo>=14) word.start=leadMs+first*10-30;
    if (hi-last>=14) word.end=leadMs+last*10+40;
  }
}

function toLyrics(output,leadMs=0,bytes=null) {
  const pattern = /^\[(\d+):(\d+):(\d+\.\d+) --> (\d+):(\d+):(\d+\.\d+)\]\s*(.+)$/;
  const time = (m,i) => leadMs+Math.round((Number(m[i])*3600 + Number(m[i+1])*60 + Number(m[i+2]))*1000);
  const words = [];
  for (const line of output.split(/\r?\n/)) {
    const m = pattern.exec(line);
    if (!m) continue;
    const value = m[7].replace(/\[[^\]]+\]|\([^)]*(?:музык|music|applause)[^)]*\)/gi,"").trim();
    if (!value) continue;
    const start = time(m,1), end = time(m,4);
    const prev = words.at(-1);
    if (!/[\p{L}\p{N}]/u.test(value)) {
      if (prev && /^[\p{P}]+$/u.test(value)) prev.value += value;
    } else if (prev && start-prev.end<=120 && /^[’'](?:m|d|s|ve|re|ll|t)$/i.test(value) &&
               /[a-z]$/i.test(prev.value)) {
      prev.value+=value;
      prev.end=Math.max(prev.end,end);
    } else if (prev && start <= prev.start) {
      prev.value += " " + value;
      prev.end = Math.max(prev.end,end);
    } else words.push({start,end,value});
  }
  tighten(words,bytes,leadMs);
  const lines = [];
  for (const [i,word] of words.entries()) {
    lines.push(format(word.start) + " " + word.value);
    const next = words[i+1];
    if (word.end > word.start && (!next || next.start - word.end >= 120))
      lines.push(format(word.end));
  }
  return lines.join("\n");
}

// The renderer can only supply audio bytes and a language. No filesystem
// paths or command-line options are accepted across the sandbox boundary.
function recognize(dir, bytes, lang, progress, fast=false, leadMs=0) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 128*1024*1024 ||
      !Number.isSafeInteger(leadMs) || leadMs<0 || leadMs>1800000 || !["ru","en","auto"].includes(lang)) throw new TypeError("Invalid voice input");
  const threads = String(Math.max(1,Math.min(8,os.availableParallelism()-1)));
  const child = spawn(path.join(dir,process.platform==="win32" ? "whisper-cli.exe" : "whisper-cli"), [
    "-m","ggml-small-q5_1.bin","-l",lang,"-t",threads,"-ml","1","-sow","-sns",
    ...(fast===true ? ["-bs","1","-bo","1"] : []),
    "-pp","-of","transcript","-f","-"
  ],{cwd:dir,windowsHide:true,stdio:["pipe","pipe","pipe"]});
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    output += chunk;
    if (output.length > 2000000) child.kill();
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", chunk => {
    const p = chunk.match(/progress\s*=\s*(\d+)%/);
    if (p) progress(Number(p[1]));
  });
  const result = new Promise((resolve,reject) => {
    child.once("error",reject);
    child.once("close",code => {
      if (code !== 0) reject(new Error("Voice engine exited: " + code));
      else resolve(toLyrics(output,leadMs,bytes));
    });
    child.stdin.on("error",err => {
      if (err.code !== "EPIPE") reject(err);
    });
    child.stdin.end(bytes);
  });
  return {result, cancel:()=>child.kill()};
}

module.exports = {recognize,toLyrics};

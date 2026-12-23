"use strict";

const {spawn} = require("node:child_process");
const {once} = require("node:events");
const assert = require("node:assert/strict");
const path = require("node:path");

async function smoke() {
  const exe = path.resolve(process.argv[2] || "dist/KatanaType.exe");
  const args = process.argv.slice(3).concat("--self-test");
  const child = spawn(exe,args,{windowsHide:true,stdio:"inherit"});
  const [exit] = await once(child,"exit");
  assert.equal(exit,0);
  console.log("Desktop, dictionaries, scoring, leaderboard, local transcription and MP3 playback passed.");
}

smoke().catch(error=>{console.error(error);process.exitCode=1;});

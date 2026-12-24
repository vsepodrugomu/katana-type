"use strict";
const path=require("node:path");
const fs=require("node:fs");
const crypto=require("node:crypto");
const {version,releaseNotes}=require("../package.json");
const dir=path.resolve(process.argv[2] || "dist");
const file=path.join(dir,"KatanaType.exe");
const hash=crypto.createHash("sha256");
fs.createReadStream(file).on("data",chunk=>hash.update(chunk)).on("end",()=>{
  const manifest={version,size:fs.statSync(file).size,sha256:hash.digest("hex"),notes:releaseNotes};
  const json=JSON.stringify(manifest,null,2)+"\n";
  if (!Array.isArray(releaseNotes) || !releaseNotes.length || releaseNotes.length>8 ||
      releaseNotes.some(n=>typeof n!=="string" || !n.trim() || n.length>240) ||
      Buffer.byteLength(json)>4096) throw new Error("Check release notes and update.json size");
  fs.writeFileSync(path.join(dir,"update.json"),json);
  console.log(manifest);
});

"use strict";
const path=require("node:path");
const fs=require("node:fs");
const crypto=require("node:crypto");
const {version}=require("../package.json");
const dir=path.resolve(process.argv[2] || "dist");
const file=path.join(dir,"KatanaType.exe");
const hash=crypto.createHash("sha256");
fs.createReadStream(file).on("data",chunk=>hash.update(chunk)).on("end",()=>{
  const manifest={version,size:fs.statSync(file).size,sha256:hash.digest("hex")};
  fs.writeFileSync(path.join(dir,"update.json"),JSON.stringify(manifest,null,2)+"\n");
  console.log(manifest);
});

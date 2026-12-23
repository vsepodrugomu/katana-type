"use strict";
const path = require("node:path");
const fs = require("node:fs");
const {execFileSync} = require("node:child_process");
const home = process.env.SystemRoot;
const net = path.join(home,"Microsoft.NET/Framework64/v4.0.30319");
const metadata = path.join(home,"System32/WinMetadata");
fs.mkdirSync("build-cache/runtime",{recursive:true});
execFileSync(path.join(net,"csc.exe"), [
  "/nologo","/utf8output","/optimize+","/out:"+path.resolve("build-cache/runtime/MediaSession.exe"),
  ...["System.Runtime.dll","System.Runtime.WindowsRuntime.dll","System.Web.Extensions.dll"]
    .map(name=>"/reference:"+path.join(net,name)),
  ...["Windows.Foundation.winmd","Windows.Media.winmd"].map(name=>"/reference:"+path.join(metadata,name)),
  path.resolve("desktop/MediaSession.cs")
],{stdio:"inherit",windowsHide:true});

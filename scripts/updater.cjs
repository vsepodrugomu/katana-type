"use strict";
const {execFileSync}=require("node:child_process");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
execFileSync(path.join(root,"build-cache/llvm-mingw-20251216-ucrt-x86_64/bin/clang.exe"),[
  "-O2","-Wall","-Wextra","-Werror","-municode","-static","-s","desktop/apply-update.c",
  "-o","build-cache/runtime/KatanaApply.exe","-lbcrypt","-luser32"
],{cwd:root,windowsHide:true,stdio:"inherit"});

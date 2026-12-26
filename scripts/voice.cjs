"use strict";

// Rebuild the desktop speech runtime from source. Nothing is fetched at play time.
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const mac=process.platform==="darwin";
if (!mac && (process.platform !== "win32" || process.arch !== "x64")) throw new Error("Run on macOS or Windows x64");
const cache = path.resolve(__dirname,"../build-cache");
fs.mkdirSync(path.join(cache,"runtime"),{recursive:true});
process.chdir(cache);
const run = (tool,...args) => execFileSync(tool,args,{stdio:"inherit",windowsHide:true});
function fetchFile(file,url,hash) {
  function valid() {
    return fs.existsSync(file) && crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") === hash;
  }
  if (valid()) return;
  run(mac?"curl":"curl.exe","-fL","--retry","2","-o",file,url);
  if (!valid()) throw new Error("Checksum mismatch: "+file);
}
function extract(file,url,hash) {
  fetchFile(file,url,hash);
  const marker = file+".extracted";
  if (fs.existsSync(marker) && fs.readFileSync(marker,"utf8") === hash) return;
  run(mac?"tar":"tar.exe","-xf",file);
  fs.writeFileSync(marker,hash);
}

// Offline vocal separation. Bundle only the CPU WASM backend and the
// vocals model, never a remote URL or an install-time native addon.
fs.mkdirSync("separator",{recursive:true});
fetchFile("separator/model.onnx",
  "https://huggingface.co/MixDirective/open-unmix-umxhq-vocals-onnx/resolve/e06097d3193a4c3168b5ddd2a479a680b1176c16/model.onnx",
  "f27742bb52b24cb039614dc76d0764e279df3eb2a9d6daa82c6daee3369ec747");
fetchFile("ort131.tgz",
  "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.23.2.tgz",
  "0b8707d7efab9a2bea63564d66cad79e897cfd0bd627e5ae000488ffc1c45c7d");
run(mac?"tar":"tar.exe","-xf","ort131.tgz","-C","separator","--strip-components=2",
  "package/dist/ort-wasm-simd-threaded.mjs","package/dist/ort.wasm.min.mjs","package/dist/ort-wasm-simd-threaded.wasm");
fetchFile("ort-notices.txt",
  "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.23.2/ThirdPartyNotices.txt",
  "e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc");
if (process.argv.includes("--separator-only")) process.exit(0);

fetchFile("runtime/ggml-small-q5_1.bin",
  "https://huggingface.co/ggerganov/whisper.cpp/resolve/98aa99a0a9db05ae2342309f5096248665f7cba3/ggml-small-q5_1.bin",
  "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb");
extract("source.zip",
  "https://codeload.github.com/ggml-org/whisper.cpp/zip/refs/tags/v1.9.6",
  "b30a7eb598a85356d85ef31e1116b2dd22edeeb45393262cc2ee40ba64745011");

if (mac) {
  const arch=process.arch==="arm64" ? "arm64" : "x86_64";
  const build="voice-"+arch;
  run("cmake","-S","whisper.cpp-1.9.6","-B",build,"-DCMAKE_BUILD_TYPE=Release",
    "-DCMAKE_OSX_ARCHITECTURES="+arch,"-DCMAKE_OSX_DEPLOYMENT_TARGET=12.0",
    "-DBUILD_SHARED_LIBS=OFF","-DGGML_NATIVE=OFF","-DGGML_OPENMP=OFF","-DGGML_METAL=OFF",
    "-DWHISPER_BUILD_TESTS=OFF","-DWHISPER_BUILD_SERVER=OFF");
  run("cmake","--build",build,"--target","whisper-cli","-j","3");
  fs.copyFileSync(build+"/bin/whisper-cli","runtime/whisper-cli");
  fs.chmodSync("runtime/whisper-cli",0o755);
  return;
}

extract("cmake.zip",
  "https://github.com/Kitware/CMake/releases/download/v4.2.3/cmake-4.2.3-windows-x86_64.zip",
  "eb4ebf5155dbb05436d675706b2a08189430df58904257ae5e91bcba4c86933c");
extract("llvm.zip",
  "https://github.com/mstorsjo/llvm-mingw/releases/download/20251216/llvm-mingw-20251216-ucrt-x86_64.zip",
  "2d96a4b758f7f8deaec5065833fe025aa53cfc5f704d0524002510984da0ccf4");
extract("ninja.zip",
  "https://github.com/ninja-build/ninja/releases/download/v1.13.2/ninja-win.zip",
  "07fc8261b42b20e71d1720b39068c2e14ffcee6396b76fb7a795fb460b78dc65");
process.env.PATH = [
  path.join(cache,"cmake-4.2.3-windows-x86_64/bin"),
  path.join(cache,"llvm-mingw-20251216-ucrt-x86_64/bin"),
  cache, process.env.PATH
].join(path.delimiter);
run("cmake.exe","-G","Ninja","-S","whisper.cpp-1.9.6","-B","static-voice",
  "-DCMAKE_BUILD_TYPE=Release","-DCMAKE_C_COMPILER=clang","-DCMAKE_CXX_COMPILER=clang++",
  "-DBUILD_SHARED_LIBS=OFF","-DGGML_NATIVE=OFF","-DGGML_OPENMP=OFF","-DWHISPER_BUILD_TESTS=OFF",
  "-DWHISPER_BUILD_SERVER=OFF","-DCMAKE_EXE_LINKER_FLAGS=-static -s");
run("cmake.exe","--build","static-voice","--target","whisper-cli","-j","8");
fs.copyFileSync("static-voice/bin/whisper-cli.exe","runtime/whisper-cli.exe");

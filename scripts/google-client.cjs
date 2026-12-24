"use strict";

// Optional local build step. Do not copy arbitrary fields or user tokens into the EXE.
const fs=require("node:fs");
const path=require("node:path");
const {clientConfig}=require("../desktop/google.cjs");
const input=process.argv[2];
const target=path.resolve(__dirname,"../desktop/google-client.json");
try {
  if (!input || path.resolve(input)===target || fs.statSync(input).size>32768) throw Error();
  const installed=clientConfig(JSON.parse(fs.readFileSync(input,"utf8")));
  fs.writeFileSync(target,JSON.stringify({installed})+"\n",{flag:"wx",mode:0o600});
  console.log("Готово. Следующая сборка EXE будет использовать этот OAuth-клиент Desktop app.");
} catch (error) {
  console.error(error.code==="EEXIST" ? "desktop/google-client.json уже существует. Проверьте прежний файл перед заменой." :
    "Укажите путь к JSON клиента Google Desktop app. Настройки не изменены.");
  process.exitCode=1;
}

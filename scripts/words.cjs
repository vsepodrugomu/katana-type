// Rebuild the offline lists from the pinned dictionary packages.
const fs = require("node:fs");
const path = require("node:path");
const basic = require("../vocabulary.js");
const root = path.join(__dirname, "..");
const read = (lang, file) => fs.readFileSync(path.join(root,"node_modules","dictionary-"+lang,file),"utf8").replace(/\r/g,"");
const rows = lang => read(lang, "index.dic").trim().split("\n").slice(1).map(line => line.split("/"));
const pools = {ru:new Map(),en:new Map()};
function add(lang,word) {
  const key = word.replaceAll("ё","е");
  if (!pools[lang].has(key) || word.includes("ё")) pools[lang].set(key, word);
}
// Keep lower-case lexical entries and prefer explicit ё over its duplicate.
for (const [word,flags] of rows("ru")) {
  if (!flags || !/^[а-яё]{3,12}$/.test(word)) continue;
  if (/(вши[йе](ся)?|щая|щий(ся)?|емый|нный)$/.test(word)) continue;
  if (/(хуй|хуё|хуя|пизд|бляд|ебать|ебал|ёбан|уёб|говн|муд[ао]|залуп|шлюх|сука|сучк|жоп|порн|пидор|педоф|трахать|дерьм|дроч|секс|минет|нахер|срать)/.test(word)) continue;
  add("ru",word);
}
// Only apply the dictionary's own inflection rules for plurals, past and -ing.
const rules = read("en","index.aff").split("\n")
  .filter(line => /^SFX [SDG]\s/.test(line))
  .map(line => line.split(/\s+/)).filter(parts => parts.length === 5)
  .map(([,flag,strip,ending,match]) => ({flag, strip:strip==="0"?"":strip, ending, match:new RegExp(match+"$")}));
for (const [word,flags=""] of rows("en")) {
  if (!/^[a-z]{3,12}$/.test(word) || flags.includes("!")) continue;
  if (/(fuck|bitch|shit|cunt|dick|slut|whore|piss|cock|dildo|porn|penis|vagina|nigg|fagg|sex|rape|rapist|nazi|bastard|asshole|retard|blowjob|orgasm|masturb|wank|hentai)/.test(word)) continue;
  add("en",word);
  for (const {flag, strip, ending, match} of rules) {
    if (!flags.includes(flag) || !match.test(word) || !word.endsWith(strip)) continue;
    const variant = word.slice(0,word.length-strip.length) + ending;
    if (variant.length <= 12) add("en",variant);
  }
}
let output = '"use strict";\n// Modified Hunspell word lists. See assets/dictionary-*-LICENSE.txt.\nconst extendedVocabulary = {\n';
for (const lang of ["ru","en"]) {
  const extras = [...pools[lang].values()].filter(w => !basic[lang].includes(w)).sort();
  if (extras.length < 50000) throw Error("Insufficient words for "+lang);
  const lines = [];
  for (let i=0;i<extras.length;i+=14) lines.push(extras.slice(i,i+14).join(" "));
  output += "  "+lang+": `"+lines.join("\n")+"`.split(/\\s+/),\n";
  const license = "Modified list for Katana Type (filtering, normalization and deduplication"+
    (lang==="en"?", inflection using the bundled affix rules":"")+
    ").\nSource: https://www.npmjs.com/package/dictionary-"+lang+"/v/"+JSON.parse(read(lang,"package.json")).version+"\n\n";
  fs.writeFileSync(path.join(root,"assets","dictionary-"+lang+"-LICENSE.txt"),license+read(lang,"license"));
  console.log(lang,extras.length+basic[lang].length);
}
fs.writeFileSync(path.join(root,"words.js"),output+'};\nif (typeof module !== "undefined") module.exports = extendedVocabulary;\n');

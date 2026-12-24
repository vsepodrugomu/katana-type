import Common from "../common.js";
import Board from "../leaderboard.js";

const headers={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Methods":"POST, GET, OPTIONS",
  "Access-Control-Allow-Headers":"Content-Type, Authorization",
  "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff"
};
const reply=(body,status=200)=>Response.json(body,{status,headers});
const error=(code,status=400)=>reply({error:code},status);
const valid=(lang,seconds)=>["ru","en"].includes(lang) && [15,30,60].includes(seconds);
const int=Number.isSafeInteger;

export function score(attempt,body) {
  const {hits,misses,marks}=body;
  if (!int(hits) || !int(misses) || misses<0 || hits<1 || hits+misses>attempt.seconds*34 ||
      typeof marks!=="string" || !/^[01]{0,399}2?$/.test(marks)) return null;
  const prompts=Common.deal(Common.lists[attempt.lang],attempt.seed);
  let cuts=0,credit=0;
  for(let i=0;i<marks.length;i++) if(marks[i]!=="0"){
    cuts++;
    credit+=prompts[i].length+Number(marks[i]==="1");
  }
  const wpm=Math.round(credit*12/attempt.seconds);
  if (!cuts || !wpm || wpm>350 || credit>hits || marks.length-cuts>misses) return null;
  return {cuts,wpm,accuracy:Math.round(100*hits/(hits+misses))};
}

async function serve(request,env) {
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers});
  const url=new URL(request.url);
  const db=env.DB;
  if (env.LIMIT && !(await env.LIMIT.limit({key:request.headers.get("CF-Connecting-IP") || "local"})).success)
    return error("slow",429);
  if (request.method==="GET" && url.pathname==="/v1/board") {
    const lang=url.searchParams.get("lang"),seconds=Number(url.searchParams.get("seconds"));
    if (!valid(lang,seconds)) return error("filter");
    const rows=await db.prepare(`SELECT name,wpm,accuracy,cuts FROM best JOIN players USING(owner)
      WHERE board=? ORDER BY wpm DESC,accuracy DESC,cuts DESC,stamp,owner LIMIT 20`).bind(lang+seconds).all();
    return reply({rows:rows.results});
  }
  if(request.method!=="POST" || !["/v1/start","/v1/finish","/v1/remove"].includes(url.pathname)) return error("route",404);
  const auth=request.headers.get("Authorization");
  if(!/^Bearer [a-f0-9]{64}$/.test(auth || "")) return error("key",401);
  const owner=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(auth))),
    b=>b.toString(16).padStart(2,"0")).join("");
  if(!request.body || Number(request.headers.get("Content-Length"))>2048) return error("body");
  const reader=request.body.getReader();
  let body;
  try {
    let len=0;
    const bytes=new Uint8Array(2048);
    while(true) {
      const {value,done}=await reader.read();
      if(done) break;
      if(len+value.length>2048) return error("body");
      bytes.set(value,len);len+=value.length;
    }
    body=JSON.parse(new TextDecoder().decode(bytes.subarray(0,len)));
    if (!body || typeof body!=="object") return error("body");
  } catch {return error("body");}
  const now=Date.now();
  if (url.pathname==="/v1/remove") {
    await db.batch([db.prepare("DELETE FROM attempts WHERE owner=?").bind(owner),
      db.prepare("DELETE FROM players WHERE owner=?").bind(owner)]);
    return reply({removed:true});
  }
  if (url.pathname==="/v1/start") {
    const {lang,seconds,name}=body;
    if (!valid(lang,seconds) || !name || Board.nameOf(name)!==name || name.toLowerCase()==="игрок") return error("name");
    if (await db.prepare("SELECT 1 FROM players WHERE alias=? AND owner<>?").bind(name.toLowerCase(),owner).first())
      return error("taken",409);
    const seed=crypto.getRandomValues(new Uint32Array(1))[0], ticket=crypto.randomUUID();
    await db.batch([
      db.prepare("DELETE FROM attempts WHERE ticket IN (SELECT ticket FROM attempts WHERE issued<? LIMIT 20)").bind(now-180000),
      db.prepare("INSERT INTO attempts VALUES(?,?,?,?,?,?,?)").bind(ticket,owner,name,lang,seconds,seed,now)
    ]);
    return reply({seed,ticket});
  }
  if(typeof body.ticket!=="string" || body.ticket.length!==36) return error("ticket");
  const run=await db.prepare("DELETE FROM attempts WHERE ticket=? AND owner=? RETURNING *").bind(body.ticket,owner).first();
  if(!run || now-run.issued<run.seconds*1000-1200 || now-run.issued>run.seconds*1000+90000) return error("expired",409);
  const result=score(run,body);
  if(!result) return error("score");
  const {wpm,accuracy,cuts}=result;
  const board=run.lang+run.seconds;
  try {
    const [,change,top]=await db.batch([
      db.prepare(`INSERT INTO players(owner,alias,name) VALUES(?,?,?)
        ON CONFLICT(owner) DO UPDATE SET alias=excluded.alias,name=excluded.name`).bind(owner,run.name.toLowerCase(),run.name),
      db.prepare(`INSERT INTO best VALUES(?,?,?,?,?,?) ON CONFLICT(board,owner) DO UPDATE SET
          wpm=excluded.wpm,accuracy=excluded.accuracy,cuts=excluded.cuts,stamp=excluded.stamp
          WHERE (excluded.wpm,excluded.accuracy,excluded.cuts)>(best.wpm,best.accuracy,best.cuts)`)
        .bind(board,owner,wpm,accuracy,cuts,now),
      db.prepare("SELECT wpm,accuracy,cuts FROM best WHERE board=? AND owner=?").bind(board,owner)
    ]);
    return reply({record:change.meta.changes>0,best:top.results[0]});
  } catch(e) {
    if(String(e).includes("players.alias")) return error("taken",409);
    throw e;
  }
}
export default {async fetch(request,env){
  try {return await serve(request,env);}
  catch {return error("unavailable",503);}
}};

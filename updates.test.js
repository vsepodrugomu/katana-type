"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {readRelease,checkRelease,downloadRelease}=require("./desktop/updates.cjs");

const bytes=Buffer.from("MZ mock portable fixture");
const manifest={version:"1.10.0",size:bytes.length,sha256:crypto.createHash("sha256").update(bytes).digest("hex")};
function tempFile(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"katana-test-"));
  const file=path.join(dir,"new.tmp");
  t.after(()=>{
    fs.rmSync(file,{force:true});
    fs.rmdirSync(dir);
  });
  return file;
}

test("stable updates compare numbers, never downgrade or install previews",()=>{
  assert.deepEqual(readRelease(manifest,"1.9.9"),manifest);
  assert.equal(readRelease(manifest,"1.10.0"),null);
  assert.equal(readRelease(manifest,"1.10.1"),null);
  assert.equal(readRelease(manifest,"2.0.0"),null);
  for (const bad of [{version:"2.0.0-beta"},{version:"1.11.0/../"},{version:"1.00.1"},
    {sha256:""},{size:-1},{size:1.5},{size:2**31}])
    assert.throws(()=>readRelease({...manifest,...bad},"1.9.0"));
});

test("metadata cannot redirect a download and oversized checks fail",async()=>{
  const signal=new AbortController().signal;
  const result=await checkRelease("1.9.0",signal,async url=>{
    assert.equal(url,"latest/download/update.json");
    return Response.json({...manifest,url:"https://example.org/other.exe"});
  });
  assert.deepEqual(result,manifest);
  await assert.rejects(checkRelease("1.9.0",signal,async()=>new Response("x".repeat(4097))));
});

test("the verified executable is staged at a new path only",async t=>{
  const file=tempFile(t),signal=new AbortController().signal;
  const progress=[];
  const request=async url=>{
    assert.equal(url,"download/v1.10.0/KatanaType.exe");
    return new Response(bytes);
  };
  await downloadRelease(manifest,file,signal,n=>progress.push(n),request);
  assert.equal(progress.at(-1),100);
  await assert.rejects(downloadRelease(manifest,file,signal,()=>{},request));
  assert.deepEqual(fs.readFileSync(file),bytes);
});

test("a truncated, oversized, changed or cancelled download leaves no candidate",async t=>{
  const file=tempFile(t);
  for (const body of [bytes.subarray(1),Buffer.concat([bytes,bytes]),Buffer.alloc(bytes.length),bytes]) {
    const job=new AbortController();
    await assert.rejects(downloadRelease(manifest,file,job.signal,()=>{
      if (body===bytes) job.abort();
    },async()=>new Response(body)));
    assert.equal(fs.existsSync(file),false);
  }
});

test("release notes are optional and limited to short non-empty strings",()=>{
  const notes=[null," ",{},15,"  Новый шрифт ","a".repeat(300),...Array(20).fill("Song")];
  const info=readRelease({...manifest,notes},"1.9.0");
  assert.equal(info.notes.length,8);
  assert.equal(info.notes[0],"Новый шрифт");
  assert.equal(info.notes[1].length,240);
  assert.deepEqual(readRelease({...manifest,notes:{}}, "1.9.0"),manifest);
});

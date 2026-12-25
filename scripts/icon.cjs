"use strict";

const fs=require("node:fs");
const {deflateSync,crc32}=require("node:zlib");

// A 64-pixel keyboard with two displaced halves and a diagonal blade.
const pixels=Array.from({length:64},()=>Array(64).fill(""));
function rect(x,y,w,h,color) {
  for (let j=y;j<y+h;j++) for (let i=x;i<x+w;i++)
    if (pixels[j] && i>=0 && i<64) pixels[j][i]=color;
}

function keyboard(x,y) {
  if (x<0 || x>=54 || y<0 || y>=32) return "";
  const d=Math.min(x,53-x)+Math.min(y,31-y);
  if (d<2) return "";
  if (x<1 || x>52 || y<1 || y>=31) return "100f21";
  if (y>=28) return y===28 ? "565574" : "393951";
  if (x<3 || x>50 || y<3 || y>25) return y<2 ? "ffffff" : "a3acc5";
  const ky=(y-4)%6, row=Math.floor((y-4)/6);
  if (ky<0 || ky>4 || x<4 || x>49) return "17172a";
  const xx=x-4;
  if (row===3 && xx>=12 && xx<34) return ky===4?"8c99bb":"ffffff";
  if (xx%6>=4) return "17172a";
  const accent=(row===0 && xx<4) || (row===2 && xx>41);
  if (accent) return ky===4?"ba1737":"ff4559";
  return ky===4?"7885aa":ky===0?"ffffff":"e4ebff";
}
for (let y=0;y<64;y++) for(let x=0;x<64;x++) {
  const edge=x+y-63;
  if (Math.abs(edge)<5) continue;
  const direction=Math.sign(edge);
  const c=keyboard(x-5-direction*2,y-16-direction*4);
  if (c) pixels[y][x]=Math.abs(edge)<8?"ff374f":c;
}
for (let x=2;x<62;x++) {
  const y=63-x;
  const width=Math.min(3,Math.floor(Math.min(x-2,61-x)/5));
  rect(x,y-width,1,width*2+1,"ec123d");
  if (width>=1) rect(x,y-width+1,1,width*2-1,"ff515d");
  if (width>=2) rect(x,y-width+2,1,width*2-3,"fff5df");
}
for (const [x,y,r] of [[11,10,3],[20,5,1],[52,53,3],[44,58,1],[5,46,1],[56,16,1]]) {
  rect(x-r,y,2*r+1,1,"ff4856"); rect(x,y-r,1,2*r+1,"ff4856");
  if(r>1) rect(x-1,y-1,3,3,"ffded7");
}

const paths=new Map();
for (const [y,row] of pixels.entries()) {
  for (let x=0;x<64;) {
    const color=row[x];
    let end=x+1;
    while(end<64 && row[end]===color) end++;
    if (color) paths.set(color,(paths.get(color)||"")+`M${x} ${y}h${end-x}v1H${x}z`);
    x=end;
  }
}
fs.writeFileSync("assets/keyboard.svg",'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="crispEdges">\n'+
  Array.from(paths,([c,d])=>'  <path fill="#'+c+'" d="'+d+'"/>').join("\n")+'\n</svg>\n');

function int(n) {const b=Buffer.alloc(4); b.writeUInt32BE(n); return b;}
function chunk(name,data) {
  const raw=Buffer.concat([Buffer.from(name),data]);
  return Buffer.concat([int(data.length),raw,int(crc32(raw))]);
}
function png(size) {
  const stride=1+size*4;
  const data=Buffer.alloc(stride*size);
  for (let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const i=Math.floor((x+.5)*64/size), j=Math.floor((y+.5)*64/size);
    let color=pixels[j][i];
    if (size<=32 && x+y===size-1) color="ff314d";
    if (color) data.writeUInt32BE(parseInt(color+"ff",16),stride*y+1+4*x);
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),
    chunk("IHDR",Buffer.concat([int(size),int(size),Buffer.from([8,6,0,0,0])])),
    chunk("IDAT",deflateSync(data)),chunk("IEND",Buffer.alloc(0))]);
}
const sizes=[16,24,32,48,64,128,256];
const head=Buffer.alloc(6+16*sizes.length);
head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4);
let offset=head.length;
const images=sizes.map((size,index)=>{
  const data=png(size), pos=6+index*16;
  head[pos]=head[pos+1]=size%256;
  head.writeUInt16LE(1,pos+4); head.writeUInt16LE(32,pos+6);
  head.writeUInt32LE(data.length,pos+8); head.writeUInt32LE(offset,pos+12);
  offset+=data.length;
  return data;
});
fs.writeFileSync("desktop/katana.ico",Buffer.concat([head,...images]));
fs.writeFileSync("assets/keyboard.png",images.at(-1));

if (process.platform==="darwin") {
  fs.mkdirSync("build-cache",{recursive:true});
  const entries=[128,256,512,1024].map((size,i)=>{
    const data=png(size);
    return Buffer.concat([Buffer.from(["ic07","ic08","ic09","ic10"][i]),int(data.length+8),data]);
  });
  const body=Buffer.concat(entries);
  fs.writeFileSync("build-cache/katana.icns",Buffer.concat([Buffer.from("icns"),int(body.length+8),body]));
}

"use strict";

// Only read the tag, even for long recordings with large cover images.
const MP3 = (() => {
  function number(bytes, start, syncSafe = false) {
    let n = 0;
    for (const byte of bytes.subarray(start, start + 4))
      n = n * (syncSafe ? 128 : 256) + byte;
    return n;
  }

  function unsync(data) {
    return data.filter((byte, i) => byte || data[i - 1] !== 255);
  }

  function readFrame(data, id) {
    let encoding = ["windows-1252", "utf-16le", "utf-16be", "utf-8"][data[0]];
    if (!encoding) return "";
    const width = [1,2].includes(data[0]) ? 2 : 1;
    let pos = 1;
    function field() {
      const start = pos;
      while (pos < data.length && (data[pos] || (width === 2 && data[pos + 1]))) pos += width;
      const bytes = data.subarray(start, pos);
      pos += width;
      if (data[0] === 1) {
        if (bytes[0] === 254 && bytes[1] === 255) encoding = "utf-16be";
        if (bytes[0] === 255 && bytes[1] === 254) encoding = "utf-16le";
      }
      return data[0]===0 ? legacyText(bytes) : new TextDecoder(encoding).decode(bytes);
    }
    if (id === "SYLT") {
      // Timestamp format 2 uses milliseconds. Format 1 counts MPEG frames.
      if (data[4] !== 2 || data[5] > 1) return "";
      pos = 6;
      field();
      const parts = [];
      while (pos < data.length && parts.length < 20000) {
        const part = field();
        if (pos + 4 > data.length) return "";
        const ms = number(data, pos);
        pos += 4;
        const stamp = Math.floor(ms / 60000) + ":" + ((ms % 60000) / 1000).toFixed(3).padStart(6,"0");
        parts.push("<" + stamp + ">" + part.replace(/[\r\n]+/g, " "));
      }
      return parts.join("");
    }
    if (id === "USLT") {
      pos = 4;
      field();
    }
    if (id === "TXXX" && !/lyrics/i.test(field())) return "";
    return field().trim();
  }

  // Some older files only carry the 128-byte ID3v1 footer. A run of accented
  // Western letters is also how Cyrillic Windows-1251 looks in Latin-1.
  function legacyText(bytes) {
    const western=new TextDecoder("windows-1252").decode(bytes);
    if (!/[À-ÿ]{3}/.test(western)) return western;
    const cyrillic=new TextDecoder("windows-1251").decode(bytes);
    return /[а-яё]{3}/i.test(cyrillic) ? cyrillic : western;
  }
  async function read(file) {
    const tags=await readV2(file);
    if (tags.artist && tags.title || file.size<128) return tags;
    const footer=new Uint8Array(await file.slice(-128).arrayBuffer());
    if (String.fromCharCode(...footer.subarray(0,3))!=="TAG") return tags;
    const field=start=>legacyText(footer.subarray(start,start+30)).split("\0")[0].trim();
    if (!tags.title && field(3)) tags.title=field(3);
    if (!tags.artist && field(33)) tags.artist=field(33);
    return tags;
  }
  // APIC (v2.3/4) and PIC (v2.2) contain an encoded description before
  // the binary picture. Never follow a linked picture supplied by a tag.
  function picture(frame,short) {
    if (frame.length<8 || frame[0]>3) return;
    const typeAt=short ? 4 : frame.indexOf(0,1)+1;
    if (typeAt<2 || typeAt>=frame.length) return;
    const width=frame[0]===1 || frame[0]===2 ? 2 : 1;
    let pos=typeAt+1;
    while (pos<frame.length && (frame[pos] || (width===2 && frame[pos+1]))) pos+=width;
    const bytes=frame.subarray(pos+width);
    if (!bytes.length || bytes.length>10*1024*1024) return;
    const starts=(...prefix)=>prefix.every((v,i)=>bytes[i]===v);
    const mime=starts(255,216,255) ? "image/jpeg" :
      starts(137,80,78,71,13,10,26,10) ? "image/png" :
      starts(82,73,70,70) && String.fromCharCode(...bytes.slice(8,12))==="WEBP" ? "image/webp" :
      starts(71,73,70,56) ? "image/gif" : "";
    if (!mime) return;
    return {mime,bytes:bytes.slice(),front:frame[typeAt]===3};
  }
  async function readV2(file) {
    const tags = {};
    const header = new Uint8Array(await file.slice(0,10).arrayBuffer());
    const version = header[3];
    if (String.fromCharCode(...header.slice(0,3)) !== "ID3" || ![2,3,4].includes(version)) return tags;
    const size = number(header, 6, true);
    if (size > 32 * 1024 * 1024) return tags;
    let bytes = new Uint8Array(await file.slice(10,10 + size).arrayBuffer());
    const v4 = version === 4, v2=version===2;
    if (v2 && (header[5]&64)) return tags;
    let cover;
    if (!v4 && (header[5] & 128)) bytes = unsync(bytes);
    let pos = header[5] & 64 ? number(bytes, 0, v4) + (v4 ? 0 : 4) : 0;
    while (pos + (v2 ? 6 : 10) <= bytes.length && bytes[pos]) {
      const name=String.fromCharCode(...bytes.subarray(pos,pos+(v2 ? 3 : 4)));
      const id=v2 ? ({PIC:"APIC",TT2:"TIT2",TP1:"TPE1",ULT:"USLT",SLT:"SYLT",TXX:"TXXX"})[name] : name;
      const length=v2 ? bytes[pos+3]*65536+bytes[pos+4]*256+bytes[pos+5] : number(bytes,pos+4,v4);
      const flags=v2 ? 0 : bytes[pos+9];
      pos+=v2 ? 6 : 10;
      if (pos + length > bytes.length) break;
      let frame = bytes.subarray(pos, pos + length);
      pos += length;
      if (id!=="APIC" && (!["TPE1","TIT2","SYLT","USLT","TXXX"].includes(id) || length>1024*1024)) continue;
      if (flags & (v4 ? 0x4c : 0xe0)) continue; // Compressed, encrypted or grouped.
      if (v4 && ((header[5] & 128) || (flags & 2))) frame = unsync(frame);
      if (v4 && (flags & 1)) frame = frame.subarray(4);
      if (id==="APIC") {
        if (!cover?.front) {
          const image=picture(frame,v2);
          if (image && (!cover || image.front)) cover=image;
        }
        continue;
      }
      const value = readFrame(frame, id);
      if (value) tags[id] ||= value;
    }
    return {artist:tags.TPE1, title:tags.TIT2, lyrics:tags.SYLT || tags.USLT || tags.TXXX,...(cover ? {cover} : {})};
  }
  return {read};
})();

if (typeof module !== "undefined") module.exports = MP3;

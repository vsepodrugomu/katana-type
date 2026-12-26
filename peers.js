"use strict";

// Signaling ends before the match. Only a WebRTC data channel is negotiated.
const Peers=(()=>{
  const base="wss://katana-type-rooms.taitzininja.workers.dev/v1/";
  const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n%32]).join("");
  const validCode=s=>/^[A-HJ-NP-Z2-9]{8}$/.test(s);
  function session(host,capacity,events) {
    const links=new Map();
    let socket,closed=false,locked=false,manual;
    function drop(p,reason) {
      if (!links.delete(p.id)) return;
      clearTimeout(p.timeout);
      if (manual===p) manual=null;
      p.pc.close();
      if (!closed) events.drop(p,reason);
    }
    function create(id,isManual=false) {
      if (closed || locked || links.has(id) || links.size>=capacity) throw Error("Нет свободных мест");
      const pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.cloudflare.com:3478"}]});
      // Losing a progress update must not delay newer positions or final scores.
      const p={pc,id,dc:pc.createDataChannel("katana-1",{negotiated:true,id:0}),
        live:pc.createDataChannel("progress",{negotiated:true,id:1,ordered:false,maxRetransmits:0})};
      links.set(id,p);
      if (isManual) manual=p;
      p.timeout=setTimeout(()=>drop(p,"Не удалось связаться напрямую. Попробуйте другую сеть."),isManual?180000:26000);
      pc.onconnectionstatechange=()=>{
        if (pc.connectionState==="failed") drop(p,"Нет прямого соединения. Попробуйте другую сеть.");
      };
      p.dc.binaryType="arraybuffer";
      p.dc.onopen=()=>{
        clearTimeout(p.timeout);
        if (!host) stopSignal();
        if (p===manual) manual=null;
        events.open(p);
      };
      p.dc.onclose=()=>drop(p,"Соединение закрыто");
      p.dc.onerror=()=>drop(p,"Соединение прервано");
      p.send=(data,reliable=false)=>{
        if (p.dc.readyState!=="open") return;
        const live=!reliable && (data.type==="score" || data.type==="board" && !data.final);
        const channel=live?p.live:p.dc;
        if (live && (channel.readyState!=="open" || channel.bufferedAmount>4096)) return;
        try { channel.send(data instanceof ArrayBuffer ? data : JSON.stringify(data)); }
        catch { drop(p,"Ошибка отправки"); }
      };
      p.live.onmessage=p.dc.onmessage=e=>{
        if (!links.has(id)) return;
        try {
          if (e.data instanceof ArrayBuffer && e.data.byteLength<=16384) events.binary(p,e.data);
          else if (typeof e.data==="string" && e.data.length<8192) {
            const m=JSON.parse(e.data);
            if (!m || typeof m.type!=="string") throw Error();
            events.message(p,m);
          } else throw Error();
        } catch { drop(p,"Неверные данные комнаты"); }
      };
      return p;
    }
    async function remote(p,type,sdp) {
      if (typeof sdp!=="string" || sdp.length>15000 || !sdp.startsWith("v=0\r\n") ||
          !sdp.includes("\r\nm=application ") || /\r\nm=(?!application )/.test(sdp)) throw Error("Неверное приглашение");
      await p.pc.setRemoteDescription({type,sdp});
    }
    async function describe(p) {
      const pc=p.pc;
      await pc.setLocalDescription();
      if (pc.iceGatheringState!=="complete") await new Promise(resolve=>{
        const timer=setTimeout(done,2800);
        function done(){clearTimeout(timer);pc.onicegatheringstatechange=null;resolve();}
        pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==="complete") done();};
      });
      if (closed || links.get(p.id)!==p) return;
      const {type,sdp}=pc.localDescription;
      if (manual===p) events.ticket((host?"KT1-":"OK1-")+btoa(sdp));
      else if (socket?.readyState===1) socket.send(JSON.stringify({type,sdp,id:p.id}));
      else drop(p,"Связь с сервисом кодов потеряна");
    }
    function stopSignal(){
      if (socket) {
        socket.onclose=socket.onmessage=null;
        socket.close();
        socket=null;
      }
    }
    function connect(key) {
      if (!validCode(key)) throw Error("Проверьте код комнаты");
      const ws=socket=new WebSocket(base+(host?"host/":"join/")+key);
      const timeout=setTimeout(()=>{if(socket===ws && !links.size && ws.readyState!==1) ws.close();},10000);
      ws.onopen=()=>clearTimeout(timeout);
      ws.onclose=e=>{
        socket=null;
        if (!closed && !locked) events.error(e.code===4001 ? "Комната закрыта, заполнена или код неверный" :
          "Сервис кодов недоступен. Попробуйте ручное приглашение.");
      };
      ws.onmessage=async e=>{
        let p;
        try {
          const m=JSON.parse(e.data);
          if (host && m.type==="created") return events.code(key);
          if (host && m.type==="join") {
            if (links.size>=capacity || locked) return ws.send(JSON.stringify({type:"reject",id:m.id}));
            p=create(m.id);
            await describe(p);
          } else if (host && m.type==="answer") {
            p=links.get(m.id);
            if (p && !p.pc.remoteDescription) await remote(p,"answer",m.sdp);
          } else if (!host && m.type==="offer") {
            p=create("host");
            await remote(p,"offer",m.sdp);
            await describe(p);
          }
        } catch { if (p) drop(p,"Не удалось согласовать соединение"); }
      };
    }
    async function invite(str="") {
      let p;
      try {
        if (str.length>21000) throw Error();
        if (host && !str) {
          if (manual) drop(manual,"");
          p=create(crypto.randomUUID(),true);
          await describe(p);
        } else {
          if (!str.startsWith(host?"OK1-":"KT1-")) throw Error();
          const sdp=atob(str.slice(4));
          p=host?manual:create("host",true);
          await remote(p,host?"answer":"offer",sdp);
          if (!host) await describe(p);
        }
      } catch {
        if (p) drop(p,"Ошибка приглашения");
        if (!closed && !locked) events.error("Проверьте приглашение или создайте новое.");
      }
    }
    function lock() {
      locked=true;
      stopSignal();
      for (const p of links.values()) if (!p.member) drop(p,"");
    }
    function close(){
      closed=true;
      stopSignal();
      for (const p of links.values()) drop(p,"");
    }
    return {links,connect,invite,lock,close,drop};
  }
  return {session,code,validCode};
})();

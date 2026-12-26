// Rendezvous only. No persistent room data, scores or media.
export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname;
    const match=/^\/v1\/(host|join)\/([A-HJ-NP-Z2-9]{8})$/.exec(path);
    if (!match || request.headers.get("Upgrade")?.toLowerCase()!=="websocket")
      return new Response("Katana Type · P2P",{status:404});
    const {success}=await env.LIMIT.limit({key:request.headers.get("CF-Connecting-IP") || "local"});
    if (!success) return new Response(null,{status:429});
    return env.ROOM.get(env.ROOM.idFromName(match[2])).fetch(request);
  }
};

export class Room {
  constructor(ctx) { this.ctx=ctx; }
  find(id) { return this.ctx.getWebSockets(id).find(s=>s.readyState===1); }
  fetch(request) {
    const hosting=new URL(request.url).pathname.startsWith("/v1/host/");
    const host=this.find("host");
    const [client,socket]=Object.values(new WebSocketPair());
    const reply=new Response(null,{status:101,webSocket:client});
    if (hosting===!!host || this.ctx.getWebSockets().length>=6) {
      socket.accept();
      socket.close(4001,"Unavailable");
      return reply;
    }
    const id=hosting ? "host" : crypto.randomUUID();
    this.ctx.acceptWebSocket(socket,[id]);
    socket.serializeAttachment({id,count:0,created:Date.now()});
    if (hosting) socket.send(JSON.stringify({type:"created"}));
    else host.send(JSON.stringify({type:"join",id}));
    return reply;
  }
  webSocketMessage(socket,data) {
    const state=socket.deserializeAttachment();
    const host=state.id==="host";
    if (typeof data!=="string" || data.length>16384 || ++state.count>(host?50:1) ||
        Date.now()-state.created>(host?1800000:60000)) return socket.close(4002,"Expired");
    socket.serializeAttachment(state);
    let msg;
    try { msg=JSON.parse(data); } catch { return socket.close(4002,"Invalid"); }
    if (!msg || (host && !/^[a-f0-9-]{36}$/.test(msg.id))) return socket.close(4002,"Invalid");
    const to=this.find(host?msg.id:"host");
    if (!to) return;
    if (host && msg.type==="reject") return to.close(4001,"Unavailable");
    if (msg.type!==(host?"offer":"answer") || typeof msg.sdp!=="string" ||
        !msg.sdp.startsWith("v=0\r\n") || !msg.sdp.includes("\r\nm=application "))
      return socket.close(4002,"Invalid");
    to.send(JSON.stringify({id:state.id,type:msg.type,sdp:msg.sdp}));
  }
  webSocketClose(socket) {
    if (socket.deserializeAttachment()?.id==="host")
      for (const other of this.ctx.getWebSockets()) if (other!==socket) other.close(4001,"Closed");
  }
  webSocketError(socket) { this.webSocketClose(socket); }
}

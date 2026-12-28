/* BeSmart friend matches (rooms).
   GET /new        -> {ok, code}         makes a room
   GET /ws/<code>  -> WebSocket          joins it
   Nothing is kept after a match: a room deletes itself two hours after its last activity.
   Players are known to each other only by a seat number and the name they typed. The key that lets a player come back to the seat is never sent to others. */
import { DurableObject } from 'cloudflare:workers';

const H = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...H, 'Content-Type': 'application/json' } });
const MAXP = 4, SONGS = 4, LIFE = 2 * 3600e3, IDLEN = 10;

export default {
  async fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: H });
    if (p === '/new') {
      if (!env.ROOM) return json({ ok: false, error: 'no ROOM binding', has: Object.keys(env) }, 500);
      let why = 'busy';
      for (let i = 0; i < 5; i++) {   // right after a deploy the rooms can be unavailable for a moment, so try again
        const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
        try { if (await env.ROOM.get(env.ROOM.idFromName(code)).init(code)) return json({ ok: true, code }); }
        catch (e) { why = String(e && e.message || e).slice(0, 200); console.error('new', why); await new Promise(r => setTimeout(r, 300 * (i + 1))); }
      }
      return json({ ok: false, error: why }, 503);
    }
    const m = p.match(/^\/ws\/(\d{6})$/);
    if (m) {
      if ((req.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return json({ ok: false, error: 'websocket only' }, 426);
      return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(req);
    }
    return json({ ok: true, name: 'besmart-room', v: 2 }, p === '/' ? 200 : 404);
  },
};

const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);
const num = (v, a, b) => { v = +v; return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : a; };
const isId = v => typeof v === 'string' && /^[0-9a-f]{10}$/.test(v);
const song = o => o && isId(o.h) ? { h: o.h, title: str(o.title, 80), lv: str(o.lv, 8) } : null;

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.s = (await ctx.storage.get('s')) || null; });
  }
  async init(code) {
    if (this.s) return false;
    this.s = { code, phase: 'lobby', cpu: true, next: 1, P: [], M: null };
    await this.save(); return true;
  }
  async save() { await this.ctx.storage.put('s', this.s); const t = Date.now(); if (!this.al || t - this.al > 600e3) { this.al = t; await this.ctx.storage.setAlarm(t + LIFE); } }
  async alarm() {
    for (const w of this.ctx.getWebSockets()) try { w.close(4000, 'expired'); } catch (e) {}
    this.s = null; this.al = 0; await this.ctx.storage.deleteAll();
  }
  async fetch() {
    const [a, b] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(b); b.serializeAttachment({ seat: 0 });
    if (!this.s) { b.send('{"t":"err","e":"noroom"}'); b.close(4004, 'noroom'); }
    else if (this.ctx.getWebSockets().length > 12) { b.send('{"t":"err","e":"full"}'); b.close(4003, 'full'); }
    return new Response(null, { status: 101, webSocket: a });
  }
  /* ---- who is here ---- */
  on(except) { const o = new Set(); for (const w of this.ctx.getWebSockets()) { if (w === except || w.readyState !== 1) continue; const t = w.deserializeAttachment(); if (t && t.seat) o.add(t.seat); } return o; }
  host(on) { const p = this.s.P.find(p => on.has(p.seat)); return p ? p.seat : 0; }
  view(on) {
    const s = this.s, M = s.M;
    return { t: 'st', code: s.code, phase: s.phase, cpu: s.cpu, host: this.host(on), P: s.P.map(p => ({ seat: p.seat, name: p.name, on: on.has(p.seat), ok: !!p.ok, pick: p.pick || null })),
      M: M && { id: M.id, songs: M.songs, cpus: M.cpus, seats: M.seats, names: M.names, left: M.left, ready: M.ready, go: M.go, res: M.res, done: M.done } };
  }
  cast(o, except) { const t = JSON.stringify(o); for (const w of this.ctx.getWebSockets()) { if (w === except || w.readyState !== 1) continue; const a = w.deserializeAttachment(); if (a && a.seat) try { w.send(t); } catch (e) {} } }
  async push(except) { await this.save(); this.cast(this.view(this.on(except)), except); }
  /* songs that everybody in the room has */
  async common() {
    const l = await Promise.all(this.s.P.map(p => this.ctx.storage.get('lib' + p.seat)));
    if (!l.length || l.some(x => x == null)) return null;
    const cut = x => { const o = []; for (let i = 0; i + IDLEN <= x.length; i += IDLEN) o.push(x.slice(i, i + IDLEN)); return o; };
    let c = cut(l[0]); for (const x of l.slice(1)) { const h = new Set(cut(x)); c = c.filter(k => h.has(k)); }
    return c;
  }
  async songsChanged() {
    const c = await this.common(); if (!c) return;
    const h = new Set(c); for (const p of this.s.P) if (p.pick && !h.has(p.pick.h)) p.pick = null;
    this.cast({ t: 'common', l: c.join('') });
  }
  async drop(seat) { this.s.P = this.s.P.filter(p => p.seat !== seat); await this.ctx.storage.delete('lib' + seat); }
  /* ---- match progress: move on when everyone who is still connected is ready / has finished ---- */
  step(on) {
    const s = this.s, M = s.M; if (!M || s.phase !== 'match') return;
    const act = M.seats.filter(k => on.has(k) && !M.left.includes(k));
    if (!act.length) return;
    const i = M.done.length;
    if (i < SONGS && M.go <= i && act.every(k => (M.ready[k] ?? -1) >= i)) M.go = i + 1;
    if (i < SONGS && M.go > i && act.every(k => M.res[i] && M.res[i][k])) this.close(i);
  }
  close(i) { const M = this.s.M; M.res[i] = M.res[i] || {}; M.done.push(1); if (M.done.length >= SONGS) { this.s.phase = 'lobby'; for (const p of this.s.P) { p.ok = false; p.pick = null; } } }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 450000 || !this.s) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    const s = this.s, att = ws.deserializeAttachment() || {}, seat = att.seat, me = s.P.find(p => p.seat === seat), M = s.M;
    if (m.t === 'join') {
      if (seat) return;
      const k = str(m.k, 40); if (k.length < 16) return;
      let p = s.P.find(p => p.k === k); const bye = (e, c) => { ws.send(JSON.stringify({ t: 'err', e })); ws.close(c, e); };
      if (!p) {
        if (s.phase === 'match') return bye('playing', 4009);
        if (s.P.length >= MAXP) { const on = this.on(), off = s.P.find(q => !on.has(q.seat)); if (!off) return bye('full', 4003); await this.drop(off.seat); }
        p = { seat: s.next++, k, name: '', ok: false, pick: null }; s.P.push(p);
      } else for (const w of this.ctx.getWebSockets()) { const a = w.deserializeAttachment(); if (w !== ws && a && a.seat === p.seat) { w.serializeAttachment({ seat: 0 }); try { w.close(4001, 'replaced'); } catch (e) {} } }
      p.name = str(m.name, 12) || 'PLAYER ' + p.seat;
      ws.serializeAttachment({ seat: p.seat });
      if (typeof m.lib === 'string' && /^[0-9a-f]*$/.test(m.lib)) await this.ctx.storage.put('lib' + p.seat, m.lib.slice(0, 400000));
      ws.send(JSON.stringify({ t: 'you', seat: p.seat }));
      await this.songsChanged(); this.step(this.on()); return this.push();
    }
    if (!me) return;
    if (m.t === 's') {   // live score: passed on, never stored
      const t = Date.now(); this.last = this.last || {}; if (t - (this.last[seat] || 0) < 400) return; this.last[seat] = t;
      return this.cast({ t: 's', seat, i: num(m.i, 0, 3) | 0, ex: num(m.ex, 0, 1e6) | 0, j: num(m.j, 0, 1e6) | 0, N: num(m.N, 1, 1e6) | 0 }, ws);
    }
    if (m.t === 'leave') {
      ws.serializeAttachment({ seat: 0 });
      if (M && M.seats.includes(seat) && !M.left.includes(seat)) M.left.push(seat);
      await this.drop(seat); try { ws.close(1000, 'bye'); } catch (e) {}
      const on = this.on(ws); this.step(on); if (s.phase === 'match' && !M.seats.some(k => !M.left.includes(k))) s.phase = 'lobby';
      await this.songsChanged(); return this.push(ws);
    }
    const on = this.on(), host = this.host(on) === seat;
    if (s.phase === 'lobby') {
      if (m.t === 'pick') { me.pick = song(m.song); if (me.pick) { const c = await this.common(); if (c && !c.includes(me.pick.h)) me.pick = null; } return this.push(); }
      if (m.t === 'ok') { me.ok = !!m.on; return this.push(); }
      if (m.t === 'cpu' && host) { s.cpu = !!m.on; return this.push(); }
      if (m.t === 'start' && host) {
        const seats = s.P.filter(p => on.has(p.seat));
        if (seats.length < 2 || seats.some(p => p.seat !== seat && !p.ok)) return this.push();
        const songs = (Array.isArray(m.songs) ? m.songs : []).slice(0, SONGS).map(o => { const x = song(o); if (x) x.by = str(o.by, 12); return x; });
        if (songs.length !== SONGS || songs.some(x => !x)) return;
        const cpus = (s.cpu && Array.isArray(m.cpus) ? m.cpus : []).slice(0, MAXP - seats.length).map(c => ({ name: str(c && c.name, 12) || 'CPU', rates: Array.from({ length: SONGS }, (_, i) => num(c && c.rates && c.rates[i], 0, 1)) }));
        for (const p of s.P.slice()) if (!on.has(p.seat)) await this.drop(p.seat);
        s.M = { id: Date.now().toString(36), songs, cpus, seats: seats.map(p => p.seat), left: [], ready: {}, go: 0, res: [], done: [], names: Object.fromEntries(seats.map(p => [p.seat, p.name])) };
        s.phase = 'match'; return this.push();
      }
    }
    if (!M || m.id !== M.id || !M.seats.includes(seat)) return;
    const i = num(m.i, 0, SONGS - 1) | 0;
    if (m.t === 'ready') { M.ready[seat] = Math.max(M.ready[seat] ?? -1, i); this.step(on); return this.push(); }
    if (m.t === 'force' && s.phase === 'match' && i === M.done.length) {   // somebody who is waiting decides not to wait any longer
      if (M.go <= i) { if ((M.ready[seat] ?? -1) >= i) M.go = i + 1; } else if (M.res[i] && M.res[i][seat]) this.close(i);
      return this.push();
    }
    if (m.t === 'f' && i < M.go) {
      while (M.res.length <= i) M.res.push({});
      if (!M.res[i][seat]) M.res[i][seat] = { r: num(m.r, 0, 1), ex: num(m.ex, 0, 1e6) | 0, lv: str(m.lv, 12) };
      this.step(on); return this.push();
    }
  }
  async gone(ws) { const a = ws.deserializeAttachment(); if (!this.s || !a || !a.seat) return; this.step(this.on(ws)); await this.push(ws); }
  webSocketClose(ws) { return this.gone(ws); }
  webSocketError(ws) { return this.gone(ws); }
}

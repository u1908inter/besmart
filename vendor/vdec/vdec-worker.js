/* BeSmart: decodes old BGA movies (mpg / wmv / avi) away from the game thread.
   vdec.wasm = FFmpeg 6.1.2 (LGPL 2.1 or later, decoders only) + vdec.c; see licenses/ffmpeg.txt */
let X = null;
const mem = () => new DataView(X.memory.buffer), V = new Map();
const wasi = {
  fd_close: () => 0, fd_seek: () => 8, fd_read: () => 8, fd_fdstat_get: () => 8, fd_fdstat_set_flags: () => 8, fd_prestat_get: () => 8, fd_prestat_dir_name: () => 8, path_open: () => 44, poll_oneoff: () => 52,
  environ_get: () => 0, environ_sizes_get(a, b) { mem().setUint32(a, 0, true); mem().setUint32(b, 0, true); return 0; },
  clock_time_get(id, p, o) { mem().setBigUint64(o, BigInt(Math.round((id ? performance.now() : Date.now()) * 1e6)), true); return 0; },
  fd_write(fd, io, n, o) { let t = 0; for (let i = 0; i < n; i++) t += mem().getUint32(io + i * 8 + 4, true); mem().setUint32(o, t, true); return 0; },
  proc_exit() { throw new Error('exit'); }
};
const ready = (async () => {
  const r = await fetch('vdec.wasm'); if (!r.ok) throw new Error('vdec.wasm');
  const m = await WebAssembly.instantiate(await r.arrayBuffer(), { wasi_snapshot_preview1: new Proxy(wasi, { get: (t, k) => t[k] || (() => 52) }) });
  X = m.instance.exports; X._initialize();
})();
function frame(id, gen, skip) {
  const h = V.get(id); if (!h) return;
  const t = X.vnext(h, skip); if (t < -0.5) { postMessage({ k: 'end', id, gen }); return; }
  const w = X.vw(h), g = X.vh(h), p = X.vrgba(h), b = new Uint8ClampedArray(X.memory.buffer, p, w * g * 4).slice();
  postMessage({ k: 'frame', id, gen, t, w, h: g, b }, [b.buffer]);
}
onmessage = async e => {
  const m = e.data;
  try {
    await ready;
    if (m.k === 'open') {
      const u = new Uint8Array(m.ab), p = X.vmalloc(u.length); if (!p) throw new Error('memory');
      new Uint8Array(X.memory.buffer).set(u, p); const h = X.vopen(p, u.length);
      if (!h) { postMessage({ k: 'fail', id: m.id }); return; }
      V.set(m.id, h); postMessage({ k: 'open', id: m.id, w: X.vw(h), h: X.vh(h), dur: X.vdur(h) });
    } else if (m.k === 'get') frame(m.id, m.gen, m.skip);
    else if (m.k === 'seek') { const h = V.get(m.id); if (h) { X.vseek(h, m.t); frame(m.id, m.gen, m.t); } }
    else if (m.k === 'close') { const h = V.get(m.id); if (h) { V.delete(m.id); X.vclose(h); } }
  } catch (x) { postMessage({ k: 'fail', id: m.id, dead: true, e: String(x) }); }
};

// Minimal GTFS-realtime (protobuf) reader: only TripUpdate. Returns Map (with .timestamp) trip_id -> { delay, cancelled, stops: Map stop_id -> { arr, dep, ad, dd } }.
function fields(b, s = 0, e = b.length) {
  const out = []; let p = s;
  const varint = () => { // negative int32/int64 take 10 bytes: decode those exactly with BigInt
    let r = 0, m = 1, c, n = 0; const s0 = p;
    do { c = b[p++]; r += (c & 127) * m; m *= 128; n++; } while (c & 128);
    if (n < 8) return r; let x = 0n; for (let i = 0; i < n; i++) x |= BigInt(b[s0 + i] & 127) << BigInt(7 * i); return Number(BigInt.asIntN(64, x));
  };
  while (p < e) {
    const k = varint(), f = k / 8 | 0, t = k & 7;
    if (t === 0) out.push([f, varint()]);
    else if (t === 2) { const n = varint(); out.push([f, [p, p + n]]); p += n; }
    else if (t === 1) p += 8; else if (t === 5) p += 4; else throw new Error('bad wire type ' + t);
  }
  return out;
}
export function decodeTripUpdates(buf) {
  const b = new Uint8Array(buf), res = new Map(), str = ([s, e]) => new TextDecoder().decode(b.subarray(s, e));
  for (const [f, v] of fields(b)) {
    if (f === 1) { for (const [f2, v2] of fields(b, v[0], v[1])) if (f2 === 3) res.timestamp = v2; continue; } // FeedHeader.timestamp (unix s)
    if (f !== 2) continue;
    for (const [f2, v2] of fields(b, v[0], v[1])) {
      if (f2 !== 3) continue;
      const u = { delay: null, cancelled: false, stops: new Map() }; let id = null;
      for (const [f3, v3] of fields(b, v2[0], v2[1])) {
        if (f3 === 1) for (const [f4, v4] of fields(b, v3[0], v3[1])) { if (f4 === 1) id = str(v4); else if (f4 === 4 && v4 === 3) u.cancelled = true; }
        else if (f3 === 5) u.delay = v3;
        else if (f3 === 2) {
          const s = { arr: null, dep: null, ad: null, dd: null }; let sid = null;
          for (const [f4, v4] of fields(b, v3[0], v3[1])) {
            if (f4 === 4) sid = str(v4);
            else if (f4 === 2 || f4 === 3) for (const [f5, v5] of fields(b, v4[0], v4[1])) { const k = f4 === 2 ? ['ad', 'arr'] : ['dd', 'dep']; if (f5 === 1) s[k[0]] = v5; else if (f5 === 2) s[k[1]] = v5; }
          }
          if (sid) u.stops.set(sid, s);
        }
      }
      if (id) res.set(id, u);
    }
  }
  return res;
}

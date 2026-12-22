// مولّد QR صغير: بايت، تصحيح M، نسخ 1-6
globalThis.qrMatrix = function (text) {
  const data = new TextEncoder().encode(text);
  const V = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27]];
  const vi = V.findIndex(v => data.length + 2 <= v[1] * v[2]); if (vi < 0) throw Error('qr too long');
  const ver = vi + 1, [ecc, nb, dl] = V[vi], size = 17 + 4 * ver, total = nb * dl;
  const bits = []; const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push(v >> i & 1); };
  put(4, 4); put(data.length, 8); data.forEach(b => put(b, 8)); put(0, Math.min(4, total * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0xec; cw.length < total; p ^= 0xfd) cw.push(p);
  const exp = [], log = []; for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  const mul = (a, b) => a && b ? exp[(log[a] + log[b]) % 255] : 0;
  let g = [1]; for (let i = 0; i < ecc; i++) { const n = Array(g.length + 1).fill(0); g.forEach((c, j) => { n[j] ^= c; n[j + 1] ^= mul(c, exp[i]); }); g = n; }
  const D = [], E = []; for (let b = 0; b < nb; b++) { const d = cw.slice(b * dl, b * dl + dl); D.push(d); const r = [...d, ...Array(ecc).fill(0)]; for (let i = 0; i < dl; i++) { const f = r[i]; if (f) g.forEach((c, j) => r[i + j] ^= mul(c, f)); } E.push(r.slice(dl)); }
  const out = []; for (let i = 0; i < dl; i++) D.forEach(d => out.push(d[i])); for (let i = 0; i < ecc; i++) E.forEach(e => out.push(e[i]));
  const M = Array.from({ length: size }, () => Array(size).fill(0)), F = M.map(r => r.slice());
  const set = (y, x, v) => { if (y >= 0 && x >= 0 && y < size && x < size) { M[y][x] = v ? 1 : 0; F[y][x] = 1; } };
  for (const [cy, cx] of [[3, 3], [3, size - 4], [size - 4, 3]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const m = Math.max(Math.abs(x), Math.abs(y)); set(cy + y, cx + x, m !== 2 && m !== 4); }
  for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  if (ver > 1) { const c = size - 7; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(c + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1); }
  const fmt = mask => { let r = mask; for (let i = 0; i < 10; i++) r = r << 1 ^ (r >> 9) * 0x537; const f = (mask << 10 | r) ^ 0x5412, b = i => f >> i & 1;
    for (let i = 0; i <= 5; i++) set(i, 8, b(i)); set(7, 8, b(6)); set(8, 8, b(7)); set(8, 7, b(8)); for (let i = 9; i < 15; i++) set(8, 14 - i, b(i));
    for (let i = 0; i < 8; i++) set(8, size - 1 - i, b(i)); for (let i = 8; i < 15; i++) set(size - 15 + i, 8, b(i)); set(size - 8, 8, 1); };
  fmt(0); let k = 0;
  for (let r = size - 1; r > 0; r -= 2) { if (r === 6) r = 5; for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) { const x = r - j, y = (r + 1 & 2) === 0 ? size - 1 - v : v; if (!F[y][x] && k < out.length * 8) { M[y][x] = out[k >> 3] >> 7 - (k & 7) & 1; k++; } } }
  const fn = [(y, x) => (x + y) % 2, y => y % 2, (y, x) => x % 3, (y, x) => (x + y) % 3, (y, x) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (y, x) => x * y % 2 + x * y % 3, (y, x) => (x * y % 2 + x * y % 3) % 2, (y, x) => ((x + y) % 2 + x * y % 3) % 2];
  const flip = m => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!F[y][x] && fn[m](y, x) === 0) M[y][x] ^= 1; };
  const score = () => { let s = 0, dark = 0; const T = M[0].map((_, i) => M.map(r => r[i])); for (const A of [M, T]) for (const r of A) { let run = 1; for (let i = 1; i <= size; i++) { if (r[i] === r[i - 1]) run++; else { if (run >= 5) s += run - 2; run = 1; } } const t = r.join(''); for (const p of ['00001011101', '10111010000']) for (let i = t.indexOf(p); i >= 0; i = t.indexOf(p, i + 1)) s += 40; }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { dark += M[y][x]; if (y && x && M[y][x] === M[y - 1][x] && M[y][x] === M[y][x - 1] && M[y][x] === M[y - 1][x - 1]) s += 3; } return s + Math.floor(Math.abs(dark * 20 / size / size - 10)) * 10; };
  let best = 0, bs = 1e9; for (let m = 0; m < 8; m++) { flip(m); fmt(m); const s = score(); if (s < bs) { bs = s; best = m; } flip(m); } flip(best); fmt(best);
  return M;
};

// ورقة A4 بالطول، 210×297 مم: الوجه بيتعلّق عالباب، والقفا خطوات التفعيل. s: كم نقطة بالمليمتر
const WA = 'M12 2.2a9.8 9.8 0 0 0-8.4 14.8L2.2 21.8l4.9-1.3A9.8 9.8 0 1 0 12 2.2zm0 17.8a8 8 0 0 1-4.1-1.1l-.3-.2-2.9.8.8-2.8-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1l-.8.9c-.1.2-.3.2-.5.1a6.5 6.5 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1c0 1.2.9 2.4 1 2.6.1.2 1.8 2.7 4.3 3.8 1.6.7 2.2.7 3 .6.5-.1 1.4-.6 1.6-1.2.2-.6.2-1.1.1-1.2l-.5-.4z';
const PQ = { x: 41, y: 108, w: 128, p: 9.5 }, NAVY = '#14235c', pics = {}, pimg = async u => pics[u] ||= await (async () => { const i = new Image(); i.src = u; await i.decode(); return i; })();
async function posterFonts() {
  if (!$('#pf')) { const l = document.createElement('link'); l.id = 'pf'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Changa:wght@600;700&family=Tajawal:wght@500;700&display=swap'; await new Promise(r => { l.onload = l.onerror = r; setTimeout(r, 6000); document.head.append(l); }); }
  await Promise.all(['700 20px Changa', '500 20px Tajawal', '700 20px Tajawal'].map(f => document.fonts.load(f, 'صوّر developed 0123'))).catch(() => {});
}
// مربّعات الكود بالمليمتر، كل صف منجمّع
function modules(url) { const m = qrMatrix(url), n = m.length, q = (PQ.w - 2 * PQ.p) / n, o = []; m.forEach((r, y) => { for (let i = 0; i < n; i++) if (r[i]) { let j = i; while (r[j + 1]) j++; o.push([PQ.x + PQ.p + i * q, PQ.y + PQ.p + y * q, (j - i + 1) * q, q + .03]); i = j; } }); return o; }
async function posterSide(back, s, code, name) {
  await posterFonts(); const c = document.createElement('canvas'); c.width = Math.round(210 * s); c.height = Math.round(297 * s); const x = c.getContext('2d'); x.scale(s, s); x.fillStyle = '#fff'; x.fillRect(0, 0, 210, 297); x.textBaseline = 'middle';
  const tx = (v, X, y, z, max, o = {}) => { x.direction = o.ltr ? 'ltr' : 'rtl'; x.textAlign = o.al || 'center'; x.fillStyle = o.col || NAVY; const f = n => x.font = `${o.w || 700} ${n}px ${o.f || 'Changa'}, "Noto Sans Arabic", Tahoma, sans-serif`; f(z); const m = x.measureText(v).width; if (m > max) f(z * max / m); if (v) x.fillText(v, X, y); return Math.min(m, max); };
  const box = (X, y, w, hh, r, col) => { x.fillStyle = col; x.beginPath(); x.roundRect(X, y, w, hh, r); x.fill(); }, TJ = { f: 'Tajawal' };
  if (!back) {
    const g = x.createLinearGradient(210, 0, 0, 90); g.addColorStop(0, '#0d86c2'); g.addColorStop(.55, '#12397f'); g.addColorStop(1, NAVY); x.fillStyle = g; x.fillRect(0, 0, 210, 84);
    const lg = await pimg('/logo-print.webp'), wh = document.createElement('canvas'); wh.width = wh.height = 756; { const q = wh.getContext('2d'); q.drawImage(lg, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff'; q.fillRect(0, 0, 756, 756); } x.drawImage(wh, 126.7, 6.7, 70.6, 70.6); x.drawImage(lg, 127.5, 7.5, 69, 69); tx(t('o_title'), 65, 35, 25, 112, { col: '#fff' }); tx(t('o_sub'), 65, 57, 10, 112, { col: '#fff', ...TJ });
    tx(t('o_big'), 105, 97, 13, 178); box(PQ.x - 2, PQ.y - 2, PQ.w + 4, PQ.w + 4, 7, '#f5b942'); box(PQ.x, PQ.y, PQ.w, PQ.w, 5, '#fff');
    if (code) { x.fillStyle = '#000'; for (const [a, b, w, hh] of modules(location.origin + '/b/' + code)) x.fillRect(a, b, w, hh); }
    if (name) tx(name, 105, 249, 11, 180); else if (t('o_name')) { const w = tx(t('o_name') + ':', 188, 249, 10, 40, { al: 'right', ...TJ }); x.strokeStyle = '#8b97b8'; x.lineWidth = .4; x.setLineDash([1, 1.2]); x.beginPath(); x.moveTo(188 - w - 4, 252.5); x.lineTo(22, 252.5); x.stroke(); x.setLineDash([]); }
  } else {
    box(0, 0, 210, 38, 0, NAVY); tx(t('o_how'), 105, 19, 18, 186, { col: '#fff' }); let y = 50;
    ['o_s1', 'o_s2', 'o_s3'].map(t).filter(Boolean).forEach((v, i) => { const l = lines(v, 152, 10.8), hh = Math.max(20, l.length * 12.6), m = y + hh / 2; x.fillStyle = '#f5b942'; x.beginPath(); x.arc(182, m, 9, 0, 7); x.fill(); tx(String(i + 1), 182, m + .6, 11, 14); l.forEach((q, k) => tx(q, 167, m + (k - (l.length - 1) / 2) * 12.6, 10.8, 152, { al: 'right', ...TJ })); y += hh + 6; });
    const ren = lines(t('o_ren'), 162, 8.8), bh = 20 + ren.length * 10.5; box(16, y, 178, bh, 6, '#eef3fa'); tx(t('o_term'), 105, y + 10, 10.5, 166); ren.forEach((v, i) => tx(v, 105, y + 22 + i * 10.5, 8.8, 166, { w: 500, ...TJ })); y += bh + 12;
    const notes = ['o_1', 'o_2', 'o_3'].map(t).filter(Boolean); if (notes.length) { tx(t('o_notes'), 188, y, 12, 160, { al: 'right' }); y += 13; const gap = Math.min(11.5, (254 - y) / notes.length); for (const v of notes) { x.fillStyle = '#187a4b'; x.beginPath(); x.arc(184.5, y - .4, 3.4, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 1; x.beginPath(); x.moveTo(182.9, y - .4); x.lineTo(184.1, y + .8); x.lineTo(186.2, y - 1.7); x.stroke(); tx(v, 177, y, 9, 158, { al: 'right', ...TJ }); y += gap; } }
  }
  function lines(v, max, z) { x.font = `700 ${z}px Tajawal, "Noto Sans Arabic", Tahoma, sans-serif`; const o = []; let l = ''; for (const w of v.split(' ')) { if (l && x.measureText(l + ' ' + w).width > max) { o.push(l); l = w; } else l = l ? l + ' ' + w : w; } return [...o, l].slice(0, 3); }
  // تحت بالنص، بالوجه والقفا: developed by + لوغو ومضة + الموقع، وبعدها واتساب والرقم
  const wd = (v, z) => { x.font = `700 ${z}px Tajawal, "Noto Sans Arabic", Tahoma, sans-serif`; return v ? x.measureText(v).width : 0; }, O = { ltr: 1, al: 'left', ...TJ }, dv = t('o_dev'), st = t('o_site'), ph = t('o_phone'); x.fillStyle = '#d5deec'; x.fillRect(16, 259, 178, .3);
  const yy = ph ? 269 : 276, a = wd(dv, 7.5), b = wd(st, 7.5); if (dv || st) { let X = 105 - (a + b + 13 + (dv ? 3 : 0) + (st ? 3 : 0)) / 2; if (dv) { tx(dv, X, yy, 7.5, 80, O); X += a + 3; } x.save(); x.beginPath(); x.roundRect(X, yy - 6.8, 13, 13, 2.6); x.clip(); x.drawImage(await pimg('/wamdah.png'), X, yy - 6.8, 13, 13); x.restore(); tx(st, X + 16, yy, 7.5, 80, O); }
  if (ph) { const w = wd(ph, 9.5), X = 105 - (w + 13) / 2, y = dv || st ? 284.5 : 276; x.save(); x.translate(X, y - 5.4); x.scale(10 / 24, 10 / 24); x.fillStyle = '#12733c'; x.fill(new Path2D(WA)); x.restore(); tx(ph, X + 13, y, 9.5, 120, O); }
  return c;
}
// الوجه والقفا صورة وحدة لكل الملف، والكود مرسوم فوقها، فالملف بيبقى خفيف والكود نضيف
async function posterPdf(codes, both, name) {
  const te = new TextEncoder(), parts = [], at = [], K = 72 / 25.4, PW = 595.276, PH = 841.89; let len = 0;
  const put = b => { if (typeof b === 'string') b = te.encode(b); parts.push(b); len += b.length; }, obj = (n, head, data) => { at[n] = len; put(`${n} 0 obj\n${head}`); if (data) { put('\nstream\n'); put(data); put('\nendstream'); } put('\nendobj\n'); };
  const pages = codes.flatMap(c => both ? [[c, 0], [c, 1]] : [[c, 0]]); put('%PDF-1.4\n'); obj(1, '<</Type/Catalog/Pages 2 0 R/ViewerPreferences<</PrintScaling/None/Duplex/DuplexFlipLongEdge>>>>'); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => 6 + i * 2 + ' 0 R').join(' ')}]>>`); obj(5, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>');
  for (const i of [0, 1]) { if (i && !both) { obj(4, '<<>>'); continue; } const c = await posterSide(i, 300 / 25.4, null, name), j = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .93))).arrayBuffer()); obj(3 + i, `<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>`, j); }
  pages.forEach(([c, i], n) => { const s = te.encode(`q ${PW} 0 0 ${PH} 0 0 cm /I Do Q` + (i ? '' : '\n0 g\n' + modules(location.origin + '/b/' + c).map(([a, b, w, hh]) => `${(a * K).toFixed(2)} ${(PH - (b + hh) * K).toFixed(2)} ${(w * K).toFixed(2)} ${(hh * K).toFixed(2)} re`).join('\n') + `\nf\n.45 g BT /F 7 Tf ${(PQ.x * K + 6).toFixed(1)} ${(PH - (PQ.y + PQ.w - 2) * K).toFixed(1)} Td (${c}) Tj ET`)), k = 6 + n * 2; obj(k, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PW} ${PH}]/Contents ${k + 1} 0 R/Resources<</XObject<</I ${3 + i} 0 R>>/Font<</F 5 0 R>>>>>>`); obj(k + 1, `<</Length ${s.length}>>`, s); });
  const n = 6 + pages.length * 2, x0 = len; put(`xref\n0 ${n}\n0000000000 65535 f \n${at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${n}/Root 1 0 R>>\nstartxref\n${x0}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
const saveBlob = (b, n) => { const a = document.createElement('a'), u = URL.createObjectURL(b); a.href = u; a.download = n; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
A.posterPrint = async d => saveBlob(await posterPdf([d.code], 0, d.name), 'meen-albab.pdf');
A.posterSave = async d => { const c = await posterSide(0, 8, d.code, d.name); saveBlob(await new Promise(r => c.toBlob(r, 'image/png')), 'meen-albab.png'); };

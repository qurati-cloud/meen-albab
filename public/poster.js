// ورقة A4 بالطول، 210×297 مم: الوجه بيتعلّق عالباب، والقفا خطوات التفعيل. s: كم نقطة بالمليمتر
const PQ = { x: 45, y: 96, w: 120, p: 9 }, NAVY = '#14235c', pics = {}, pimg = async u => pics[u] ||= await (async () => { const i = new Image(); i.src = u; await i.decode(); return i; })();
async function posterFonts() {
  if (!$('#pf')) { const l = document.createElement('link'); l.id = 'pf'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Changa:wght@600;700&family=Tajawal:wght@500;700&display=swap'; await new Promise(r => { l.onload = l.onerror = r; setTimeout(r, 6000); document.head.append(l); }); }
  await Promise.all(['700 20px Changa', '500 20px Tajawal', '700 20px Tajawal'].map(f => document.fonts.load(f, 'صوّر'))).catch(() => {});
}
// مربّعات الكود بالمليمتر، كل صف منجمّع
function modules(url) { const m = qrMatrix(url), n = m.length, q = (PQ.w - 2 * PQ.p) / n, o = []; m.forEach((r, y) => { for (let i = 0; i < n; i++) if (r[i]) { let j = i; while (r[j + 1]) j++; o.push([PQ.x + PQ.p + i * q, PQ.y + PQ.p + y * q, (j - i + 1) * q, q + .03]); i = j; } }); return o; }
async function posterSide(back, s, code, name) {
  await posterFonts(); const c = document.createElement('canvas'); c.width = Math.round(210 * s); c.height = Math.round(297 * s); const x = c.getContext('2d'); x.scale(s, s); x.fillStyle = '#fff'; x.fillRect(0, 0, 210, 297); x.textBaseline = 'middle';
  const tx = (v, X, y, z, max, o = {}) => { x.direction = o.ltr ? 'ltr' : 'rtl'; x.textAlign = o.al || 'center'; x.fillStyle = o.col || NAVY; const f = n => x.font = `${o.w || 700} ${n}px ${o.f || 'Changa'}, "Noto Sans Arabic", Tahoma, sans-serif`; f(z); const m = x.measureText(v).width; if (m > max) f(z * max / m); if (v) x.fillText(v, X, y); return Math.min(m, max); };
  const box = (X, y, w, hh, r, col) => { x.fillStyle = col; x.beginPath(); x.roundRect(X, y, w, hh, r); x.fill(); }, TJ = { f: 'Tajawal' };
  if (!back) {
    const g = x.createLinearGradient(210, 0, 0, 80); g.addColorStop(0, '#0d86c2'); g.addColorStop(.55, '#12397f'); g.addColorStop(1, NAVY); x.fillStyle = g; x.fillRect(0, 0, 210, 72);
    x.drawImage(await pimg('/app-icon-512.png'), 150, 12, 48, 48); tx(t('o_title'), 144, 29, 27, 132, { col: '#fff', al: 'right' }); tx(t('o_sub'), 144, 52, 10.5, 132, { col: '#fff', al: 'right', ...TJ });
    tx(t('o_big'), 105, 84.5, 12.3, 170); box(PQ.x - 2, PQ.y - 2, PQ.w + 4, PQ.w + 4, 7, '#f5b942'); box(PQ.x, PQ.y, PQ.w, PQ.w, 5, '#fff');
    if (code) { x.fillStyle = '#000'; for (const [a, b, w, hh] of modules(location.origin + '/b/' + code)) x.fillRect(a, b, w, hh); }
    let y = 230; for (const k of ['o_1', 'o_2', 'o_3']) { const v = t(k); if (!v) continue; x.font = '700 9px Tajawal, "Noto Sans Arabic", Tahoma, sans-serif'; const w = Math.min(x.measureText(v).width, 160); tx(v, 105 - 5, y, 9, 160, TJ); x.fillStyle = '#187a4b'; x.beginPath(); x.arc(105 - 5 + w / 2 + 8, y - .4, 3.4, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 1; x.beginPath(); const q = 105 - 5 + w / 2 + 8; x.moveTo(q - 1.6, y - .4); x.lineTo(q - .4, y + .8); x.lineTo(q + 1.7, y - 1.7); x.stroke(); y += 12.5; }
    if (name) tx(name, 105, 269.5, 11, 180); else if (t('o_name')) { const w = tx(t('o_name') + ':', 188, 270, 9, 40, { al: 'right', ...TJ }); x.strokeStyle = '#8b97b8'; x.lineWidth = .4; x.setLineDash([1, 1.2]); x.beginPath(); x.moveTo(188 - w - 4, 273); x.lineTo(22, 273); x.stroke(); x.setLineDash([]); }
  } else {
    box(0, 0, 210, 46, 0, NAVY); tx(t('o_how'), 105, 23, 19, 186, { col: '#fff' }); let y = 76; ['o_s1', 'o_s2', 'o_s3'].map(t).filter(Boolean).forEach((v, i) => { x.fillStyle = '#f5b942'; x.beginPath(); x.arc(182, y, 10, 0, 7); x.fill(); tx(String(i + 1), 182, y + .6, 12, 16); wrap(v, 166, y, 152); y += 38; });
    box(16, y - 8, 178, 62, 6, '#eef3fa'); tx(t('o_term'), 105, y + 9, 11, 166); const l = lines(t('o_ren'), 162, 9.2); l.forEach((v, i) => tx(v, 105, y + 25 + i * 11.5, 9.2, 166, { w: 500, ...TJ }));
  }
  function lines(v, max, z) { x.font = `700 ${z}px Tajawal, "Noto Sans Arabic", Tahoma, sans-serif`; const o = []; let l = ''; for (const w of v.split(' ')) { if (l && x.measureText(l + ' ' + w).width > max) { o.push(l); l = w; } else l = l ? l + ' ' + w : w; } return [...o, l].slice(0, 3); }
  function wrap(v, X, y, max) { const l = lines(v, max, 11.5); l.forEach((r, i) => tx(r, X, y + (i - (l.length - 1) / 2) * 13.5, 11.5, max, { al: 'right', ...TJ })); }
  const O = { ltr: 1, al: 'left', ...TJ }, m = 286; x.fillStyle = '#d5deec'; x.fillRect(16, 278.5, 178, .3); let a = 16; if (t('o_dev')) a += tx(t('o_dev'), a, m, 6.5, 60, O) + 3; if (t('o_dev') || t('o_site')) { x.drawImage(await pimg('/wamdah.png'), a, m - 5.5, 11, 11); a += 14; } tx(t('o_site'), a, m, 6.5, 60, O); if (t('o_phone')) tx(t('o_phone'), 194, m, 6.5, 60, { ...O, al: 'right' });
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

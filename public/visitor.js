const CODE = location.pathname.split('/')[2]; let B, unit, photo = null, timer, last;
const label = u => u.kind === 'guard' ? t('v_guard') : u.name || t('v_unit', { 'رقم': u.number });
const paint = (html, sub) => { $('#app').innerHTML = `<header class="top"><img src="/app-icon-192.png" alt=""><div><h1>${esc(B ? B.name : t('app_name'))}</h1><p class="mut">${esc(sub || t('app_name'))}</p></div></header><main>${html}${credit}</main>`; scrollTo(0, 0); };
const adBox = () => !B.ad ? '' : `<div class="card row"><div class="g"><span class="tag ad">${h('a_sponsored')}</span> <b>${esc(B.ad.title)}</b><br><span class="mut">${esc(B.ad.body)}</span></div>${B.ad.phone ? `<a class="btn sec sm" href="tel:${esc(B.ad.phone)}">${h('a_call')}</a>` : ''}</div>`;
const norm = s => String(s).toLowerCase().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064b-\u0652]/g, '').trim();
function list(q = '') {
  const n = norm(q), us = B.units.filter(u => !n || norm(label(u)).includes(n)), by = {}; us.forEach(u => (by[u.floor] ??= []).push(u));
  let o = Object.keys(by).map(Number).sort((a, b) => a - b).map(f => `<h2>${esc(floorName(f))}</h2><div class="units">${by[f].map(u => u.on ? `<button data-a="pick" data-id="${u.id}">${esc(label(u))}</button>` : `<button class="off" disabled>${esc(label(u))}<small>${h('v_off')}</small></button>`).join('')}</div>`).join('');
  if (B.hidden && /^\S{1,10}$/.test(n) && !B.units.some(u => u.number === n)) o += `<button class="full sec" style="margin-top:14px" data-a="find" data-n="${esc(n)}">${h('v_hidden_btn')} (${esc(n)})</button>`;
  return o || `<p class="mut" style="margin-top:16px">${h('v_nomatch')}</p>`;
}
function home() { clearTimeout(timer); unit = null; photo = null; paint(`<h2 style="margin-top:4px">${h('v_pick')}</h2><input id="q" type="search" aria-label="${h('v_search')}" placeholder="${h('v_search')}"><div id="l">${list()}</div><div style="margin-top:22px">${adBox()}</div>`); $('#q').oninput = e => $('#l').innerHTML = list(e.target.value); }
function ask() {
  const needs = unit.need && B.photo && !photo;
  paint(`<div class="card stack">${B.photo ? `<h3>${h('v_photo_ask')}</h3>${photo ? `<img class="shot" src="data:image/jpeg;base64,${photo}" alt="">` : ''}<label class="btn sec full" style="margin:0">${h(photo ? 'v_photo_again' : 'v_photo_btn')}<input type="file" id="f" accept="image/*" capture="user" hidden></label><p class="mut">${needs ? `<b>${h('v_photo_need')}</b> ` : ''}${h('v_photo_note', { 'ساعات': B.hours })}</p>` : ''}
  <button class="big full" data-a="ring" ${needs ? 'disabled' : ''}>${h(photo || !B.photo || unit.need ? 'v_ring' : 'v_ring_nophoto')}</button></div>
  ${B.parcel ? `<div class="card"><button class="sec full" data-a="parcel">${h('v_parcel')}</button><p class="mut" style="margin:8px 0 0">${h('v_parcel_note')}</p></div>` : ''}<button class="sec full" data-a="home">${h('v_back')}</button>`, label(unit));
  if ($('#f')) $('#f').onchange = async e => { const f = e.target.files[0]; if (f) try { photo = await shrink(f); ask(); } catch { toast(t('err_any'), 1); } };
}
async function shrink(file) {
  const u = URL.createObjectURL(file), i = new Image(); i.src = u; await i.decode(); URL.revokeObjectURL(u);
  let side = 560, q = .6, out; do { const s = Math.min(1, side / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, i.naturalWidth * s | 0); c.height = Math.max(1, i.naturalHeight * s | 0); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); out = c.toDataURL('image/jpeg', q).split(',')[1]; q -= .1; side -= 80; } while (out.length > 70000 && q > .2); return out;
}
A.pick = d => { unit = B.units.find(u => u.id == d.id); photo = null; ask(); };
A.find = async d => { unit = await api(`v/${CODE}/find`, { number: d.n }); photo = null; ask(); };
A.home = async () => { home(); }; A.again = () => ask();
A.guard = () => { unit = B.units.find(u => u.kind === 'guard'); photo = null; ask(); };
async function go(kind) { last = await api(`v/${CODE}/ring`, { unit: unit.id, kind, photo }); photo = null; if (kind === 'parcel') state('📦', 'v_parcel_sent', '', `<button class="sec full" data-a="home">${h('v_back')}</button>`); else { state('🔔', 'v_ringing', 'v_wait', '', 1); poll(); } }
A.ring = () => go('ring'); A.parcel = () => go('parcel');
const state = (ic, k, sub, btns, ringing) => paint(`<div class="card state ${ringing ? 'ringing' : ''}" role="status"><span class="bell" aria-hidden="true">${ic}</span><strong>${h(k)}</strong>${sub ? `<p class="mut">${h(sub)}</p>` : ''}</div><div class="stack">${btns || ''}</div>${adBox()}`, label(unit));
const after = () => { const g = B.units.find(u => u.kind === 'guard' && u.on && u.id !== unit.id); return `<button class="full" data-a="again">${h('v_again')}</button>${g ? `<button class="sec full" data-a="guard">${h('v_try_guard')}</button>` : ''}<button class="sec full" data-a="home">${h('v_back')}</button>`; };
function poll(slow) { clearTimeout(timer); const mine = last; timer = setTimeout(async () => {
  let r; try { r = await api('v/ring/' + mine.token); } catch { if (mine === last && unit) poll(slow); return; } if (mine !== last || !unit) return;
  if (r.reply === 'who') { state('👋', 'v_who_ask', '', `<form data-f="who" class="card"><label>${h('v_who_field')}<input name="note" maxlength="40" required autocomplete="name"></label><button class="full">${h('v_send')}</button></form>`); return; }
  if (r.reply) return state('✅', 'r_' + r.reply, '', after());
  if (r.left <= 0 && !slow) { mine.until = Date.now() + 120000; state('🔕', 'v_noanswer', '', after()); slow = 1; }
  if (!slow || Date.now() < mine.until) poll(slow);
}, slow ? 5000 : 2500); }
A.who = async v => { await api('v/ring/' + last.token, v); state('🔔', 'v_who_sent', '', '', 1); last.until = Date.now() + 120000; poll(1); };
(async () => { await loadTexts(); try { B = await api('v/' + CODE); home(); } catch (e) { paint(`<div class="card state"><strong>${esc(errText(e))}</strong></div>`); } })();

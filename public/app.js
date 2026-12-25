const app = $('#app'); let S, tab = 'rings', rings = [], off = 0, info, man, fam, invite, sig = '', photos = {};
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const head = (a, b) => `<header class="top"><img src="/app-icon-192.png" alt=""><div><h1>${esc(a)}</h1><p class="mut">${esc(b)}</p></div></header>`;
const ulink = u => location.origin + '/app#u=' + u;
// ---- النغمات ----
let ac, ringT; const wake = () => { try { ac ??= new (window.AudioContext || webkitAudioContext)(); ac.resume(); } catch {} };
document.addEventListener('pointerdown', wake);
const note = (f, at, len, type = 'sine', v = .5) => { const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + at; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(v, s + .015); g.gain.exponentialRampToValueAtTime(.001, s + len); o.connect(g).connect(ac.destination); o.start(s); o.stop(s + len + .05); };
const TONES = { 1() { note(659, 0, 1.2); note(1318, 0, .7, 'sine', .15); note(523, .6, 1.5); note(1046, .6, .8, 'sine', .15); }, 2() { for (let i = 0; i < 14; i++) note(i % 2 ? 960 : 770, i * .07, .09, 'square', .16); }, 3() { [523, 659, 784, 1046].forEach((f, i) => note(f, i * .22, 1, 'triangle', .35)); } };
const play = n => { wake(); if (ac && ac.state !== 'closed') (TONES[n || store.get('mb_tone') || 1] || TONES[1])(); };
const stopRing = () => { clearInterval(ringT); ringT = null; navigator.vibrate?.(0); };
function ringLoop(on) { if (!on) return stopRing(); if (ringT) return; const f = () => { play(); navigator.vibrate?.([700, 300, 700]); }; f(); ringT = setInterval(f, 2400); }
// ---- الدخول ----
function readLink(s) { const m = String(s).match(/[#&?]([um])=([\w-]{10,60})/); return m && { type: m[1], token: m[2] }; }
A.paste = v => { const l = readLink(v.link); if (!l) return toast(t('a_badlink'), 1); history.replaceState(null, '', '/app#' + l.type + '=' + l.token); return start(); };
A.join = async v => { if (invite.known && invite.type === 'u' && !confirm(t('a_switch', { 'المكان': invite.place }))) { history.replaceState(null, '', '/app'); return boot(); } const r = await api('a/join', { type: invite.type, token: invite.token, name: v.name, ...(v.code != null && { code: v.code }) }); setTok(r.token); if (r.handoff) store.set('mb_h', r.handoff); history.replaceState(null, '', '/app'); await boot(); };
const setTok = x => { TOKEN = x; store.set('mb_t', x); };
async function start() {
  invite = readLink(location.hash); TOKEN = store.get('mb_t'); const ho = new URLSearchParams(location.search).get('h');
  if (!TOKEN && ho) { try { setTok((await api('a/handoff', { handoff: ho })).token); } catch {} }
  if (TOKEN && !invite) return boot();
  if (!invite) { app.innerHTML = head(t('app_name'), t('app_tag')) + `<main><div class="card"><p>${h('a_nolink')}</p><form data-f="paste"><label>${h('a_nolink_field')}<input name="link" dir="ltr" required></label><button class="full">${h('a_open')}</button></form></div>${ios ? '' : instCard()}${credit}</main>`; return; }
  try { const i = await api('a/invite', invite);
    if (i.same || i.merge || (i.known && invite.type === 'm' && confirm(t('a_switch', { 'المكان': [i.unit, i.building].filter(Boolean).join('، ') })))) return await A.join({});
    if (i.known && invite.type === 'm') { history.replaceState(null, '', '/app'); return boot(); } Object.assign(invite, { known: i.known, place: [i.unit, i.building].filter(Boolean).join('، ') }); const title = invite.type === 'm' ? h('a_welcome_m', { 'البناية': i.building }) : h('a_welcome', { 'الشقة': i.unit, 'البناية': i.building }), byName = `<form data-f="join"><label>${h('a_yourname')}<input name="name" maxlength="40" required autocomplete="name"></label><button class="full">${h('a_join')}</button></form>`;
    app.innerHTML = head(t('app_name'), i.building) + `<main><div class="card"><h3>${title}</h3>${invite.type === 'm' ? byName : `<form data-f="join"><label>${h('a_code')}<input name="code" class="pin" inputmode="numeric" maxlength="6" required autocomplete="one-time-code"></label><button class="full">${h('a_codebtn')}</button></form><details style="margin-top:14px"><summary>${h('a_nocode')}</summary>${byName}</details>`}</div>${credit}</main>`; }
  catch (e) { app.innerHTML = head(t('app_name'), '') + `<main><div class="card state"><strong>${esc(errText(e))}</strong></div>${credit}</main>`; }
}
async function boot() {
  try { S = await api('a/state'); } catch (e) { if (e.status === 401) { setTok(null); store.set('mb_h', null); history.replaceState(null, '', '/app'); return start(); } app.innerHTML = head(t('app_name'), '') + `<main><div class="card state"><strong>${esc(errText(e))}</strong></div></main>`; return setTimeout(boot, 6000); }
  if (ios && !standalone && store.get('mb_h')) $('#mf').href = '/manifest.webmanifest?h=' + store.get('mb_h');
  if (standalone) store.set('mb_h', null);
  if (canPush && Notification.permission === 'granted') subscribe().catch(console.error);
  if (S.manager && !S.unit) tab = 'manage'; await load(); sig = ''; draw(); loop();
}
async function load() { if (!S.approved) return; if (tab === 'rings' || S.unit) await getRings(); if (tab === 'notices' || tab === 'contacts') info = await api('a/info'); if (tab === 'manage') man = await api('a/m/list'); if (tab === 'settings') fam = (await api('a/family')).devices; }
async function getRings() { if (!S.unit) return; const r = await api('a/rings'); rings = r.rings; off = r.now - Date.now(); }
const liveRing = () => rings.find(r => !r.reply && Date.now() + off - r.created < (r.note ? 180 : Math.max(S.ring_seconds, 60) + 30) * 1000);
let lp; function loop() { clearTimeout(lp); lp = setTimeout(async () => { if (!document.hidden) try { if (!S.approved) { const n = await api('a/state'); if (n.approved) { return boot(); } } else if (S.unit) { await getRings(); tick(); } } catch (e) { if (e.status === 401) return boot(); } loop(); }, S.approved ? 5000 : 8000); }
function tick() { const l = liveRing(), up = l && l.kind === 'ring'; const k = JSON.stringify(rings) + (l ? l.id : ''); ringLoop(up && Date.now() + off - l.created < S.ring_seconds * 1000 && S.mute_until < Date.now()); if (k !== sig) { sig = k; drawLive(); if (tab === 'rings') drawTab(); } }
navigator.serviceWorker?.addEventListener('message', async e => { if (!S?.approved) return S && boot(); if (e.data.t === 'ring') { await getRings(); tick(); } if (e.data.t === 'info') { await load(); drawTab(); } });
document.addEventListener('visibilitychange', async () => { if (document.hidden) stopRing(); else if (S?.unit) try { await getRings(); tick(); } catch {} });
async function subscribe() { const reg = await navigator.serviceWorker.ready; let s = await reg.pushManager.getSubscription(); if (!s) { const k = Uint8Array.from(atob(S.vapid.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); } await api('a/push', { sub: s.toJSON() }); S.hasPush = true; }
A.push = async () => { const p = await Notification.requestPermission(); if (p !== 'granted') return toast(t('a_push_denied'), 1); await subscribe(); toast(t('a_push_ok')); draw(); };
A.test = async () => { play(); if (canPush && Notification.permission === 'granted') await api('a/test', {}); };
// ---- الشاشات ----
function setup() {
  let o = ''; if (ios && !standalone) o += `<div class="card"><h3>${h('a_ios_t')}</h3><ol><li>${h('a_ios1')}</li><li>${h('a_ios2')}</li><li>${h('a_ios3')}</li></ol></div>`;
  else if (canPush && Notification.permission !== 'granted') o += `<div class="card"><h3>${h('a_push_t')}</h3><p class="mut">${h(Notification.permission === 'denied' ? 'a_push_denied' : 'a_push_b')}</p>${Notification.permission === 'denied' ? '' : `<button class="full" data-a="push">${h('a_push_btn')}</button>`}</div>`;
  return (ios ? '' : instCard()) + o;
}
function draw() {
  const top = head(S.unit ? S.unit.label : S.building, S.unit ? S.building : t('app_name'));
  if (!S.approved) { app.innerHTML = top + `<main><div class="card state"><strong style="font-size:21px">${h('a_waiting')}</strong></div>${setup()}${credit}</main>`; return; }
  const tabs = [S.unit && 'rings', S.notices && 'notices', S.contacts && 'contacts', 'settings', S.manager && 'manage'].filter(Boolean);
  app.innerHTML = top + `<nav>${tabs.map(x => `<button data-a="tab" data-t="${x}" class="${x === tab ? 'on' : ''}">${h('t_' + x)}</button>`).join('')}</nav><main>${S.running ? '' : `<div class="card"><b>${h('v_stopped')}</b></div>`}<div id="live" aria-live="assertive"></div>${setup()}<div id="tab"></div>${credit}</main>`;
  drawLive(); drawTab();
}
A.tab = async d => { tab = d.t; await load(); draw(); };
const who = r => r.kind === 'parcel' ? t('a_parcel') : r.note || t('a_visitor');
function drawLive() { const l = liveRing(), e = $('#live'); if (!e) return; if (!l) { e.innerHTML = ''; return; }
  e.innerHTML = `<div class="card live ${l.kind === 'ring' ? 'ringing' : ''}"><div class="row"><span class="bell" aria-hidden="true">${l.kind === 'ring' ? '🔔' : '📦'}</span><div class="g"><h1>${h(l.kind === 'ring' ? 'p_ring' : 'p_parcel')}</h1>${esc(who(l))} · ${tm(l.created)}</div></div>${l.photo ? `<img class="shot" data-p="${l.id}" alt="">` : ''}<div class="reps">${(l.kind === 'ring' ? ['coming', 'up', 'guard', 'away', 'who'].filter(x => x !== 'who' || !l.note) : ['ok']).map(r => `<button class="${r === 'coming' || r === 'ok' ? '' : 'sec'}" data-a="reply" data-id="${l.id}" data-r="${r}">${h(r === 'ok' ? 'a_ok' : 'r_' + r)}</button>`).join('')}</div></div>`; loadPhotos(); }
A.reply = async d => { stopRing(); await api('a/reply', { id: +d.id, reply: d.r }); await getRings(); tick(); };
function loadPhotos() { $$('img[data-p]').forEach(async i => { const id = i.dataset.p; try { photos[id] ??= URL.createObjectURL(await api('a/photo/' + id, null, 1)); i.src = photos[id]; } catch { i.remove(); } }); }
const opt = (n, c) => `<option value="${n}" ${c === n ? 'selected' : ''}>${n === '' ? '—' : n + ':00'}</option>`; const hours = c => opt('', c ?? '') + Array.from({ length: 24 }, (_, i) => opt(i, c)).join('');
function drawTab() { const e = $('#tab'); if (!e) return; e.innerHTML = { rings: vRings, notices: vNotices, contacts: vContacts, settings: vSettings, manage: vManage }[tab](); loadPhotos(); }
const vRings = () => rings.length ? `<div class="card">${rings.map(r => `<div class="item"><div class="row"><div class="g"><b>${esc(who(r))}</b><br><span class="mut">${tm(r.created)}</span></div><span class="tag ${r.reply ? 'ok' : r.kind === 'ring' ? 'no' : ''}">${r.kind === 'parcel' ? h('p_parcel') : h(r.reply ? 'r_' + r.reply : 'a_missed')}</span></div>${r.photo ? `<img class="shot" style="margin-top:8px" data-p="${r.id}" alt="">` : ''}</div>`).join('')}</div>` : `<div class="card mut">${h('a_norings')}</div>`;
const vNotices = () => info.notices.length ? info.notices.map(n => `<div class="card">${esc(n.body).replace(/\n/g, '<br>')}<div class="mut">${dt(n.created)}</div></div>`).join('') : `<div class="card mut">${h('a_nonotices')}</div>`;
const vContacts = () => info.contacts.length ? `<div class="card">${info.contacts.map(c => `<div class="item row"><div class="g"><b>${esc(c.name)}</b> ${c.sponsored ? `<span class="tag ad">${h('a_sponsored')}</span>` : ''}<br><span class="mut" dir="ltr">${esc(c.phone)}</span></div><a class="btn sm" href="tel:${esc(c.phone)}">${h('a_call')}</a></div>`).join('')}</div>` : `<div class="card mut">${h('a_nocontacts')}</div>`;
function vSettings() { const u = S.unit, muted = S.mute_until > Date.now(), tone = store.get('mb_tone') || '1', rad = (v, k) => `<label class="ck"><input type="radio" name="show_mode" value="${v}" ${u.show_mode === v ? 'checked' : ''}>${h(k)}</label>`;
  return (u ? `<form class="card" data-f="saveUnit">${u.kind === 'unit' ? `<h3>${h('s_show')}</h3>${rad('number', 's_number')}${rad('name', 's_name')}<input name="show_name" maxlength="40" aria-label="${h('s_name')}" placeholder="${h('s_name_f')}" value="${esc(u.show_name)}">${rad('hidden', 's_hidden')}` : '<input type="hidden" name="show_mode" value="number">'}<label class="ck"><input type="checkbox" name="need_photo" ${u.need_photo ? 'checked' : ''}>${h('s_photo')}</label>${u.kind === 'unit' ? `<h3 style="margin-top:14px">${h('s_me')}</h3><label>${h('a_yourname')}<input name="rname" maxlength="40" value="${esc(u.rname)}"></label><label>${h('c_phone')}<input name="rphone" type="tel" dir="ltr" value="${esc(u.rphone)}"></label>` : ''}<button class="full">${h('save')}</button></form>` : '')
  + `<div class="card stack"><h3>${h('s_tone')}</h3>${[1, 2, 3].map(i => `<label class="ck"><input type="radio" name="tone" value="${i}" data-tone ${tone == i ? 'checked' : ''}>${h('s_tone' + i)}</label>`).join('')}<button class="sec full" data-a="test">${h('a_test')}</button>${muted ? `<p><b>${h('s_muted')}</b></p>` : ''}<button class="sec full" data-a="mute" data-v="${muted ? '' : 1}">${h(muted ? 's_unmute' : 's_mute')}</button></div>
  <form class="card" data-f="quiet"><h3>${h('s_quiet')}</h3><div class="grid"><label>${h('s_from')}<select name="quiet_from">${hours(S.quiet_from)}</select></label><label>${h('s_to')}<select name="quiet_to">${hours(S.quiet_to)}</select></label></div><button class="full sec">${h('save')}</button></form>`
  + (u ? `<div class="card"><h3>${h('s_family')}</h3>${fam.map(x => `<div class="item row"><div class="g">${esc(x.name)} ${x.approved ? `<span class="tag ${x.push ? 'ok' : 'no'}">${h(x.push ? 'a_push_ok' : 'a_push_t')}</span>` : ''}</div>${S.owner && !x.me ? (x.approved ? '' : `<button class="sm" data-a="famok" data-id="${x.id}">${h('s_approve')}</button>`) + `<button class="sm dan" data-a="famdel" data-id="${x.id}">${h(x.approved ? 'delete' : 's_reject')}</button>` : ''}</div>`).join('')}<button class="full sec" style="margin-top:12px" data-a="invite">${h('s_invite')}</button></div>` : '') + `<button class="dan full" data-a="leave">${h('s_leave')}</button>`; }
document.addEventListener('change', e => { if (e.target.matches('[data-tone]')) { store.set('mb_tone', e.target.value); play(e.target.value); } });
const refresh = async () => { S = await api('a/state'); await load(); draw(); toast(t('saved')); };
A.saveUnit = async v => { await api('a/settings', v); await refresh(); }; A.quiet = A.saveUnit; A.mute = async d => { await api('a/settings', { mute: d.v ? 1 : 0 }); await refresh(); };
A.famok = async d => { fam = (await api('a/family', { id: +d.id, approve: 1 })).devices; drawTab(); }; A.famdel = async d => { if (!confirm(t('confirm_del'))) return; fam = (await api('a/family', { id: +d.id })).devices; drawTab(); };
A.invite = () => openWa('', t('s_invite_msg', { 'الشقة': S.unit.label, 'الرابط': ulink(S.unitToken), 'الكود': S.unit.code }));
A.leave = async () => { if (!confirm(t('s_leave') + '؟')) return; await api('a/leave', {}); setTok(null); store.set('mb_h', null); S = null; clearTimeout(lp); stopRing(); location.href = '/app'; };
// ---- إدارة البناية ----
window.manageCall = async (op, b) => { man = await api('a/m/' + op, b || {}); if (op === 'rename') { S.building = man.name; draw(); toast(t('saved')); } else drawTab(); };
const vManage = () => `<p class="mut">${h(man.self ? 'm_exp' : 'm_sub', { 'تاريخ': dt(S.paid_until) })}</p>` + manageView(man, S.unit);
A.mlive = async d => { await api('a/m/live', { id: +d.id }); await refresh(); };
(async () => { navigator.serviceWorker?.register('/sw.js').catch(console.error); addEventListener('hashchange', start); await loadTexts(); await start(); })();

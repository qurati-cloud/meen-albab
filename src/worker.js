import '../public/texts.js';
import { b64u, unb64u, newVapid, sendPush, goodEndpoint } from './push.js';

const DAY = 86400000, te = new TextEncoder();
const DEFAULTS = { whatsapp: '', ring_seconds: 40, photo_hours: 24, grace_days: 7, def_price: 5, def_months: 1, trial_days: 30,
  f_photo: 1, f_parcel: 1, f_notices: 1, f_contacts: 1, f_ads: 1 };
const REPLIES = ['coming', 'up', 'guard', 'away', 'who', 'ok'];
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

class Err extends Error { constructor(s, m) { super(m); this.status = s; } }
const bad = (m, s = 400) => { throw new Err(s, m); };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const rnd = (n = 24) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const code = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', te.encode(s)));
const str = (v, max = 80) => String(v ?? '').trim().slice(0, max);
const int = (v, lo, hi, d = lo) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const money = v => Math.min(1e6, Math.max(0, Math.round((Number(v) || 0) * 100) / 100));
const phone = v => str(v, 25).replace(/[^\d+]/g, '');
async function passHash(p, salt) {
  const k = await crypto.subtle.importKey('raw', te.encode(p), 'PBKDF2', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(salt), iterations: 100000 }, k, 256));
}

const db = env => ({
  one: (q, ...a) => env.DB.prepare(q).bind(...a).first(),
  all: async (q, ...a) => (await env.DB.prepare(q).bind(...a).all()).results,
  run: (q, ...a) => env.DB.prepare(q).bind(...a).run(),
  batch: l => env.DB.batch(l.map(([q, ...a]) => env.DB.prepare(q).bind(...a))),
});
async function settings(d) {
  const o = { ...DEFAULTS };
  for (const r of await d.all('SELECT key,value FROM settings WHERE key LIKE ?', 'cfg_%')) { const k = r.key.slice(4); if (k in DEFAULTS) o[k] = typeof DEFAULTS[k] === 'number' ? Number(r.value) : r.value; }
  return o;
}
const setKey = (d, k, v) => d.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);
async function text(d, k, vars = {}) {
  const r = await d.one('SELECT value FROM texts WHERE key=?', k);
  const s = r ? r.value : (globalThis.MB_TEXTS.find(x => x[0] === k) || [])[2] || '';
  return s.replace(/\{([^}]+)\}/g, (m, n) => vars[n] ?? m);
}
async function vapid(d) {
  let r = await d.one("SELECT value FROM settings WHERE key='vapid'");
  if (!r) { await d.run("INSERT OR IGNORE INTO settings(key,value) VALUES('vapid',?)", JSON.stringify(await newVapid())); r = await d.one("SELECT value FROM settings WHERE key='vapid'"); }
  return JSON.parse(r.value);
}
// حد للمحاولات: n مرات كل ms
async function limit(d, key, n, ms) {
  const now = Date.now();
  const r = await d.one('INSERT INTO hits(key,n,reset) VALUES(?1,1,?2) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN reset<?3 THEN 1 ELSE n+1 END, reset=CASE WHEN reset<?3 THEN ?2 ELSE reset END RETURNING n', key, now + ms, now);
  if (r.n > n) bad('slow', 429);
}
const running = (b, cfg) => !!b.active && b.paid_until + cfg.grace_days * DAY > Date.now();
async function unitLabel(d, u) { return u.kind === 'guard' ? text(d, 'v_guard') : text(d, 'v_unit', { 'رقم': u.number }); }
function isQuiet(x) {
  if (x.mute_until > Date.now()) return true;
  if (x.quiet_from == null || x.quiet_to == null || x.quiet_from === x.quiet_to) return false;
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Beirut' }).format(new Date()));
  return x.quiet_from < x.quiet_to ? h >= x.quiet_from && h < x.quiet_to : h >= x.quiet_from || h < x.quiet_to;
}
async function pushTo(d, devices, data, origin) {
  const list = devices.filter(x => x.push); if (!list.length) return;
  const v = await vapid(d);
  await Promise.all(list.map(async x => { try {
    const s = await sendPush(JSON.parse(x.push), data, v, origin);
    if (s === 404 || s === 410) await d.run('UPDATE devices SET push=NULL WHERE id=?', x.id);
    else if (s >= 400) console.log('push', s);
  } catch (e) { console.log('push', e.message); } }));
}
async function ringPush(d, ring, origin) {
  const u = await d.one('SELECT * FROM units WHERE id=?', ring.unit_id); if (!u) return;
  const dev = (await d.all('SELECT * FROM devices WHERE unit_id=? AND approved=1', u.id)).filter(x => !isQuiet(x));
  const p = ring.kind === 'parcel' ? 'p_parcel' : 'p_ring';
  await pushTo(d, dev, { t: 'ring', id: ring.id, title: await text(d, p), body: await text(d, p + '_b', { 'الشقة': await unitLabel(d, u) }) }, origin);
}

// ---------- الزائر ----------
async function visitor(req, d, path, body, ip, ctx, origin) {
  const cfg = await settings(d);
  let m;
  if ((m = path.match(/^\/api\/v\/ring\/([\w-]{20,})$/))) {
    const r = await d.one('SELECT * FROM rings WHERE visitor_token=?', m[1]) || bad('v_badcode', 404);
    if (req.method === 'POST') {
      if (r.reply !== 'who') bad('err_any');
      const note = str(body.note, 40) || bad('err_any');
      await d.run("UPDATE rings SET note=?, reply='' WHERE id=?", note, r.id);
      const dev = (await d.all('SELECT * FROM devices WHERE unit_id=? AND approved=1', r.unit_id)).filter(x => !isQuiet(x));
      ctx.waitUntil(pushTo(d, dev, { t: 'ring', id: r.id, title: await text(d, 'p_ring'), body: await text(d, 'p_who_b', { 'الاسم': note }) }, origin));
      return { ok: 1 };
    }
    // تكرار التنبيه كل 9 ثواني طالما الزائر ناطر
    const age = Date.now() - r.created;
    if (!r.reply && r.kind === 'ring' && age < cfg.ring_seconds * 1000 && r.pushes < 5 && age > r.pushes * 9000) {
      const u = await d.run('UPDATE rings SET pushes=pushes+1 WHERE id=? AND pushes=?', r.id, r.pushes);
      if (u.meta.changes) ctx.waitUntil(ringPush(d, r, origin));
    }
    return { reply: r.reply, left: Math.max(0, cfg.ring_seconds * 1000 - age) };
  }
  m = path.match(/^\/api\/v\/([a-z0-9]{8})(\/find|\/ring)?$/) || bad('not found', 404);
  const b = await d.one('SELECT * FROM buildings WHERE code=?', m[1]) || bad('v_badcode', 404);
  if (!running(b, cfg)) bad('v_stopped', 403);
  if (!m[2]) {
    const us = await d.all("SELECT u.id,u.kind,u.floor,u.number,u.show_mode,u.show_name,u.need_photo,(SELECT COUNT(*) FROM devices x WHERE x.unit_id=u.id AND x.approved=1) AS n FROM units u WHERE building_id=? ORDER BY floor, CAST(number AS INTEGER), number", b.id);
    const hidden = us.some(u => u.show_mode === 'hidden');
    let ad = null;
    if (cfg.f_ads) {
      ad = await d.one("SELECT id,title,body,phone FROM ads WHERE active=1 AND (area='' OR area=?) ORDER BY RANDOM() LIMIT 1", b.area);
      if (ad) { ctx.waitUntil(d.run('UPDATE ads SET views=views+1 WHERE id=?', ad.id)); delete ad.id; }
    }
    return { name: b.name, hidden, ad, photo: !!cfg.f_photo, parcel: !!cfg.f_parcel, hours: cfg.photo_hours,
      units: us.filter(u => u.show_mode !== 'hidden').map(u => ({ id: u.id, kind: u.kind, floor: u.floor, number: u.number, name: u.show_mode === 'name' ? u.show_name : '', need: !!u.need_photo, on: u.n > 0 })) };
  }
  if (m[2] === '/find') {
    await limit(d, 'find:' + ip, 20, 600000);
    const u = await d.one("SELECT id,number,need_photo FROM units WHERE building_id=? AND number=? AND kind='unit'", b.id, str(body.number, 10)) || bad('v_nomatch', 404);
    return { id: u.id, kind: 'unit', number: u.number, name: '', need: !!u.need_photo, on: true };
  }
  if (req.method !== 'POST') bad('not found', 404);
  const u = await d.one('SELECT * FROM units WHERE id=? AND building_id=?', int(body.unit, 0, 1e12), b.id) || bad('v_nomatch', 404);
  const kind = body.kind === 'parcel' ? 'parcel' : 'ring';
  if (kind === 'parcel' && !cfg.f_parcel) bad('err_any');
  let photo = null;
  if (cfg.f_photo && body.photo) {
    if (typeof body.photo !== 'string' || body.photo.length > 160000) bad('err_any', 413);
    try { photo = unb64u(body.photo); } catch { bad('err_any'); }
    if (photo[0] !== 0xff || photo[1] !== 0xd8) bad('err_any');
  }
  if (kind === 'ring' && cfg.f_photo && u.need_photo && !photo) bad('v_photo_need');
  if (!(await d.one('SELECT id FROM devices WHERE unit_id=? AND approved=1 LIMIT 1', u.id))) bad('v_noreach', 409);
  await limit(d, `r1:${ip}:${u.id}`, 3, 60000);
  await limit(d, 'r2:' + ip, 20, 600000);
  await limit(d, 'r3:' + u.id, 12, 600000);
  const token = rnd(), now = Date.now();
  const r = await d.one('INSERT INTO rings(building_id,unit_id,kind,visitor_token,photo,created) VALUES(?,?,?,?,?,?) RETURNING id,unit_id,kind', b.id, u.id, kind, token, photo, now);
  ctx.waitUntil(ringPush(d, r, origin));
  return { token, seconds: cfg.ring_seconds };
}

// ---------- الساكن ومسؤول البناية ----------
async function me(req, d) {
  const t = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  return (t && await d.one('SELECT * FROM devices WHERE token_hash=?', await sha(t))) || bad('auth', 401);
}
const pubUnit = async (d, u) => u && { id: u.id, kind: u.kind, number: u.number, label: await unitLabel(d, u), show_mode: u.show_mode, show_name: u.show_name, need_photo: !!u.need_photo };

async function resident(req, d, path, body, ip, ctx, origin) {
  const cfg = await settings(d), now = Date.now();
  if (path === '/api/a/invite' || path === '/api/a/join') {
    await limit(d, 'join:' + ip, 40, 600000);
    const tok = str(body.token, 60), mgr = body.type === 'm';
    let b, u = null;
    if (mgr) b = await d.one('SELECT * FROM buildings WHERE manager_token=?', tok) || bad('a_badlink', 404);
    else { u = await d.one('SELECT * FROM units WHERE token=?', tok) || bad('a_badlink', 404); b = await d.one('SELECT * FROM buildings WHERE id=?', u.building_id); }
    if (path.endsWith('invite')) return { building: b.name, unit: u && await unitLabel(d, u) };
    const name = str(body.name, 40) || bad('a_yourname');
    if (!mgr && (await d.one('SELECT COUNT(*) AS n FROM devices WHERE unit_id=?', u.id)).n >= 12) bad('err_any', 409);
    const first = !mgr && !(await d.one('SELECT id FROM devices WHERE unit_id=? AND approved=1 LIMIT 1', u.id));
    const t = rnd(), h = rnd();
    await d.run('INSERT INTO devices(building_id,unit_id,manager,owner,approved,name,token_hash,handoff_hash,created) VALUES(?,?,?,?,?,?,?,?,?)', b.id, u && u.id, mgr ? 1 : 0, first ? 1 : 0, mgr ? 1 : 0, name, await sha(t), await sha(h), now);
    if (!mgr) {
      const who = first ? await d.all('SELECT * FROM devices WHERE building_id=? AND manager=1', b.id) : await d.all('SELECT * FROM devices WHERE unit_id=? AND owner=1 AND approved=1', u.id);
      ctx.waitUntil((async () => pushTo(d, who, { t: 'info', title: await text(d, 'app_name'), body: await text(d, 'p_wait') + ' · ' + name }, origin))());
    }
    return { token: t, handoff: h };
  }
  if (path === '/api/a/handoff') { // آيفون: نقل الجلسة من سفاري للتطبيق عالشاشة الرئيسية
    await limit(d, 'hand:' + ip, 20, 600000);
    const x = await d.one('SELECT id FROM devices WHERE handoff_hash=? AND created>?', await sha(str(body.handoff, 60)), now - 7 * DAY) || bad('a_badlink', 404);
    const t = rnd(); await d.run('UPDATE devices SET token_hash=?, handoff_hash=NULL WHERE id=?', await sha(t), x.id);
    return { token: t };
  }
  const x = await me(req, d);
  const b = await d.one('SELECT * FROM buildings WHERE id=?', x.building_id) || bad('auth', 401);
  const u = x.unit_id ? await d.one('SELECT * FROM units WHERE id=?', x.unit_id) : null;
  if (path === '/api/a/leave') { await d.run('DELETE FROM devices WHERE id=?', x.id); return { ok: 1 }; }
  if (path === '/api/a/push') {
    if (body.sub) { if (!goodEndpoint(body.sub.endpoint) || !body.sub.keys) bad('err_any'); await d.run('UPDATE devices SET push=? WHERE id=?', JSON.stringify({ endpoint: str(body.sub.endpoint, 1000), keys: { p256dh: str(body.sub.keys.p256dh, 200), auth: str(body.sub.keys.auth, 100) } }), x.id); }
    return { ok: 1 };
  }
  if (path === '/api/a/state') return {
    approved: !!x.approved, manager: !!x.manager, owner: !!x.owner, name: x.name, building: b.name, running: running(b, cfg), vapid: (await vapid(d)).pub, hasPush: !!x.push,
    unit: x.approved ? await pubUnit(d, u) : null, unitToken: x.approved && u ? u.token : null, code: x.manager ? b.code : null, paid_until: x.manager ? b.paid_until : null,
    quiet_from: x.quiet_from, quiet_to: x.quiet_to, mute_until: x.mute_until, ring_seconds: cfg.ring_seconds, notices: !!cfg.f_notices, contacts: !!cfg.f_contacts };
  if (!x.approved) bad('a_waiting', 403);
  if (path === '/api/a/test') { ctx.waitUntil((async () => pushTo(d, [await d.one('SELECT * FROM devices WHERE id=?', x.id)], { t: 'test', title: await text(d, 'p_ring'), body: await text(d, 'p_test_b') }, origin))()); return { ok: 1 }; }
  if (path === '/api/a/rings') return { now, rings: !u ? [] : await d.all('SELECT id,kind,note,reply,created,photo IS NOT NULL AS photo FROM rings WHERE unit_id=? AND created>? ORDER BY id DESC LIMIT 50', u.id, now - DAY) };
  let m;
  if ((m = path.match(/^\/api\/a\/photo\/(\d+)$/))) {
    const r = u && await d.one('SELECT photo FROM rings WHERE id=? AND unit_id=? AND created>?', +m[1], u.id, now - cfg.photo_hours * 3600000);
    if (!r || !r.photo) bad('not found', 404);
    return new Response(new Uint8Array(r.photo), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
  }
  if (path === '/api/a/reply') {
    if (!u || !REPLIES.includes(body.reply)) bad('err_any');
    await d.run('UPDATE rings SET reply=? WHERE id=? AND unit_id=?', body.reply, int(body.id, 0, 1e12), u.id); return { ok: 1 };
  }
  if (path === '/api/a/info') return {
    notices: cfg.f_notices ? await d.all('SELECT id,body,created FROM notices WHERE building_id=? ORDER BY id DESC LIMIT 30', b.id) : [],
    contacts: cfg.f_contacts ? await d.all("SELECT id,name,phone,sponsored,building_id IS NOT NULL AS own FROM contacts WHERE building_id=?1 OR (building_id IS NULL AND (area='' OR area=?2)) ORDER BY sponsored DESC, own DESC, id", b.id, b.area) : [] };
  if (path === '/api/a/settings') {
    if (u && 'show_mode' in body) {
      const mode = ['number', 'name', 'hidden'].includes(body.show_mode) ? body.show_mode : 'number', nm = str(body.show_name, 40);
      await d.run('UPDATE units SET show_mode=?,show_name=?,need_photo=? WHERE id=?', mode === 'name' && !nm ? 'number' : mode, nm, body.need_photo ? 1 : 0, u.id);
    }
    if ('quiet_from' in body) { const q = v => v === '' || v == null ? null : int(v, 0, 23); await d.run('UPDATE devices SET quiet_from=?,quiet_to=? WHERE id=?', q(body.quiet_from), q(body.quiet_to), x.id); }
    if ('mute' in body) await d.run('UPDATE devices SET mute_until=? WHERE id=?', body.mute ? now + 3600000 : 0, x.id);
    return { ok: 1 };
  }
  if (path === '/api/a/family') {
    if (!u) return { devices: [] };
    if (body.id) {
      const y = await d.one('SELECT * FROM devices WHERE id=? AND unit_id=?', int(body.id, 0, 1e12), u.id) || bad('not found', 404);
      if (!x.owner || y.id === x.id) bad('auth', 403);
      if (body.approve) await d.run('UPDATE devices SET approved=1 WHERE id=?', y.id); else await dropDevice(d, y);
    }
    return { devices: await d.all('SELECT id,name,owner,approved,push IS NOT NULL AS push,id=? AS me FROM devices WHERE unit_id=? ORDER BY id', x.id, u.id) };
  }
  if ((m = path.match(/^\/api\/a\/m\/(\w+)$/))) { if (!x.manager) bad('auth', 403); return manage(d, b, m[1], body, ctx, origin, x); }
  bad('not found', 404);
}
// المسؤول إذا انشال من شقة بيضل مسؤول
const dropDevice = (d, y) => y.manager ? d.run('UPDATE devices SET unit_id=NULL,owner=0 WHERE id=?', y.id) : d.run('DELETE FROM devices WHERE id=?', y.id);

// ---------- إدارة البناية (المسؤول أو الأدمن) ----------
async function manage(d, b, op, body, ctx, origin, x) {
  const unit = async () => await d.one('SELECT * FROM units WHERE id=? AND building_id=?', int(body.id, 0, 1e12), b.id) || bad('not found', 404);
  const count = async () => (await d.one('SELECT COUNT(*) AS n FROM units WHERE building_id=?', b.id)).n;
  if (op === 'generate') {
    const f = int(body.floors, 1, 40), per = int(body.per, 1, 12); if (await count() + f * per > 300) bad('err_any');
    const have = new Set((await d.all('SELECT number FROM units WHERE building_id=?', b.id)).map(r => r.number)); const l = []; let n = 0;
    for (let i = 1; i <= f; i++) for (let j = 0; j < per; j++) { n++; if (!have.has(String(n))) l.push(['INSERT INTO units(building_id,floor,number,token) VALUES(?,?,?,?)', b.id, i, String(n), rnd(15)]); }
    for (let i = 0; i < l.length; i += 50) await d.batch(l.slice(i, i + 50));
  } else if (op === 'addunit') {
    if (await count() >= 300) bad('err_any');
    const guard = body.kind === 'guard', num = guard ? '' : str(body.number, 10) || bad('m_num');
    if (await d.one('SELECT id FROM units WHERE building_id=? AND kind=? AND number=?', b.id, guard ? 'guard' : 'unit', num)) bad('dup', 409);
    await d.run('INSERT INTO units(building_id,kind,floor,number,token) VALUES(?,?,?,?,?)', b.id, guard ? 'guard' : 'unit', guard ? 0 : int(body.floor, -5, 60, 0), num, rnd(15));
  } else if (op === 'delunit') { const u = await unit(); await d.batch([['UPDATE devices SET unit_id=NULL,owner=0 WHERE unit_id=? AND manager=1', u.id], ['DELETE FROM devices WHERE unit_id=?', u.id], ['DELETE FROM rings WHERE unit_id=?', u.id], ['DELETE FROM units WHERE id=?', u.id]]); }
  else if (op === 'resetunit') { const u = await unit(); await d.batch([['UPDATE devices SET unit_id=NULL,owner=0 WHERE unit_id=? AND manager=1', u.id], ['DELETE FROM devices WHERE unit_id=?', u.id], ['DELETE FROM rings WHERE unit_id=?', u.id], ["UPDATE units SET token=?,show_mode='number',show_name='',need_photo=0 WHERE id=?", rnd(15), u.id]]); }
  else if (op === 'live' && x) { const u = await unit(); const first = !(await d.one('SELECT id FROM devices WHERE unit_id=? AND approved=1 AND id<>? LIMIT 1', u.id, x.id)); if (!first) bad('dup', 409); await d.run('UPDATE devices SET unit_id=?,owner=1 WHERE id=?', u.id, x.id); }
  else if (op === 'device') {
    const y = await d.one('SELECT * FROM devices WHERE id=? AND building_id=?', int(body.id, 0, 1e12), b.id) || bad('not found', 404);
    if (body.approve) await d.run('UPDATE devices SET approved=1 WHERE id=?', y.id);
    else if (y.manager && !x) await d.run('DELETE FROM devices WHERE id=?', y.id);
    else await dropDevice(d, y);
  } else if (op === 'notice') {
    const t = str(body.body, 400) || bad('err_any');
    await d.run('INSERT INTO notices(building_id,body,created) VALUES(?,?,?)', b.id, t, Date.now());
    ctx.waitUntil((async () => pushTo(d, (await d.all('SELECT * FROM devices WHERE building_id=? AND approved=1 LIMIT 45', b.id)).filter(y => !isQuiet(y)), { t: 'info', title: await text(d, 'p_notice'), body: t.slice(0, 200) }, origin))());
  } else if (op === 'rename') { b.name = str(body.name, 80) || bad('m_name'); await d.run('UPDATE buildings SET name=? WHERE id=?', b.name, b.id); }
  else if (op === 'delnotice') await d.run('DELETE FROM notices WHERE id=? AND building_id=?', int(body.id, 0, 1e12), b.id);
  else if (op === 'contact') await d.run('INSERT INTO contacts(building_id,name,phone) VALUES(?,?,?)', b.id, str(body.name, 60) || bad('m_c_name'), phone(body.phone) || bad('m_c_phone'));
  else if (op === 'delcontact') await d.run('DELETE FROM contacts WHERE id=? AND building_id=?', int(body.id, 0, 1e12), b.id);
  else if (op !== 'list') bad('not found', 404);
  const devs = await d.all('SELECT id,unit_id,name,owner,approved,manager,push IS NOT NULL AS push FROM devices WHERE building_id=? ORDER BY id', b.id);
  const units = await d.all('SELECT * FROM units WHERE building_id=? ORDER BY floor, CAST(number AS INTEGER), number', b.id);
  return { name: b.name, code: b.code, devices: devs, units: await Promise.all(units.map(async u => ({ id: u.id, kind: u.kind, floor: u.floor, number: u.number, token: u.token }))),
    notices: await d.all('SELECT id,body,created FROM notices WHERE building_id=? ORDER BY id DESC LIMIT 30', b.id), contacts: await d.all('SELECT id,name,phone FROM contacts WHERE building_id=?', b.id) };
}

// ---------- لوحة الإدارة ----------
async function admin(req, d, path, body, ip, ctx, origin) {
  const op = path.slice('/api/admin/'.length), now = Date.now();
  const session = async () => { const t = rnd(); await d.run('INSERT INTO admin_sessions(token_hash,expires) VALUES(?,?)', await sha(t), now + 30 * DAY); return { token: t }; };
  const setPass = async p => { if (String(p || '').length < 8 || String(p).length > 200) bad('short'); const s = rnd(16); await setKey(d, 'admin_pass', s + '.' + await passHash(String(p), s)); };
  const checkPass = async p => { const r = await d.one("SELECT value FROM settings WHERE key='admin_pass'"); if (!r) return false; const [s, h] = r.value.split('.'); return await sha(await passHash(String(p || ''), s)) === await sha(h); };
  if (op === 'setup') { // رابط لمرة وحدة لاختيار كلمة السر
    await limit(d, 'adm:' + ip, 8, 900000);
    const r = await d.one("SELECT value FROM settings WHERE key='setup_hash'");
    if (!r || r.value !== await sha(str(body.setup, 80))) bad('setup', 403);
    await setPass(body.password);
    const del = await d.run("DELETE FROM settings WHERE key='setup_hash'"); if (!del.meta.changes) bad('setup', 403);
    return session();
  }
  if (op === 'login') { await limit(d, 'adm:' + ip, 8, 900000); if (!(await checkPass(body.password))) bad('login', 403); return session(); }
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, ''), th = await sha(tok);
  if (!tok || !(await d.one('SELECT expires FROM admin_sessions WHERE token_hash=? AND expires>?', th, now))) bad('auth', 401);
  if (op === 'logout') { await d.run('DELETE FROM admin_sessions WHERE token_hash=?', th); return { ok: 1 }; }
  if (op === 'password') { await limit(d, 'adm:' + ip, 8, 900000); if (!(await checkPass(body.old))) bad('login', 403); await setPass(body.password); await d.run('DELETE FROM admin_sessions WHERE token_hash<>?', th); return { ok: 1 }; }
  const cfg = await settings(d), id = int(body.id, 0, 1e12);
  const bld = async () => await d.one('SELECT * FROM buildings WHERE id=?', id) || bad('not found', 404);
  let m;
  if ((m = op.match(/^m\/(\w+)$/))) return manage(d, await d.one('SELECT * FROM buildings WHERE id=?', int(body.building, 0, 1e12)) || bad('not found', 404), m[1], body, ctx, origin, null);
  if (op === 'building') {
    const f = [str(body.name, 80) || bad('name'), str(body.area, 60), phone(body.phone), str(body.notes, 500), money(body.price), int(body.months, 1, 24)];
    if (id) await d.run('UPDATE buildings SET name=?,area=?,phone=?,notes=?,price=?,months=? WHERE id=?', ...f, id);
    else await d.run('INSERT INTO buildings(name,area,phone,notes,price,months,code,manager_token,paid_until,created) VALUES(?,?,?,?,?,?,?,?,?,?)', ...f, code(), rnd(18), now + int(body.trial, 0, 730) * DAY, now);
  } else if (op === 'toggle') { const b = await bld(); await d.run('UPDATE buildings SET active=? WHERE id=?', b.active ? 0 : 1, id); }
  else if (op === 'until') { await bld(); const t = Date.parse(str(body.date, 10) + 'T23:59:59Z'); if (!t) bad('err_any'); await d.run('UPDATE buildings SET paid_until=? WHERE id=?', t, id); }
  else if (op === 'pay') {
    const b = await bld(), mo = int(body.months, 1, 36), t = new Date(Math.max(now, b.paid_until)), day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + mo); t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
    await d.batch([['INSERT INTO payments(building_id,amount,months,created) VALUES(?,?,?,?)', id, money(body.amount), mo, now], ['UPDATE buildings SET paid_until=?,active=1 WHERE id=?', t.getTime(), id]]);
  } else if (op === 'newmanager') { await bld(); await d.batch([['UPDATE buildings SET manager_token=? WHERE id=?', rnd(18), id], ['DELETE FROM devices WHERE building_id=? AND manager=1 AND unit_id IS NULL', id], ['UPDATE devices SET manager=0 WHERE building_id=?', id]]); }
  else if (op === 'delbuilding') { await bld(); await d.batch([...['units', 'devices', 'rings', 'notices', 'contacts', 'payments'].map(t => [`DELETE FROM ${t} WHERE building_id=?`, id]), ['DELETE FROM buildings WHERE id=?', id]]); }
  else if (op === 'ad') {
    const f = [str(body.title, 80) || bad('name'), str(body.body, 200), phone(body.phone), str(body.area, 60), body.active ? 1 : 0];
    if (id) await d.run('UPDATE ads SET title=?,body=?,phone=?,area=?,active=? WHERE id=?', ...f, id); else await d.run('INSERT INTO ads(title,body,phone,area,active) VALUES(?,?,?,?,?)', ...f);
  } else if (op === 'delad') await d.run('DELETE FROM ads WHERE id=?', id);
  else if (op === 'contact') await d.run('INSERT INTO contacts(name,phone,area,sponsored) VALUES(?,?,?,?)', str(body.name, 60) || bad('name'), phone(body.phone) || bad('name'), str(body.area, 60), body.sponsored ? 1 : 0);
  else if (op === 'delcontact') await d.run('DELETE FROM contacts WHERE id=? AND building_id IS NULL', id);
  else if (op === 'text') {
    const k = str(body.key, 40); if (!globalThis.MB_TEXTS.some(x => x[0] === k && k !== 'g')) bad('not found', 404);
    if (body.reset) await d.run('DELETE FROM texts WHERE key=?', k); else await d.run('INSERT INTO texts(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, str(body.value, 1000));
    return { ok: 1 };
  } else if (op === 'settings') {
    const lim = { ring_seconds: [15, 90], photo_hours: [1, 24], grace_days: [0, 60], def_price: [0, 1e5], def_months: [1, 24], trial_days: [0, 730] };
    for (const k in DEFAULTS) if (k in body) await setKey(d, 'cfg_' + k, String(k === 'whatsapp' ? phone(body[k]) : k === 'def_price' ? money(body[k]) : lim[k] ? int(body[k], ...lim[k]) : body[k] ? 1 : 0));
  } else if (op !== 'all') bad('not found', 404);
  return { cfg: await settings(d), texts: Object.fromEntries((await d.all('SELECT key,value FROM texts')).map(r => [r.key, r.value])),
    buildings: await d.all('SELECT b.*,(SELECT COUNT(*) FROM units u WHERE u.building_id=b.id) AS units,(SELECT COUNT(*) FROM devices x WHERE x.building_id=b.id AND x.approved=1) AS devices,(SELECT COUNT(*) FROM rings r WHERE r.building_id=b.id AND r.created>?) AS rings FROM buildings b ORDER BY b.id DESC', now - DAY),
    ads: await d.all('SELECT * FROM ads ORDER BY id DESC'), contacts: await d.all('SELECT * FROM contacts WHERE building_id IS NULL ORDER BY id DESC'),
    payments: await d.all('SELECT p.*,b.name FROM payments p JOIN buildings b ON b.id=p.building_id ORDER BY p.id DESC LIMIT 100'),
    month: (await d.one('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE created>?', now - 30 * DAY)).s };
}

const PAGES = [[/^\/$/, '/index.html'], [/^\/b\/[a-z0-9]{8}$/, '/visitor.html'], [/^\/app$/, '/app.html'], [/^\/admin$/, '/admin.html']];
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), path = url.pathname, d = db(env);
    try {
      const page = PAGES.find(p => p[0].test(path));
      if (page) {
        const r = await env.ASSETS.fetch(new Request(url.origin + page[1])), h = new Headers(r.headers);
        h.set('content-security-policy', CSP); h.set('x-content-type-options', 'nosniff'); h.set('referrer-policy', 'no-referrer'); h.set('cache-control', 'no-cache'); h.set('permissions-policy', 'geolocation=(), microphone=()');
        if (path === '/admin') h.set('x-robots-tag', 'noindex');
        return new Response(r.body, { status: r.status, headers: h });
      }
      if (path === '/manifest.webmanifest') {
        const h = url.searchParams.get('h'), nm = await text(d, 'app_name');
        return new Response(JSON.stringify({ id: '/app', name: nm, short_name: nm, lang: 'ar', dir: 'rtl', start_url: '/app' + (h && /^[\w-]{20,60}$/.test(h) ? '?h=' + h : ''), scope: '/', display: 'standalone', background_color: '#0f2563', theme_color: '#12397f',
          icons: [{ src: '/app-icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/app-icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/app-icon-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-store' } });
      }
      if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
      const post = req.method === 'POST';
      if (!post && req.method !== 'GET') bad('method', 405);
      if (post && Number(req.headers.get('content-length') || 0) > 200000) bad('err_any', 413);
      let body = {}; if (post) { const raw = await req.text(); if (raw.length > 200000) bad('err_any', 413); try { body = JSON.parse(raw || '{}') || {}; } catch { bad('err_any'); } }
      const ip = req.headers.get('cf-connecting-ip') || 'local';
      let out;
      if (path === '/api/texts') out = { texts: Object.fromEntries((await d.all('SELECT key,value FROM texts')).map(r => [r.key, r.value])), whatsapp: (await settings(d)).whatsapp };
      else if (path.startsWith('/api/v/')) out = await visitor(req, d, path, body, ip, ctx, url.origin);
      else if (path.startsWith('/api/a/')) out = await resident(req, d, path, body, ip, ctx, url.origin);
      else if (path.startsWith('/api/admin/') && post) out = await admin(req, d, path, body, ip, ctx, url.origin);
      else bad('not found', 404);
      return out instanceof Response ? out : json(out);
    } catch (e) {
      if (e instanceof Err) return json({ error: e.message }, e.status);
      console.error(e.stack || e); return json({ error: 'err_any' }, 500);
    }
  },
  async scheduled(_e, env) {
    const d = db(env), cfg = await settings(d), now = Date.now();
    await d.batch([['UPDATE rings SET photo=NULL WHERE photo IS NOT NULL AND created<?', now - cfg.photo_hours * 3600000], ['DELETE FROM rings WHERE created<?', now - DAY], ['DELETE FROM hits WHERE reset<?', now], ['DELETE FROM admin_sessions WHERE expires<?', now]]);
  },
};

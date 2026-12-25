import '../public/texts.js';
import { b64u, unb64u, newVapid, sendPush, goodEndpoint } from './push.js';

const DAY = 86400000, te = new TextEncoder();
const DEFAULTS = { whatsapp: '', ring_seconds: 40, photo_hours: 24, grace_days: 7, def_price: 5, def_months: 1, trial_days: 30, agent_pct: 0, f_agent_price: 0, poster_days: 730,
  f_photo: 1, f_parcel: 1, f_notices: 1, f_contacts: 1, f_ads: 1 };
const REPLIES = ['coming', 'up', 'guard', 'away', 'who', 'ok'];
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

class Err extends Error { constructor(s, m) { super(m); this.status = s; } }
const bad = (m, s = 400) => { throw new Err(s, m); };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const rnd = (n = 24) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const code = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
const pin4 = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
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
async function pushTo(d, devices, data, origin, table = 'devices') {
  const list = devices.filter(x => x.push); if (!list.length) return;
  const v = await vapid(d);
  await Promise.all(list.map(async x => { try {
    const s = await sendPush(JSON.parse(x.push), data, v, origin);
    if (s === 404 || s === 410) await d.run(table === 'devices' ? 'UPDATE devices SET push=NULL WHERE id=?' : 'DELETE FROM push_subs WHERE id=?', x.id);
    else if (s >= 400) console.log('push', s);
  } catch (e) { console.log('push', e.message); } }));
}
async function ringPush(d, ring, origin) {
  const u = await d.one('SELECT * FROM units WHERE id=?', ring.unit_id); if (!u) return;
  const dev = (await d.all('SELECT * FROM devices WHERE unit_id=? AND approved=1', u.id)).filter(x => !isQuiet(x));
  const p = ring.kind === 'parcel' ? 'p_parcel' : 'p_ring';
  await pushTo(d, dev, { t: 'ring', id: ring.id, title: await text(d, p), body: await text(d, p + '_b', { 'الشقة': await unitLabel(d, u) }) }, origin);
}

// ---------- الأوراق: كل ورقة باركود فاضي، وأول واحد بيصوّره بيسجّل بنايته ----------
async function findB(d, c) {
  const p = await d.one('SELECT * FROM posters WHERE code=?', c), b = await d.one('SELECT * FROM buildings WHERE code=?', c) || (p && p.building_id ? await d.one('SELECT * FROM buildings WHERE id=?', p.building_id) : null);
  // تسجّلت وما انضاف حدا خلال يوم: بترجع فاضية، حتى إذا حدا جرّبها بالدكان ما تخرب على اللي اشتراها
  const stale = !!(p && b && b.self && b.code === c && b.created < Date.now() - DAY && !(await d.one('SELECT id FROM units WHERE building_id=? LIMIT 1', b.id)));
  return { p, b, free: !!p && (!b || stale), stale };
}
const wipe = id => [...['units', 'devices', 'rings', 'notices', 'contacts'].map(t => [`DELETE FROM ${t} WHERE building_id=?`, id]), ['UPDATE posters SET building_id=NULL,claimed=0 WHERE building_id=?', id], ['DELETE FROM buildings WHERE id=?', id]];
const pinHash = async p => { if (!/^\d{4,8}$/.test(p)) bad('c_badpin'); const s = rnd(16); return s + '.' + await passHash(p, s); };
const digits = v => String(v ?? '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\s/g, '');
async function newDevice(d, b, name) { const t = rnd(), h = rnd(); await d.run('INSERT INTO devices(building_id,manager,approved,name,token_hash,handoff_hash,created) VALUES(?,1,1,?,?,?,?)', b, name, await sha(t), await sha(h), Date.now()); return { token: t, handoff: h }; }
async function posterOp(req, d, c, op, body, ip, ctx, origin, cfg) {
  if (req.method !== 'POST') bad('not found', 404);
  const f = await findB(d, c), now = Date.now();
  if (op === 'login') { // المسؤول غيّر تلفونه: رقمه ورمزه السري
    const b = f.b || bad('v_badcode', 404); await limit(d, 'ml:' + b.id, 12, 900000); await limit(d, 'mli:' + ip, 20, 900000);
    const [s, h] = (b.mpass || rnd(16) + '.x').split('.');
    if (await sha(await passHash(digits(body.pin).slice(0, 8), s)) !== await sha(h) || pkey(digits(body.phone)) !== pkey(b.phone)) bad('c_badlogin', 403);
    return newDevice(d, b.id, b.mname || b.name);
  }
  if (!f.free) bad('c_taken', 409);
  if (op === 'renew') { // ورقة جديدة محل القديمة: نفس البناية ونفس السكان، بلا ما يتبعت شي لحدا
    let b;
    if (body.pin != null) {
      await limit(d, 'mli:' + ip, 20, 900000); const k = pkey(digits(body.phone)), l = []; if (k.length < 7) bad('c_badlogin', 403); await limit(d, 'mlp:' + k, 12, 900000);
      for (const y of await d.all("SELECT * FROM buildings WHERE mpass IS NOT NULL AND phone LIKE ? ORDER BY paid_until LIMIT 6", '%' + k)) { const [q, h] = y.mpass.split('.'); if (await sha(await passHash(digits(body.pin).slice(0, 8), q)) === await sha(h)) l.push(y); }
      if (!l.length) bad('c_badlogin', 403);
      b = l.length === 1 ? l[0] : l.find(y => y.id === int(body.building, 0, 1e12)); if (!b) return { choose: l.map(y => ({ id: y.id, name: y.name })) };
    } else { const x = await me(req, d); b = x.manager && await d.one('SELECT * FROM buildings WHERE id=?', x.building_id) || bad('auth', 403); }
    if (f.stale) { if (f.b.id === b.id) bad('c_taken', 409); await d.batch(wipe(f.b.id)); }
    if (!(await d.run('UPDATE posters SET building_id=?,claimed=? WHERE code=? AND building_id IS NULL', b.id, now, c)).meta.changes) bad('c_taken', 409);
    const until = Math.max(now + cfg.poster_days * DAY, b.paid_until);
    await d.batch([['INSERT OR IGNORE INTO posters(code,batch_id,building_id,claimed) VALUES(?,0,?,?)', b.code, b.id, now], ['UPDATE buildings SET code=?,paid_until=?,active=1,self=1 WHERE id=?', c, until, b.id]]);
    ctx.waitUntil((async () => tell(d, 0, await text(d, 'n_moved', { 'البناية': b.name }), await text(d, 'n_moved_b', { 'البناية': b.name }), origin))());
    return { until, name: b.name, ...(body.pin != null ? await newDevice(d, b.id, b.mname || b.name) : {}) };
  }
  await limit(d, 'claim:' + ip, 15, 3600000);
  const name = str(body.name, 80) || bad('m_name'), mname = str(body.mname, 40) || bad('a_yourname'), ph = phone(digits(body.phone)); if (pkey(ph).length < 7) bad('c_badphone');
  const mpass = await pinHash(digits(body.pin)), area = str(body.area, 60);
  if (f.stale) await d.batch(wipe(f.b.id));
  if (!(await d.run('UPDATE posters SET building_id=0,claimed=? WHERE code=? AND building_id IS NULL', now, c)).meta.changes) bad('c_taken', 409);
  const b = await d.one('INSERT INTO buildings(code,name,area,phone,manager_token,price,months,paid_until,created,self,mname,mpass) VALUES(?,?,?,?,?,0,?,?,?,1,?,?) RETURNING id', c, name, area, ph, rnd(18), Math.max(1, Math.round(cfg.poster_days / 30.4)), now + cfg.poster_days * DAY, now, mname, mpass);
  await d.run('UPDATE posters SET building_id=? WHERE code=?', b.id, c);
  ctx.waitUntil((async () => { const v = { 'البناية': name, 'المنطقة': area, 'الاسم': mname, 'التلفون': ph }; await tell(d, 0, await text(d, 'n_self', v), await text(d, 'n_self_b', v), origin); })());
  return newDevice(d, b.id, mname);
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
  m = path.match(/^\/api\/v\/([a-z0-9]{8})(\/find|\/ring|\/claim|\/login|\/renew)?$/) || bad('not found', 404);
  if (['/claim', '/login', '/renew'].includes(m[2])) return posterOp(req, d, m[1], m[2].slice(1), body, ip, ctx, origin, cfg);
  const fb = await findB(d, m[1]); if (fb.free && !m[2]) return { claim: true, days: cfg.poster_days };
  const b = !fb.free && fb.b || bad('v_badcode', 404);
  if (!running(b, cfg)) bad('v_stopped', 403);
  if (!m[2]) {
    const us = await d.all("SELECT u.id,u.kind,u.floor,u.number,u.show_mode,u.show_name,u.need_photo,(SELECT COUNT(*) FROM devices x WHERE x.unit_id=u.id AND x.approved=1) AS n FROM units u WHERE building_id=? ORDER BY floor, CAST(number AS INTEGER), number", b.id);
    const hidden = us.some(u => u.show_mode === 'hidden');
    let ad = null;
    if (cfg.f_ads) {
      ad = await d.one("SELECT id,title,body,phone FROM ads WHERE active=1 AND (area='' OR area=?) ORDER BY RANDOM() LIMIT 1", b.area);
      if (ad) { ctx.waitUntil(d.run('UPDATE ads SET views=views+1 WHERE id=?', ad.id)); delete ad.id; }
    }
    return { name: b.name, login: !!b.mpass, hidden, ad, photo: !!cfg.f_photo, parcel: !!cfg.f_parcel, hours: cfg.photo_hours,
      units: us.filter(u => u.show_mode !== 'hidden').map(u => ({ id: u.id, kind: u.kind, floor: u.floor, number: u.number, name: u.show_mode === 'name' ? u.show_name : '', need: !!u.need_photo, on: u.n > 0 })) };
  }
  if (m[2] === '/find') {
    await limit(d, 'find:' + ip, 60, 600000);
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
  await limit(d, 'r2:' + ip, 90, 600000); // شبكات الخليوي بتشارك نفس العنوان بين ناس كتير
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
const pubUnit = async (d, u) => u && { id: u.id, kind: u.kind, number: u.number, label: await unitLabel(d, u), show_mode: u.show_mode, show_name: u.show_name, need_photo: !!u.need_photo, code: u.code, rname: u.rname, rphone: u.rphone };

async function resident(req, d, path, body, ip, ctx, origin) {
  const cfg = await settings(d), now = Date.now();
  if (path === '/api/a/invite' || path === '/api/a/join') {
    await limit(d, 'join:' + ip, 120, 600000);
    const tok = str(body.token, 60), mgr = body.type === 'm';
    let b, u = null;
    if (mgr) b = await d.one('SELECT * FROM buildings WHERE manager_token=?', tok) || bad('a_badlink', 404);
    else { u = await d.one('SELECT * FROM units WHERE token=?', tok) || bad('a_badlink', 404); b = await d.one('SELECT * FROM buildings WHERE id=?', u.building_id); }
    const at = (req.headers.get('authorization') || '').replace(/^Bearer /, ''), cur = at ? await d.one('SELECT * FROM devices WHERE token_hash=?', await sha(at)) : null, here = !!cur && cur.building_id === b.id;
    const same = here && (mgr ? !!cur.manager : cur.unit_id === u.id), merge = here && (mgr || !!cur.manager);
    let coded = false;
    if (!mgr && body.code != null && path.endsWith('join')) { await limit(d, 'uc:' + u.id, 12, 3600000); if (!u.code || await sha(digits(body.code)) !== await sha(u.code)) bad('a_badcode', 403); coded = true; }
    if (path.endsWith('invite')) return { building: b.name, unit: u && await unitLabel(d, u), same, merge, known: !!cur };
    if (same) { if (coded && !cur.approved) await d.run('UPDATE devices SET approved=1,owner=? WHERE id=?', await d.one('SELECT id FROM devices WHERE unit_id=? AND approved=1 AND owner=1 LIMIT 1', u.id) ? 0 : 1, cur.id); return { token: at }; }
    const owned = async id => !!(await d.one('SELECT id FROM devices WHERE unit_id=? AND approved=1 AND id<>? LIMIT 1', id, cur.id));
    if (merge) { // نفس التلفون: مسؤول وساكن بنفس الوقت، بلا تسجيل مكرر
      if (mgr) await d.run('UPDATE devices SET manager=1,approved=1,owner=? WHERE id=?', cur.unit_id && (cur.owner || !(await owned(cur.unit_id))) ? 1 : 0, cur.id);
      else await d.run('UPDATE devices SET unit_id=?,owner=? WHERE id=?', u.id, await owned(u.id) ? 0 : 1, cur.id);
      return { token: at };
    }
    const name = str(body.name, 40) || cur && cur.name || coded && (u.rname || await unitLabel(d, u)) || bad('a_yourname');
    if (!mgr && (await d.one('SELECT COUNT(*) AS n FROM devices WHERE unit_id=?', u.id)).n >= 12) bad('err_any', 409);
    const first = !mgr && !(await d.one('SELECT id FROM devices WHERE unit_id=? AND approved=1 LIMIT 1', u.id));
    if (cur) await d.run('DELETE FROM devices WHERE id=?', cur.id); // انتقل لشقة تانية
    const t = rnd(), h = rnd();
    await d.run('INSERT INTO devices(building_id,unit_id,manager,owner,approved,name,token_hash,handoff_hash,created) VALUES(?,?,?,?,?,?,?,?,?)', b.id, u && u.id, mgr ? 1 : 0, first ? 1 : 0, mgr || coded ? 1 : 0, name, await sha(t), await sha(h), now);
    if (!mgr && !coded) {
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
      if ('rname' in body) await d.run('UPDATE units SET rname=?,rphone=? WHERE id=?', str(body.rname, 40), phone(digits(body.rphone)), u.id);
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
  if (op === 'resident') { // إضافة ساكن أو تعديله: الاسم والشقة والواتساب
    const nm = str(body.name, 40) || bad('m_rname'), num = digits(str(body.number, 10)) || bad('m_num'), fl = int(body.floor, -5, 60, 0), ph = phone(digits(body.phone)), id = int(body.id, 0, 1e12);
    const ex = await d.one("SELECT * FROM units WHERE building_id=? AND kind='unit' AND number=?", b.id, num);
    if (id) { await unit(); if (ex && ex.id !== id) bad('m_dup', 409); await d.run('UPDATE units SET rname=?,number=?,floor=?,rphone=? WHERE id=?', nm, num, fl, ph, id); }
    else if (ex) { if (ex.rname || await d.one('SELECT id FROM devices WHERE unit_id=? LIMIT 1', ex.id)) bad('m_dup', 409); await d.run('UPDATE units SET rname=?,floor=?,rphone=? WHERE id=?', nm, fl, ph, ex.id); }
    else { if (await count() >= 300) bad('err_any'); await d.run('INSERT INTO units(building_id,floor,number,token,code,rname,rphone) VALUES(?,?,?,?,?,?,?)', b.id, fl, num, rnd(15), pin4(), nm, ph); }
  } else if (op === 'pin') { const h = await pinHash(digits(body.pin)); await d.run('UPDATE buildings SET mpass=?,phone=?,mname=? WHERE id=?', h, phone(digits(body.phone)) || b.phone, b.mname || (x ? x.name : ''), b.id); }
  else if (op === 'generate') {
    const f = int(body.floors, 1, 40), per = int(body.per, 1, 12); if (await count() + f * per > 300) bad('err_any');
    const have = new Set((await d.all('SELECT number FROM units WHERE building_id=?', b.id)).map(r => r.number)); const l = []; let n = 0;
    for (let i = 1; i <= f; i++) for (let j = 0; j < per; j++) { n++; if (!have.has(String(n))) l.push(['INSERT INTO units(building_id,floor,number,token,code) VALUES(?,?,?,?,?)', b.id, i, String(n), rnd(15), pin4()]); }
    for (let i = 0; i < l.length; i += 50) await d.batch(l.slice(i, i + 50));
  } else if (op === 'addunit') {
    if (await count() >= 300) bad('err_any');
    const guard = body.kind === 'guard', num = guard ? '' : str(body.number, 10) || bad('m_num');
    if (await d.one('SELECT id FROM units WHERE building_id=? AND kind=? AND number=?', b.id, guard ? 'guard' : 'unit', num)) bad('dup', 409);
    await d.run('INSERT INTO units(building_id,kind,floor,number,token,code) VALUES(?,?,?,?,?,?)', b.id, guard ? 'guard' : 'unit', guard ? 0 : int(body.floor, -5, 60, 0), num, rnd(15), pin4());
  } else if (op === 'delunit') { const u = await unit(); await d.batch([['UPDATE devices SET unit_id=NULL,owner=0 WHERE unit_id=? AND manager=1', u.id], ['DELETE FROM devices WHERE unit_id=?', u.id], ['DELETE FROM rings WHERE unit_id=?', u.id], ['DELETE FROM units WHERE id=?', u.id]]); }
  else if (op === 'resetunit') { const u = await unit(); await d.batch([['UPDATE devices SET unit_id=NULL,owner=0 WHERE unit_id=? AND manager=1', u.id], ['DELETE FROM devices WHERE unit_id=?', u.id], ['DELETE FROM rings WHERE unit_id=?', u.id], ["UPDATE units SET token=?,code=?,rname='',rphone='',show_mode='number',show_name='',need_photo=0 WHERE id=?", rnd(15), pin4(), u.id]]); }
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
  return { name: b.name, code: b.code, self: !!b.self, hasPin: !!b.mpass || op === 'pin', phone: b.phone, devices: devs, units: await Promise.all(units.map(async u => ({ id: u.id, kind: u.kind, floor: u.floor, number: u.number, token: u.token, code: u.code, rname: u.rname, rphone: u.rphone }))),
    notices: await d.all('SELECT id,body,created FROM notices WHERE building_id=? ORDER BY id DESC LIMIT 30', b.id), contacts: await d.all('SELECT id,name,phone FROM contacts WHERE building_id=?', b.id) };
}

// ---------- الدفعات والمندوبين ----------
const r2 = x => Math.round(x * 100) / 100;
const cleanSub = s => { if (!s || !goodEndpoint(s.endpoint) || !s.keys) bad('err_any'); return JSON.stringify({ endpoint: str(s.endpoint, 1000), keys: { p256dh: str(s.keys.p256dh, 200), auth: str(s.keys.auth, 100) } }); };
// agent=0 يعني الأدمن
const saveSub = (d, agent, sub) => { const s = cleanSub(sub), e = JSON.parse(s).endpoint; return d.batch([['DELETE FROM push_subs WHERE agent_id=? AND endpoint=?', agent, e], ['INSERT INTO push_subs(agent_id,endpoint,push) VALUES(?,?,?)', agent, e, s]]); };
const tell = async (d, agent, title, body, origin) => pushTo(d, await d.all('SELECT id,push FROM push_subs WHERE agent_id=? ORDER BY id DESC LIMIT 10', agent), { t: 'money', id: rnd(6), title, body, url: agent ? '/agent' : '/admin' }, origin, 'push_subs');
async function doPay(d, b, amount, months, agent) {
  const now = Date.now(), t = new Date(Math.max(now, b.paid_until)), day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + months); t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
  await d.batch([['INSERT INTO payments(building_id,amount,months,created,agent_id,commission,received,prev_until,bname) VALUES(?,?,?,?,?,?,?,?,?)', b.id, amount, months, now, agent ? agent.id : null, agent ? r2(amount * agent.pct / 100) : 0, agent ? 0 : now, b.paid_until, b.name],
    [agent ? 'UPDATE buildings SET paid_until=? WHERE id=?' : 'UPDATE buildings SET paid_until=?,active=1 WHERE id=?', t.getTime(), b.id]]);
}
const newManager = (d, id) => d.batch([['UPDATE buildings SET manager_token=?,mpass=NULL WHERE id=?', rnd(18), id], ['DELETE FROM devices WHERE building_id=? AND manager=1 AND unit_id IS NULL', id], ['UPDATE devices SET manager=0 WHERE building_id=?', id]]);
const PAYQ = "SELECT p.id,p.building_id,p.amount,p.months,p.created,p.agent_id,p.commission,p.received,COALESCE(b.name,p.bname) AS name,a.name AS agent FROM payments p LEFT JOIN buildings b ON b.id=p.building_id LEFT JOIN agents a ON a.id=p.agent_id";
const BLDCOLS = 'b.id,b.code,b.name,b.area,b.phone,b.manager_token,b.active,b.price,b.months,b.paid_until,b.created,b.agent_id';
const BLDCOUNT = '(SELECT COUNT(*) FROM units u WHERE u.building_id=b.id) AS units,(SELECT COUNT(*) FROM devices x WHERE x.building_id=b.id AND x.approved=1) AS devices,(SELECT COUNT(*) FROM rings r WHERE r.building_id=b.id AND r.created>?) AS rings';
const pkey = p => phone(p).replace(/\D/g, '').slice(-7);

async function agent(req, d, path, body, ip, ctx, origin) {
  const op = path.slice('/api/g/'.length), now = Date.now();
  const session = async id => { const t = rnd(); await d.run('INSERT INTO agent_sessions(token_hash,agent_id,expires) VALUES(?,?,?)', await sha(t), id, now + 60 * DAY); return { token: t }; };
  if (op === 'setup') {
    await limit(d, 'ag:' + ip, 10, 900000);
    const a = await d.one('SELECT id FROM agents WHERE setup_hash=? AND setup_until>? AND active=1', await sha(str(body.setup, 80)), now) || bad('a_badlink', 403);
    const p = String(body.password || ''); if (p.length < 6 || p.length > 200) bad('g_short'); const s = rnd(16);
    await d.batch([['UPDATE agents SET pass=?,setup_hash=NULL WHERE id=?', s + '.' + await passHash(p, s), a.id], ['DELETE FROM agent_sessions WHERE agent_id=?', a.id]]);
    return session(a.id);
  }
  if (op === 'login') {
    const k = pkey(body.phone); await limit(d, 'ag:' + ip, 10, 900000); await limit(d, 'agp:' + k, 10, 900000);
    const a = await d.one('SELECT id,pass FROM agents WHERE pkey=? AND active=1', k); const [s, h] = (a && a.pass || rnd(16) + '.x').split('.');
    if (await sha(await passHash(String(body.password || '').slice(0, 200), s)) !== await sha(h)) bad('g_badlogin', 403);
    return session(a.id);
  }
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, ''), th = await sha(tok);
  const a = tok && await d.one('SELECT a.* FROM agent_sessions s JOIN agents a ON a.id=s.agent_id WHERE s.token_hash=? AND s.expires>? AND a.active=1', th, now) || bad('auth', 401);
  if (op === 'logout') { await d.run('DELETE FROM agent_sessions WHERE token_hash=?', th); return { ok: 1 }; }
  if (op === 'push') { await saveSub(d, a.id, body.sub); return { ok: 1 }; }
  const cfg = await settings(d), id = int(body.id, 0, 1e12), free = !!cfg.f_agent_price;
  const mine = async i => await d.one('SELECT * FROM buildings WHERE id=? AND agent_id=?', i, a.id) || bad('not found', 404);
  const say = async (k, v) => ctx.waitUntil((async () => tell(d, 0, await text(d, k, v), await text(d, k + '_b', v), origin))());
  let m;
  if ((m = op.match(/^m\/(\w+)$/))) return manage(d, await mine(int(body.building, 0, 1e12)), m[1], body, ctx, origin, null);
  if (op === 'building') { // السعر من إعدادات الأدمن إلا إذا سمح يتغيّر
    const name = str(body.name, 80) || bad('m_name'), months = int(body.months, 1, 24), f = [name, str(body.area, 60), phone(body.phone)];
    if (id) { const b = await mine(id); await d.run('UPDATE buildings SET name=?,area=?,phone=?,months=?,price=? WHERE id=?', ...f, months, free ? money(body.price) : r2(b.price / b.months * months), id); }
    else {
      await limit(d, 'agb:' + a.id, 40, DAY);
      const price = free ? money(body.price) : r2(cfg.def_price / cfg.def_months * months);
      await d.run('INSERT INTO buildings(name,area,phone,price,months,code,manager_token,paid_until,created,agent_id) VALUES(?,?,?,?,?,?,?,?,?,?)', ...f, price, months, code(), rnd(18), now + cfg.trial_days * DAY, now, a.id);
      await say('n_bld', { 'المندوب': a.name, 'البناية': name, 'المنطقة': f[1] });
    }
  } else if (op === 'pay') {
    const b = await mine(id), months = int(body.months, 1, 24), amount = free ? money(body.amount) : r2(b.price / b.months * months);
    await limit(d, 'pay:' + b.id, 1, 20000);
    await doPay(d, b, amount, months, a);
    await say('n_pay', { 'المندوب': a.name, 'البناية': b.name, 'المبلغ': amount });
  } else if (op === 'newmanager') { await mine(id); await newManager(d, id); }
  else if (op !== 'all') bad('not found', 404);
  const sum = await d.one('SELECT COALESCE(SUM(CASE WHEN received=0 THEN amount-commission END),0) AS due, COALESCE(SUM(commission),0) AS com FROM payments WHERE agent_id=?', a.id);
  return { me: { name: a.name, pct: a.pct }, due: r2(sum.due), com: r2(sum.com), vapid: (await vapid(d)).pub, cfg: { grace_days: cfg.grace_days, def_price: cfg.def_price, def_months: cfg.def_months, trial_days: cfg.trial_days, free },
    buildings: await d.all(`SELECT ${BLDCOLS},${BLDCOUNT} FROM buildings b WHERE b.agent_id=? ORDER BY b.id DESC`, now - DAY, a.id),
    payments: await d.all(PAYQ + ' WHERE p.agent_id=? ORDER BY p.id DESC LIMIT 100', a.id) };
}
async function stock(d, from, to) {
  const rows = await d.all('SELECT a.id,a.name, COUNT(p.id) AS n, COALESCE(SUM(p.amount),0) AS gross, COALESCE(SUM(p.commission),0) AS com FROM agents a LEFT JOIN payments p ON p.agent_id=a.id AND p.created>=?1 AND p.created<?2 GROUP BY a.id ORDER BY a.id', from, to);
  const got = Object.fromEntries((await d.all('SELECT agent_id AS id,SUM(amount-commission) AS s FROM payments WHERE agent_id IS NOT NULL AND received>0 AND received>=? AND received<? GROUP BY agent_id', from, to)).map(r => [r.id, r.s]));
  const due = Object.fromEntries((await d.all('SELECT agent_id AS id,SUM(amount-commission) AS s FROM payments WHERE agent_id IS NOT NULL AND received=0 AND created<? GROUP BY agent_id', to)).map(r => [r.id, r.s]));
  const direct = await d.one('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS s FROM payments WHERE agent_id IS NULL AND created>=? AND created<?', from, to);
  const agents = rows.map(r => ({ id: r.id, name: r.name, n: r.n, gross: r2(r.gross), com: r2(r.com), got: r2(got[r.id] || 0), due: r2(due[r.id] || 0) })).filter(r => r.n || r.got || r.due);
  const t = k => r2(agents.reduce((s, r) => s + r[k], 0));
  return { from, to, agents, direct: r2(direct.s), directN: direct.n, gross: r2(t('gross') + direct.s), com: t('com'), cash: r2(t('got') + direct.s), due: t('due'),
    blds: (await d.one('SELECT COUNT(*) AS n FROM buildings WHERE created>=? AND created<?', from, to)).n };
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
  else if (op === 'pay') await doPay(d, await bld(), money(body.amount), int(body.months, 1, 36), null);
  else if (op === 'cancelpay') { // بس آخر دفعة للبناية، حتى يرجع التاريخ مضبوط
    const p = await d.one('SELECT * FROM payments WHERE id=?', id) || bad('not found', 404);
    if (await d.one('SELECT id FROM payments WHERE building_id=? AND id>?', p.building_id, id)) bad('notlast', 409);
    await d.batch([['DELETE FROM payments WHERE id=?', id], ...(p.prev_until == null ? [] : [['UPDATE buildings SET paid_until=? WHERE id=?', p.prev_until, p.building_id]])]);
  } else if (op === 'received') { // دفعة وحدة، أو كل اللي مع المندوب من اللي ظاهر قدام الأدمن
    const l = body.agent ? await d.all('SELECT id,agent_id,amount-commission AS s FROM payments WHERE agent_id=? AND received=0 AND id<=?', int(body.agent, 0, 1e12), int(body.upto, 0, 1e12)) : await d.all('SELECT id,agent_id,amount-commission AS s FROM payments WHERE id=? AND agent_id IS NOT NULL', id);
    if (!l.length) bad('not found', 404); const on = body.on ? 1 : 0;
    if (body.agent) await d.run('UPDATE payments SET received=? WHERE agent_id=? AND received=0 AND id<=?', now, l[0].agent_id, int(body.upto, 0, 1e12)); else await d.run('UPDATE payments SET received=? WHERE id=?', on ? now : 0, id);
    if (on || body.agent) ctx.waitUntil((async () => { const v = { 'المبلغ': r2(l.reduce((s, r) => s + r.s, 0)) }; await tell(d, l[0].agent_id, await text(d, 'n_got', v), await text(d, 'n_got_b', v), origin); })());
  } else if (op === 'agent') {
    const nm = str(body.name, 60) || bad('name'), ph = phone(body.phone), k = pkey(ph), pct = Math.min(100, money(body.pct)); if (k.length < 7) bad('badphone');
    if (await d.one('SELECT id FROM agents WHERE pkey=? AND id<>?', k, id)) bad('dupphone', 409);
    if (id) await d.run('UPDATE agents SET name=?,phone=?,pkey=?,pct=? WHERE id=?', nm, ph, k, pct, id); else await d.run('INSERT INTO agents(name,phone,pkey,pct,created) VALUES(?,?,?,?,?)', nm, ph, k, pct, now);
  } else if (op === 'agentlink') { const t = rnd(18); const r = await d.run('UPDATE agents SET setup_hash=?,setup_until=? WHERE id=? AND active=1', await sha(t), now + 7 * DAY, id); if (!r.meta.changes) bad('not found', 404); return { link: origin + '/agent#s=' + t }; }
  else if (op === 'agenttoggle') await d.batch([['UPDATE agents SET active=1-active,setup_hash=NULL WHERE id=?', id], ['DELETE FROM agent_sessions WHERE agent_id=?', id], ['DELETE FROM push_subs WHERE agent_id=? AND agent_id>0', id]]);
  else if (op === 'assign') { await bld(); const g = int(body.agent, 0, 1e12); if (g && !(await d.one('SELECT id FROM agents WHERE id=?', g))) bad('not found', 404); await d.run('UPDATE buildings SET agent_id=? WHERE id=?', g || null, id); }
  else if (op === 'push') { await saveSub(d, 0, body.sub); return { ok: 1 }; }
  else if (op === 'pushtest') { await tell(d, 0, await text(d, 'app_name'), await text(d, 'p_test_b'), origin); return { ok: 1 }; }
  else if (op === 'stock') {
    const last = await d.one('SELECT to_ts FROM stocktakes ORDER BY id DESC LIMIT 1'), from = body.from ? int(body.from, 0, now) : last ? last.to_ts : 0, to = body.to ? int(body.to, from, now) : now, s = await stock(d, from, to);
    if (body.save) await d.run('INSERT INTO stocktakes(from_ts,to_ts,data,note,created) VALUES(?,?,?,?,?)', from, to, JSON.stringify(s), str(body.note, 300), now);
    return { stock: s, saved: (await d.all('SELECT * FROM stocktakes ORDER BY id DESC LIMIT 60')).map(r => ({ id: r.id, note: r.note, created: r.created, ...JSON.parse(r.data) })) };
  } else if (op === 'delstock') { await d.run('DELETE FROM stocktakes WHERE id=?', id); return { ok: 1 }; }
  else if (op === 'newmanager') { await bld(); await newManager(d, id); }
  else if (op === 'delbuilding') { await bld(); await d.batch(wipe(id)); }
  else if (op === 'batch') {
    const n = int(body.n, 1, 500), r = await d.one('INSERT INTO batches(label,n,created) VALUES(?,?,?) RETURNING id', str(body.label, 80), n, now), l = Array.from({ length: n }, () => ['INSERT INTO posters(code,batch_id) VALUES(?,?)', code(), r.id]);
    for (let i = 0; i < l.length; i += 50) await d.batch(l.slice(i, i + 50));
  } else if (op === 'posters') return { posters: await d.all('SELECT p.code,p.claimed,b.name FROM posters p LEFT JOIN buildings b ON b.id=p.building_id WHERE p.batch_id=? ORDER BY p.rowid', id) };
  else if (op === 'batchlabel') await d.run('UPDATE batches SET label=? WHERE id=?', str(body.label, 80), id);
  else if (op === 'delbatch') { if (await d.one('SELECT code FROM posters WHERE batch_id=? AND building_id IS NOT NULL LIMIT 1', id)) bad('usedbatch', 409); await d.batch([['DELETE FROM posters WHERE batch_id=?', id], ['DELETE FROM batches WHERE id=?', id]]); }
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
    const lim = { ring_seconds: [15, 90], photo_hours: [1, 24], grace_days: [0, 60], def_price: [0, 1e5], def_months: [1, 24], trial_days: [0, 730], agent_pct: [0, 100], poster_days: [30, 3650] };
    for (const k in DEFAULTS) if (k in body) await setKey(d, 'cfg_' + k, String(k === 'whatsapp' ? phone(body[k]) : k === 'def_price' ? money(body[k]) : lim[k] ? int(body[k], ...lim[k]) : body[k] ? 1 : 0));
  } else if (op !== 'all') bad('not found', 404);
  return { cfg: await settings(d), texts: Object.fromEntries((await d.all('SELECT key,value FROM texts')).map(r => [r.key, r.value])),
    buildings: await d.all('SELECT b.id,b.code,b.name,b.area,b.phone,b.notes,b.manager_token,b.active,b.price,b.months,b.paid_until,b.created,b.agent_id,b.self,b.mname,(SELECT x.label FROM posters p JOIN batches x ON x.id=p.batch_id WHERE p.code=b.code) AS shop,' + BLDCOUNT + ' FROM buildings b ORDER BY b.id DESC', now - DAY),
    ads: await d.all('SELECT * FROM ads ORDER BY id DESC'), contacts: await d.all('SELECT * FROM contacts WHERE building_id IS NULL ORDER BY id DESC'),
    payments: await d.all(PAYQ + ' ORDER BY p.id DESC LIMIT 200'),
    month: (await d.one('SELECT COALESCE(SUM(amount-commission),0) AS s FROM payments WHERE created>?', now - 30 * DAY)).s,
    batches: await d.all('SELECT x.*,(SELECT COUNT(*) FROM posters p WHERE p.batch_id=x.id AND p.building_id IS NOT NULL) AS used FROM batches x ORDER BY x.id DESC'),
    vapid: (await vapid(d)).pub, agents: (await d.all('SELECT a.id,a.name,a.phone,a.pct,a.active,a.created,a.pass IS NOT NULL AS joined,(SELECT COUNT(*) FROM buildings b WHERE b.agent_id=a.id) AS blds,(SELECT COALESCE(SUM(amount-commission),0) FROM payments p WHERE p.agent_id=a.id AND p.received=0) AS due,(SELECT COALESCE(SUM(commission),0) FROM payments p WHERE p.agent_id=a.id) AS com FROM agents a ORDER BY a.active DESC,a.id DESC')).map(a => ({ ...a, due: r2(a.due), com: r2(a.com) })),
    open: await d.all(PAYQ + ' WHERE p.agent_id IS NOT NULL AND p.received=0 ORDER BY p.id DESC LIMIT 500') };
}

// مرة كل يوم حوالي 10 الصبح ببيروت: قبل أسبوع، قبل يوم، ويوم اللي خلص
async function renewals(d, now, origin) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Beirut' }).formatToParts(new Date(now)).map(x => [x.type, x.value])), today = `${p.year}-${p.month}-${p.day}`;
  if (+p.hour < 10) return;
  if (!(await d.run("INSERT INTO settings(key,value) VALUES('remind_day',?1) ON CONFLICT(key) DO UPDATE SET value=?1 WHERE value<>?1", today)).meta.changes) return;
  for (const [from, to, k] of [[6, 7, 'n_week'], [0, 1, 'n_day'], [-1, 0, 'n_end']]) for (const b of await d.all('SELECT id,name,agent_id,self FROM buildings WHERE active=1 AND paid_until>? AND paid_until<=? LIMIT 40', now + from * DAY, now + to * DAY))
    if (b.self) await pushTo(d, await d.all('SELECT * FROM devices WHERE building_id=? AND manager=1', b.id), { t: 'info', title: await text(d, k, { 'البناية': b.name }), body: await text(d, 'n_renew_self') }, origin);
    else for (const who of new Set([0, b.agent_id || 0])) await tell(d, who, await text(d, k, { 'البناية': b.name }), await text(d, 'n_renew_b'), origin);
}
const PAGES = [[/^\/$/, '/index.html'], [/^\/b\/[a-z0-9]{8}$/, '/visitor.html'], [/^\/app$/, '/app.html'], [/^\/admin$/, '/admin.html'], [/^\/agent$/, '/agent.html'], [/^\/privacy$/, '/privacy.html'], [/^\/sheet$/, '/sheet.html']];
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), path = url.pathname, d = db(env);
    try {
      const page = PAGES.find(p => p[0].test(path));
      if (page) {
        const r = await env.ASSETS.fetch(new Request(url.origin + page[1])), h = new Headers(r.headers);
        h.set('content-security-policy', CSP); h.set('x-content-type-options', 'nosniff'); h.set('referrer-policy', 'no-referrer'); h.set('cache-control', 'no-cache'); ['etag', 'last-modified', 'content-length'].forEach(k => h.delete(k)); h.set('permissions-policy', 'geolocation=(), microphone=()');
        if (path === '/admin' || path === '/agent') h.set('x-robots-tag', 'noindex');
        const ver = String(env.VER?.id || 'dev').slice(0, 8), html = (await r.text()).replace(/(src|href)="(\/[\w-]+\.(?:js|css))"/g, `$1="$2?v=${ver}"`);
        return new Response(html, { status: r.status, headers: h });
      }
      if (path === '/manifest.webmanifest') {
        const h = url.searchParams.get('h'), pg = ['admin', 'agent'].includes(url.searchParams.get('p')) ? '/' + url.searchParams.get('p') : '/app', nm = await text(d, { '/admin': 'pwa_admin', '/agent': 'pwa_agent' }[pg] || 'app_name'), ic = { '/admin': 'admin', '/agent': 'team' }[pg] || 'app', full = pg === '/app' ? nm : nm + ' · ' + await text(d, 'app_name');
        return new Response(JSON.stringify({ id: pg, name: full, short_name: nm, lang: 'ar', dir: 'rtl', start_url: pg + (h && /^[\w-]{20,60}$/.test(h) ? '?h=' + h : ''), scope: pg, display: 'standalone', background_color: { admin: '#3d0f16', team: '#062f27', app: '#0f2563' }[ic], theme_color: { admin: '#7a1f1f', team: '#0c5a45', app: '#12397f' }[ic],
          icons: [{ src: `/${ic}-icon-192.png`, sizes: '192x192', type: 'image/png' }, { src: `/${ic}-icon-512.png`, sizes: '512x512', type: 'image/png' }, { src: `/${ic}-icon-mask.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-store' } });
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
      else if (path.startsWith('/api/g/') && post) out = await agent(req, d, path, body, ip, ctx, url.origin);
      else if (path.startsWith('/api/admin/') && post) out = await admin(req, d, path, body, ip, ctx, url.origin);
      else bad('not found', 404);
      return out instanceof Response ? out : json(out);
    } catch (e) {
      if (e instanceof Err) return json({ error: e.message }, e.status);
      console.error(e.stack || e); return json({ error: 'err_any' }, 500);
    }
  },
  async scheduled(_e, env, ctx) {
    const d = db(env), cfg = await settings(d), now = Date.now();
    await d.batch([['UPDATE rings SET photo=NULL WHERE photo IS NOT NULL AND created<?', now - cfg.photo_hours * 3600000], ['DELETE FROM rings WHERE created<?', now - DAY], ['DELETE FROM hits WHERE reset<?', now], ['DELETE FROM admin_sessions WHERE expires<?', now], ['DELETE FROM agent_sessions WHERE expires<?', now]]);
    await renewals(d, now, env.ORIGIN || 'https://bab.wamdah.ca').catch(e => console.error(e.stack || e));
  },
};

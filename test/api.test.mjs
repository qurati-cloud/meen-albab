import assert from 'node:assert/strict'; import crypto from 'node:crypto'; import worker from '../src/worker.js'; import { makeEnv } from './server.mjs'; import { encrypt, sendPush, newVapid, goodEndpoint, unb64u } from '../src/push.js';
const env = makeEnv(); let waits = [], ip = '1.1.1.1', pushed = [];
const call = async (p, body, tok, raw) => { const r = await worker.fetch(new Request('https://x.test/api/' + p, { method: body ? 'POST' : 'GET', headers: { 'cf-connecting-ip': ip, ...(tok && { authorization: 'Bearer ' + tok }) }, body: body && JSON.stringify(body) }), env, { waitUntil: q => waits.push(q) }); await Promise.all(waits); waits = []; return raw ? r : { s: r.status, ...(await r.json()) }; };
// تشفير التنبيه: منفكّه متل ما بيفكّه المتصفح (RFC 8291)
const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const auth = crypto.randomBytes(16);
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: ua.getPublicKey('base64url'), auth: auth.toString('base64url') } };
const decrypt = b => { b = Buffer.from(b); const salt = b.subarray(0, 16), as = b.subarray(21, 86), ct = b.subarray(86); const hk = (s, i, inf, n) => Buffer.from(crypto.hkdfSync('sha256', i, s, inf, n)); const ikm = hk(auth, ua.computeSecret(as), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), as]), 32); const d = crypto.createDecipheriv('aes-128-gcm', hk(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hk(salt, ikm, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(ct.subarray(-16)); const p = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]); assert.equal(p.at(-1), 2); return p.subarray(0, -1).toString(); };
assert.equal(decrypt(await encrypt(sub, 'مرحبا')), 'مرحبا');
globalThis.fetch = async (u, o) => { const [, jwt, k] = o.headers.Authorization.match(/t=([^,]+), k=(.+)/), [a, b, c] = jwt.split('.'); const key = await crypto.subtle.importKey('raw', unb64u(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); assert(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64u(c), Buffer.from(a + '.' + b))); pushed.push(JSON.parse(decrypt(o.body))); return new Response(null, { status: 201 }); };
assert(!goodEndpoint('https://evil.com/x')); assert(!goodEndpoint('https://evilgoogleapis.com/x')); assert(goodEndpoint(sub.endpoint));
// أدمن
assert.equal((await call('admin/all', {})).s, 401); assert.equal((await call('admin/setup', { setup: 'no', password: 'longenough' })).s, 403);
const adm = (await call('admin/setup', { setup: 'local-setup', password: 'longenough' })).token; assert(adm);
assert.equal((await call('admin/setup', { setup: 'local-setup', password: 'otherpass1' })).s, 403, 'رابط الإعداد لمرة وحدة');
assert.equal((await call('admin/login', { password: 'wrong-pass' })).s, 403); assert.equal((await call('admin/login', { password: 'longenough' })).s, 200);
const mk = async n => (await call('admin/building', { name: n, area: 'الحمرا', price: 5, months: 1, trial: 30 }, adm)).buildings[0];
const b = await mk('بناية النور'), b2 = await mk('بناية تانية');
// مسؤول
const mgr = (await call('a/join', { type: 'm', token: b.manager_token, name: 'سامر' })).token; let M = await call('a/m/generate', { floors: 3, per: 2 }, mgr); assert.equal(M.units.length, 6);
assert.equal((await call('a/m/addunit', { number: '3' }, mgr)).s, 409); M = await call('a/m/addunit', { kind: 'guard' }, mgr); assert.equal(M.units.length, 7);
const u5 = M.units.find(u => u.number === '5'), u6 = M.units.find(u => u.number === '6');
assert.equal((await call('a/m/rename', { name: 'بناية الورد' }, mgr)).name, 'بناية الورد'); assert.equal((await call('a/m/rename', { name: ' ' }, mgr)).s, 400); assert.equal((await call('admin/m/rename', { building: b.id, name: 'بناية النور' }, adm)).name, 'بناية النور'); assert.equal((await call('v/' + b.code)).name, 'بناية النور');
// ساكن
const r1 = (await call('a/join', { type: 'u', token: u5.token, name: 'علي' })), t1 = r1.token; assert.equal((await call('a/state', null, t1)).approved, false); assert.equal((await call('a/rings', null, t1)).s, 403, 'قبل الموافقة ممنوع'); assert.equal((await call('a/state', null, t1)).unitToken, null);
assert.equal((await call(`v/${b.code}/ring`, { unit: u5.id })).s, 409); M = await call('a/m/list', {}, mgr); await call('a/m/device', { id: M.devices.find(x => !x.approved).id, approve: 1 }, mgr); assert.equal((await call('a/state', null, t1)).owner, true);
assert.equal((await call('a/m/list', {}, t1)).s, 403, 'الساكن مش مسؤول'); assert.equal((await call('a/m/rename', { name: 'x' }, t1)).s, 403); assert.equal((await call('a/push', { sub: { endpoint: 'https://evil.com', keys: {} } }, t1)).s, 400); await call('a/push', { sub }, t1);
// تاني تلفون بنفس البيت: موافقة صاحب الشقة
const t2 = (await call('a/join', { type: 'u', token: u5.token, name: 'مريم' })).token; assert.equal(pushed.at(-1).t, 'info'); let F = await call('a/family', {}, t1); const mar = F.devices.find(x => x.name === 'مريم'); assert.equal((await call('a/family', { id: mar.id, approve: 1 }, t2)).s, 403); await call('a/family', { id: mar.id, approve: 1 }, t1); assert.equal((await call('a/state', null, t2)).approved, true);
// آيفون: نقل الجلسة مرة وحدة
const h1 = await call('a/handoff', { handoff: r1.handoff }); assert(h1.token); assert.equal((await call('a/handoff', { handoff: r1.handoff })).s, 404); assert.equal((await call('a/state', null, t1)).s, 401); const T = h1.token;
// الزائر
let v = await call('v/' + b.code); assert.equal(v.units.find(u => u.id === u5.id).on, true); assert.equal(v.units.find(u => u.id === u6.id).on, false); assert(!JSON.stringify(v).includes(u5.token) && !JSON.stringify(v).includes('علي'));
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), crypto.randomBytes(500)]).toString('base64'); const ring = await call(`v/${b.code}/ring`, { unit: u5.id, photo: jpg }); assert(ring.token); assert.equal(pushed.at(-1).title, 'مين عالباب؟'); assert(pushed.at(-1).body.includes('شقة 5'));
let R = (await call('a/rings', null, T)).rings; assert.equal(R[0].photo, 1); assert.equal((await call('a/photo/' + R[0].id, null, T, 1)).headers.get('content-type'), 'image/jpeg');
const o = (await call('admin/m/addunit', { building: b2.id, number: '1' }, adm)).units[0]; const ot = (await call('a/join', { type: 'u', token: o.token, name: 'غريب' })).token; const od = (await call('admin/m/list', { building: b2.id }, adm)).devices[0]; await call('admin/m/device', { building: b2.id, id: od.id, approve: 1 }, adm);
assert.equal((await call('a/photo/' + R[0].id, null, ot, 1)).status, 404, 'شقة تانية ما بتشوف الصورة'); await call('a/reply', { id: R[0].id, reply: 'coming' }, ot); assert.equal((await call('v/ring/' + ring.token)).reply, '');
await call('a/m/delunit', { id: o.id }, mgr); assert.equal((await call('admin/m/list', { building: b2.id }, adm)).units.length, 1, 'المسؤول ما بيلمس بناية تانية');
await call('a/reply', { id: R[0].id, reply: 'who' }, T); assert.equal((await call('v/ring/' + ring.token)).reply, 'who'); await call('v/ring/' + ring.token, { note: 'أبو علي' }); assert(pushed.at(-1).body.includes('أبو علي')); await call('a/reply', { id: R[0].id, reply: 'coming' }, T); assert.equal((await call('v/ring/' + ring.token)).reply, 'coming');
// تكرار التنبيه بعد 9 ثواني
ip = '2.2.2.2'; const g = await call(`v/${b.code}/ring`, { unit: u5.id }); let n = pushed.length; await call('v/ring/' + g.token); assert.equal(pushed.length, n); env.raw.exec('UPDATE rings SET created=created-10000'); await call('v/ring/' + g.token); assert.equal(pushed.length, n + 1);
// مخفي + صورة إلزامية + صامت
await call('a/settings', { show_mode: 'hidden', need_photo: 1 }, T); v = await call('v/' + b.code); assert(v.hidden && !v.units.some(u => u.id === u5.id)); assert.equal((await call(`v/${b.code}/find`, { number: '5' })).id, u5.id); assert.equal((await call(`v/${b.code}/ring`, { unit: u5.id })).error, 'v_photo_need');
await call('a/settings', { mute: 1 }, T); n = pushed.length; assert((await call(`v/${b.code}/ring`, { unit: u5.id, kind: 'parcel' })).token); assert.equal(pushed.length, n, 'الإيقاف بيمنع التنبيه'); await call('a/settings', { mute: 0 }, T);
// حد الدقّات
ip = '3.3.3.3'; let last; for (let i = 0; i < 4; i++) last = await call(`v/${b.code}/ring`, { unit: u5.id, kind: 'parcel' }); assert.equal(last.s, 429);
// نصوص + اشتراك
await call('admin/text', { key: 'v_ring', value: 'رنّ' }, adm); assert.equal((await call('texts')).texts.v_ring, 'رنّ'); await call('admin/text', { key: 'v_ring', reset: 1 }, adm); assert(!(await call('texts')).texts.v_ring);
let P = await call('admin/until', { id: b.id, date: '2030-01-31' }, adm); P = await call('admin/pay', { id: b.id, amount: 5, months: 1 }, adm); assert.equal(new Date(P.buildings.find(x => x.id === b.id).paid_until).toISOString().slice(0, 10), '2030-02-28'); assert.equal(P.month, 5);
await call('admin/until', { id: b.id, date: '2020-01-01' }, adm); assert.equal((await call('v/' + b.code)).error, 'v_stopped'); await call('admin/pay', { id: b.id, amount: 5, months: 1 }, adm); assert.equal((await call('v/' + b.code)).s, 200); await call('admin/toggle', { id: b.id }, adm); assert.equal((await call('v/' + b.code)).s, 403); await call('admin/toggle', { id: b.id }, adm);
// ثلاثة تطبيقات منفصلة عالتلفون
for (const [q, id, n, ic] of [['', '/app', 'مين عالباب؟', 'app'], ['?p=admin', '/admin', 'Admin', 'admin'], ['?p=agent', '/agent', 'الفريق', 'team']]) { const M = await (await worker.fetch(new Request('https://x.test/manifest.webmanifest' + q), env, {})).json(); assert.deepEqual([M.id, M.start_url, M.scope, M.short_name], [id, id, id, n]); for (const i of M.icons) { assert(i.src.startsWith('/' + ic + '-')); assert.equal((await env.ASSETS.fetch(new Request('https://x.test' + i.src))).status, 200); } }
// المندوبين
{ const near = (a, b) => assert(Math.abs(a - b) < .001, a + '!=' + b); ip = '9.9.9.9';
await call('admin/push', { sub }, adm); let A = await call('admin/agent', { name: 'كريم', phone: '+961 71 111 222', pct: 20 }, adm); const k = A.agents[0]; assert.equal((await call('admin/agent', { name: 'x', phone: '71111222' }, adm)).error, 'dupphone');
A = await call('admin/agent', { name: 'هادي', phone: '+96170333444', pct: 0 }, adm); const hd = A.agents.find(a => a.name === 'هادي');
const lk = (await call('admin/agentlink', { id: k.id }, adm)).link.split('#s=')[1]; assert.equal((await call('g/setup', { setup: lk, password: '123' })).error, 'g_short'); const gt = (await call('g/setup', { setup: lk, password: 'secret1' })).token; assert(gt); assert.equal((await call('g/setup', { setup: lk, password: 'secret2' })).s, 403);
assert.equal((await call('g/login', { phone: '71111222', password: 'nope99' })).s, 403); assert.equal((await call('g/login', { phone: '70333444', password: 'x' })).s, 403); assert((await call('g/login', { phone: '71 111 222', password: 'secret1' })).token);
const hk = (await call('g/setup', { setup: (await call('admin/agentlink', { id: hd.id }, adm)).link.split('#s=')[1], password: 'secret3' })).token;
let G = await call('g/building', { name: 'بناية كريم', area: 'صور', phone: '1', months: 12, price: 1 }, gt); const gb = G.buildings[0]; assert.equal(gb.price, 60, 'السعر من إعدادات الأدمن'); assert(pushed.at(-1).body.includes('بناية كريم') && pushed.at(-1).url === '/admin'); assert(!('notes' in gb)); assert.equal(G.buildings.length, 1);
// حدود الصلاحيات
for (const [o, bd] of [['pay', { id: b.id, months: 1 }], ['building', { id: b.id, name: 'hack', months: 1 }], ['newmanager', { id: b.id }], ['m/list', { building: b.id }], ['m/rename', { building: b.id, name: 'h' }]]) assert.equal((await call('g/' + o, bd, gt)).s, 404, o); assert.equal((await call('g/m/list', { building: gb.id }, hk)).s, 404);
for (const o of ['all', 'settings', 'text', 'received', 'stock', 'pay']) assert.equal((await call('admin/' + o, { id: 1 }, gt)).s, 401, o); assert.equal((await call('g/settings', {}, gt)).s, 404); assert.equal((await call('g/all', {}, adm)).s, 401);
assert.equal((await call('g/m/generate', { building: gb.id, floors: 2, per: 2 }, gt)).units.length, 4);
// دفعة: عمولة 20%، وبتضل مع المندوب لحد ما الأدمن يستلم
const before = gb.paid_until; G = await call('g/pay', { id: gb.id, months: 3, amount: 1 }, gt); assert.equal(G.payments[0].amount, 15); near(G.due, 12); near(G.com, 3); assert(G.buildings[0].paid_until > before); assert(pushed.at(-1).title.includes('15$')); assert.equal((await call('g/pay', { id: gb.id, months: 3 }, gt)).s, 429, 'كبسة مكررة');
A = await call('admin/all', {}, adm); near(A.agents.find(a => a.id === k.id).due, 12); assert.equal(A.open.length, 1);
let S = (await call('admin/stock', {}, adm)).stock; near(S.due, 12); near(S.com, 3); near(S.agents[0].got, 0); near(S.cash, S.direct); const cash0 = S.cash; n = pushed.length; await call('g/push', { sub }, gt);
A = await call('admin/received', { id: A.open[0].id, on: 1 }, adm); assert.equal(pushed.length, n + 1); assert(pushed.at(-1).body.includes('12') && pushed.at(-1).url === '/agent'); assert.equal(A.open.length, 0); await new Promise(r => setTimeout(r, 5)); S = (await call('admin/stock', { save: 1, note: 'أول جردة' }, adm)); near(S.stock.cash, cash0 + 12); near(S.stock.due, 0); assert.equal(S.saved[0].note, 'أول جردة');
await new Promise(r => setTimeout(r, 5)); S = (await call('admin/stock', {}, adm)).stock; near(S.cash, 0); assert.equal(S.agents.length, 0, 'الجردة الجديدة بتبلش من آخر وحدة');
const pid = A.payments.find(p => p.agent_id).id; A = await call('admin/received', { id: pid, on: 0 }, adm); assert.equal(A.open.length, 1); A = await call('admin/received', { agent: k.id, upto: pid }, adm); assert.equal(A.open.length, 0);
A = await call('admin/cancelpay', { id: pid }, adm); assert.equal(A.buildings.find(x => x.id === gb.id).paid_until, before); 
// نقل بناية، وتوقيف مندوب، والدفعات بتضل بعد حذف البناية
await call('admin/assign', { id: gb.id, agent: hd.id }, adm); assert.equal((await call('g/all', {}, gt)).buildings.length, 0); env.raw.exec("DELETE FROM hits WHERE key LIKE 'pay:%'"); await call('g/pay', { id: gb.id, months: 1 }, hk); await call('admin/delbuilding', { id: gb.id }, adm); A = await call('admin/all', {}, adm); assert.equal(A.open[0].name, 'بناية كريم'); await call('admin/agenttoggle', { id: hd.id }, adm); assert.equal((await call('g/all', {}, hk)).s, 401); assert.equal((await call('g/login', { phone: '70333444', password: 'secret3' })).s, 403); }
// ساكن جديد: القديم بيطلع
await call('a/m/resetunit', { id: u5.id }, mgr); assert.equal((await call('a/state', null, T)).s, 401); assert.equal((await call('a/invite', { type: 'u', token: u5.token })).s, 404);
// تغيير المسؤول
await call('admin/newmanager', { id: b.id }, adm); assert.equal((await call('a/m/list', {}, mgr)).s, 401);
// نفس التلفون بيفتح الرابط مرة تانية: ما في تسجيل مكرر
{ ip = '7.7.7.7'; const nb = (await call('admin/building', { name: 'تكرار', months: 1, price: 1, trial: 30 }, adm)).buildings[0], nU = async () => (await call('admin/m/list', { building: nb.id }, adm)); await call('admin/m/generate', { building: nb.id, floors: 1, per: 3 }, adm); const [x1, x2] = (await nU()).units;
const jm = (await call('a/join', { type: 'm', token: nb.manager_token, name: 'م' })).token; assert.equal((await call('a/invite', { type: 'm', token: nb.manager_token }, jm)).same, true); assert.equal((await call('a/join', { type: 'm', token: nb.manager_token }, jm)).token, jm);
assert.equal((await call('a/join', { type: 'u', token: x1.token }, jm)).token, jm); let q = await call('a/state', null, jm); assert(q.manager && q.owner && q.unit.number === '1'); assert.equal((await nU()).devices.length, 1);
const jr = (await call('a/join', { type: 'u', token: x2.token, name: 'س' })).token; assert.equal((await call('a/join', { type: 'u', token: x2.token }, jr)).token, jr); assert.equal((await nU()).devices.length, 2);
assert.equal((await call('a/join', { type: 'm', token: nb.manager_token }, jr)).token, jr); q = await call('a/state', null, jr); assert(q.manager && q.owner && q.unit.number === '2'); assert.equal((await nU()).devices.length, 2);
const js = (await call('a/join', { type: 'u', token: x1.token, name: 'ز' })).token, js2 = (await call('a/join', { type: 'u', token: x2.token }, js)).token; assert.notEqual(js, js2); assert.equal((await call('a/state', null, js)).s, 401); assert.equal((await nU()).devices.length, 3); assert.equal((await call('a/state', null, js2)).approved, false, 'الانتقال لشقة تانية بدو موافقة');
// تذكير التجديد: مرة وحدة باليوم
await call('admin/push', { sub }, adm); env.raw.prepare('UPDATE buildings SET paid_until=? WHERE id=?').run(Date.now() + 6.5 * 864e5, nb.id); const now0 = Date.now, at = Date.UTC(2026, 11, 22, 9); env.raw.prepare('UPDATE buildings SET paid_until=? WHERE id=?').run(at + 6.5 * 864e5, nb.id); Date.now = () => at; const n0 = pushed.length; await worker.scheduled({}, env); await worker.scheduled({}, env); Date.now = () => at + 864e5; await worker.scheduled({}, env); Date.now = now0;
const w = pushed.slice(n0).filter(x => x.title.includes('تكرار')); assert.equal(w.length, 1); assert(w[0].title.includes('أسبوع')); await call('admin/delbuilding', { id: nb.id }, adm); }
// التنضيف
env.raw.exec('UPDATE rings SET created=0'); await worker.scheduled({}, env); assert.equal(env.raw.prepare('SELECT COUNT(*) n FROM rings').get().n, 0);
await call('admin/delbuilding', { id: b.id }, adm); assert.equal((await call('v/' + b.code)).s, 404); assert.equal(env.raw.prepare('SELECT COUNT(*) n FROM units WHERE building_id=?').get(b.id).n, 0);
console.log('كل الفحوصات نجحت');

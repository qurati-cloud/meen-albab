// خادم محلي بلا حزم: D1 فوق node:sqlite، وملفات public
import { DatabaseSync } from 'node:sqlite'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createHash } from 'node:crypto';
import worker from '../src/worker.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css', png: 'image/png', webp: 'image/webp', txt: 'text/plain' };
export function makeEnv() {
  const s = new DatabaseSync(':memory:'); s.exec(fs.readFileSync(root + '/schema.sql', 'utf8'));
  s.prepare('INSERT INTO settings VALUES(?,?)').run('setup_hash', createHash('sha256').update('local-setup').digest('base64url'));
  const mk = (q, a = []) => ({ bind: (...b) => mk(q, b), run1() { const st = s.prepare(q); if (/^SELECT|RETURNING/i.test(q)) return { results: st.all(...a), meta: {} }; const r = st.run(...a); return { results: [], meta: { changes: Number(r.changes) } }; }, async first() { return this.run1().results[0] ?? null; }, async all() { return this.run1(); }, async run() { return this.run1(); } });
  return { raw: s, DB: { prepare: q => mk(q), async batch(l) { return l.map(x => x.run1()); } }, ASSETS: { async fetch(r) { const f = path.join(root, 'public', path.normalize(new URL(r.url).pathname)); return fs.existsSync(f) && fs.statSync(f).isFile() ? new Response(fs.readFileSync(f), { headers: { 'content-type': TYPES[f.split('.').pop()] || 'application/octet-stream' } }) : new Response('404', { status: 404 }); } } };
}
export function serve(port, env = makeEnv()) {
  return new Promise(ok => { const srv = http.createServer(async (q, a) => { const c = []; for await (const x of q) c.push(x); const r = await worker.fetch(new Request(`http://localhost:${port}${q.url}`, { method: q.method, headers: q.headers, body: c.length ? Buffer.concat(c) : undefined }), env, { waitUntil: p => p.catch(console.error) }); a.writeHead(r.status, Object.fromEntries(r.headers)); a.end(Buffer.from(await r.arrayBuffer())); }).listen(port, () => ok({ srv, env })); });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(8787); console.log('http://localhost:8787/admin#setup=local-setup'); }

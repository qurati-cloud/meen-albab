const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const TX = Object.fromEntries(MB_TEXTS.filter(x => x[0] !== 'g').map(x => [x[0], x[2]])); let WHATSAPP = '';
const t = (k, v = {}) => (TX[k] ?? '').replace(/\{([^}]+)\}/g, (m, n) => v[n] ?? m);
const h = (k, v) => esc(t(k, v)).replace(/\n/g, '<br>');
let TOKEN = null;
async function api(path, body, raw) {
  let r; try { r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { ...(TOKEN && { authorization: 'Bearer ' + TOKEN }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); }
  catch { throw Object.assign(Error('err_net'), { status: 0 }); }
  if (raw && r.ok) return r.blob();
  const d = await r.json().catch(() => ({ error: 'err_any' })); if (!r.ok) throw Object.assign(Error(d.error), { status: r.status }); return d;
}
async function loadTexts() { try { const r = await api('texts'); Object.assign(TX, r.texts); WHATSAPP = r.whatsapp; } catch {} document.title = t('app_name'); const s = document.createElement('style'); s.textContent = '.prv::after{content:' + JSON.stringify(t('pr_link')) + '}'; document.head.append(s); }
const errText = e => e.status === 429 ? t(window.SLOW || 'v_slow') : t(e.message) || (window.ERRS || {})[e.message] || t('err_any');
let toastT; function toast(m, isBad) { let e = $('#toast'); if (!e) { e = document.createElement('div'); e.id = 'toast'; e.setAttribute('role', 'status'); document.body.append(e); } e.textContent = m; e.className = isBad ? 'on bad' : 'on'; clearTimeout(toastT); toastT = setTimeout(() => e.className = '', 3200); }
// رقم لبناني بلا رمز البلد: منزيد 961
const intl = p => { let d = String(p || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)); const plus = /^\s*(\+|00)/.test(d); d = d.replace(/\D/g, '').replace(/^00/, ''); if (plus || !d) return d; if (/^0\d{7}$/.test(d)) return '961' + d.slice(1); return /^(3\d{6}|[78]\d{7})$/.test(d) ? '961' + d : d; };
const wa = (p, m) => 'https://wa.me/' + intl(p) + '?text=' + encodeURIComponent(m);
const openWa = (p, m) => window.open(wa(p, m), '_blank', 'noopener');
async function copyText(s) { try { await navigator.clipboard.writeText(s); } catch { const a = document.createElement('textarea'); a.value = s; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); } toast(t('copied')); }
const dt = ms => new Intl.DateTimeFormat('ar-LB-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(ms);
const tm = ms => new Intl.DateTimeFormat('ar-LB-u-nu-latn', { hour: 'numeric', minute: '2-digit' }).format(ms);
const floorName = f => f === 0 ? t('v_ground') : t('v_floor', { 'رقم': f });
const credit = '<p class="credit"><a href="https://wamdah.ca" target="_blank" rel="noopener"><img src="/wamdah.png" alt="Wamdah" width="34" height="34"></a> <span>Developed by <a href="https://wamdah.ca" target="_blank" rel="noopener">wamdah.ca</a></span> <a href="/privacy" class="prv"></a></p>';
// كل زر عليه data-a بينادي الدالة A[اسمه]
const A = {};
document.addEventListener('click', async e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const f = A[b.dataset.a]; if (!f) return; e.preventDefault(); b.disabled = true; try { await f(b.dataset, b); } catch (x) { console.error(x); toast(errText(x), 1); } finally { b.disabled = false; } });
document.addEventListener('submit', async e => { const f = e.target.closest('form[data-f]'); if (!f) return; e.preventDefault(); const b = $('button:not([type=button])', f); if (b) b.disabled = true; const v = Object.fromEntries(new FormData(f)); $$('input[type=checkbox]', f).forEach(c => v[c.name] = c.checked ? 1 : 0); try { await A[f.dataset.f](v, f); } catch (x) { console.error(x); toast(errText(x), 1); } finally { if (b) b.disabled = false; } });
// ---- تثبيت التطبيق: كبسة وحدة، والمتصفح بيعرف الجهاز. إذا المتصفح ما بيسمح بالكبسة، منعرض خطوات هالجهاز بالذات ----
const UA = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), standalone = matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
let deferred; addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; }); addEventListener('appinstalled', () => { deferred = null; $$('.inst').forEach(x => x.remove()); toast(t('i_done')); });
const instHelp = () => /FBAN|FBAV|Instagram|; wv\)/.test(UA) ? ['i_inapp'] : ios ? ['a_ios1', 'a_ios2'] : /Android/.test(UA) ? ['i_and1', 'i_and2'] : /Firefox/.test(UA) ? ['i_ff'] : /Macintosh/.test(UA) && !/Chrome|Edg/.test(UA) ? ['i_mac1', 'i_mac2'] : ['i_pc1', 'i_pc2'];
const instCard = () => standalone ? '' : `<div class="card inst"><button class="full sec" data-a="inst">${h('a_install')}</button><div class="ih"></div></div>`;
A.inst = async (d, b) => {
  for (let i = 0; !deferred && !ios && i < 15; i++) await new Promise(r => setTimeout(r, 100));
  if (deferred) { const e = deferred; deferred = null; e.prompt(); await e.userChoice; return; }
  b.nextElementSibling.innerHTML = `<ol style="margin-top:12px">${instHelp().map(k => `<li>${h(k)}</li>`).join('')}</ol><p class="mut" style="margin:0">${h('i_already')}</p>`;
};

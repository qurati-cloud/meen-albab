// مشترك بين لوحة الإدارة وصفحة المندوب. كل صفحة بتحدد BASE وcall وact وdraw
let X, open = null, man, BASE; const DAYMS = 864e5; const B = () => X.buildings.find(b => b.id === open);
const pName = n => [1, 3, 6, 12].includes(+n) ? t('per_' + n) : n == 2 ? 'شهران' : n + (n <= 10 ? ' أشهر' : ' شهر');
const pick = (n, cur) => { const l = [...new Set([1, 3, 6, 12, +cur])].sort((a, b) => a - b); return `<fieldset class="per"><legend>${h('per_t')}</legend>${l.map(m => `<label><input type="radio" name="${n}" value="${m}" ${m == cur ? 'checked' : ''}><span>${esc(pName(m))}</span></label>`).join('')}</fieldset>`; };
const r2 = x => Math.round(x * 100) / 100;
// نفس حساب الخادم: من آخر تاريخ مدفوع، أو من اليوم إذا خلص
const nextDate = (b, m) => { const d = new Date(Math.max(Date.now(), b.paid_until)), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d; };
const payNote = f => { const e = f.querySelector('.until'); if (e) e.textContent = t('sub_till', { 'تاريخ': dt(nextDate(B(), +f.querySelector('.per input:checked').value)) }); };
// تغيير المدة بيحسب المبلغ لحاله، وفيك تعدّله بعدها
document.addEventListener('change', e => { const i = e.target; if (!i.matches('.per input')) return; const f = i.form, a = f.querySelector('[data-amt]'); a.value = r2(+a.dataset.price / +a.dataset.per * +i.value); payNote(f); });
document.addEventListener('input', e => { const a = e.target; if (a.matches('[data-amt]') && !a.form.matches('[data-f=pay]')) { a.dataset.price = a.value || 0; a.dataset.per = a.form.querySelector('.per input:checked').value; } });
const amt = (l, n, price, per) => inp(l, n, price, num + ` required data-amt data-price="${price}" data-per="${per}"`);
const inp = (l, n, v = '', a = '') => `<label>${l}<input name="${n}" value="${esc(v)}" ${a}></label>`, ck = (l, n, v) => `<label class="ck"><input type="checkbox" name="${n}" ${v ? 'checked' : ''}>${l}</label>`, num = 'type="number" min="0" step="any" inputmode="decimal"';
const st = b => { const g = X.cfg.grace_days * DAYMS, n = Date.now(); return !b.active ? [t('st_off'), 'no'] : b.paid_until > n ? [t('st_on'), 'ok'] : b.paid_until + g > n ? [t('st_grace'), 'ad'] : [t('st_end'), 'no']; };
A.openB = async d => { man = await api(BASE + 'm/list', { building: +d.id }); open = +d.id; draw(); scrollTo(0, 0); }; A.closeB = async () => { open = null; await go(); };
window.manageCall = async (op, b = {}) => { man = await api(BASE + 'm/' + op, { ...b, building: open }); B().name = man.name; draw(); toast(t('saved')); };
const mgrLink = () => location.origin + '/app#m=' + B().manager_token; A.cMgr = () => copyText(mgrLink()); A.wMgr = () => openWa(B().phone, t('w_manager', { 'البناية': B().name, 'الرابط': mgrLink() }));
A.nMgr = async () => { if (!confirm(t('mgr_newq'))) return; await call('newmanager', { id: open }); man = await api(BASE + 'm/list', { building: open }); draw(); toast(t('saved')); };
A.wReceipt = () => { const p = X.payments.find(p => p.building_id === open); if (!p) return toast(t('g_nopay'), 1); openWa(B().phone, t('w_receipt', { 'البناية': B().name, 'المبلغ': p.amount, 'المدة': pName(p.months), 'تاريخ': dt(B().paid_until) })); }; A.wRemind = () => openWa(B().phone, t('w_remind', { 'البناية': B().name, 'تاريخ': dt(B().paid_until) }));
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; let deferred; addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; if (X && !open && !document.activeElement?.matches('input,textarea,select')) draw(); });
const instCard = () => deferred ? `<button class="full sec" style="margin-bottom:12px" data-a="inst">${h('a_install')}</button>` : '';
const pushCard = why => (canPush && (Notification.permission !== 'granted' || !store.get('mb_p_' + BASE)) ? `<div class="card live"><h3>${h('a_push_t')}</h3><p class="mut">${esc(why)}</p><button class="full" data-a="pushOn">${h('a_push_btn')}</button></div>` : '');
async function pushSub() { const reg = await navigator.serviceWorker.ready; let s = await reg.pushManager.getSubscription(); s ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(X.vapid.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) }); await api(BASE + 'push', { sub: s.toJSON() }); store.set('mb_p_' + BASE, 1); }
A.pushOn = async () => { if (await Notification.requestPermission() !== 'granted') return toast(t('a_push_denied'), 1); await pushSub(); draw(); toast(t('a_push_ok')); };
A.inst = async () => { deferred.prompt(); await deferred.userChoice; deferred = null; draw(); };
const keepPush = () => { if (canPush && Notification.permission === 'granted' && store.get('mb_p_' + BASE)) pushSub().catch(console.error); };
// إشعار وصل والصفحة مفتوحة: منحدّث الأرقام إذا ما في كتابة أو تفاصيل مفتوحة
navigator.serviceWorker?.addEventListener('message', e => { if (e.data.t === 'money' && TOKEN && X && !open && !document.activeElement?.matches('input,textarea,select')) go().catch(console.error); });
// كبسة عاللوغو: رجوع لأول صفحة مع تحديث الأرقام
A.home = async () => { if (!TOKEN || !X) return; open = null; tab = 'b'; await go(); scrollTo(0, 0); };

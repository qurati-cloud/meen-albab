let taps = [];
A.logo = () => { taps = taps.filter(x => Date.now() - x < 2500); taps.push(Date.now()); if (taps.length >= 5) location.href = '/admin'; };
// الساكن المسجّل بيفوت دغري على تطبيقه
if (store.get('mb_t')) location.replace('/app'); else loadTexts().then(() => { $('#app').innerHTML = `<main class="hero"><img src="/logo.webp" alt="${h('app_name')}" data-a="logo"><h1>${h('app_name')}</h1><p class="mut">${h('app_tag')}</p><p>${h('home_text')}</p><div class="stack"><a class="btn full" href="/app">${h('home_enter')}</a>${WHATSAPP ? `<a class="btn sec full" target="_blank" rel="noopener" href="${esc(wa(WHATSAPP, t('home_contact_msg')))}">${h('home_contact')}</a>` : ''}</div>${credit}</main>`; });

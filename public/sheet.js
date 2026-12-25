// معاينة شكل الورقة، بباركود للعرض بس
loadTexts().then(async () => { document.body.style.background = '#c9d3e3'; $('#app').innerHTML = '<main class="wide"><div class="sheets"></div></main>'; for (const i of [0, 1]) { const c = await posterSide(i, 5, i ? null : 'abcdefgh'); c.setAttribute('role', 'img'); c.setAttribute('aria-label', i ? 'قفا الورقة' : 'وجه الورقة'); $('.sheets').append(c); } });

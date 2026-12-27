'use strict';
/**
 * El menú JOTA. Lo que pidió el dueño: que se note en qué botón está y cuáles son sus opciones.
 * La sección abierta es la única llena de color, unida a sus opciones; la pantalla donde está va oscura y dice «Está aquí». Todo cabe sin bajar y se toca donde se lee.
 */
module.exports = async ({ abrir, assert, foto }) => {
  const TINTA = 'rgb(21, 25, 31)', BLANCO = 'rgb(255, 255, 255)';
  const hash = (p) => p.evaluate(() => location.hash);
  const abierto = (p) => p.evaluate(() => Menu.abierto());
  const nombre = (p, que) => p.locator('.radial [data-' + (que.includes('/') ? 'op' : 'sec') + '="' + que + '"] .nom');
  const foco = (p) => p.evaluate(() => { const e = document.activeElement; return e.dataset.op || e.dataset.sec || (e.classList.contains('centro') ? 'centro' : e.innerText.trim()); });
  await Promise.all([seVe('admin'), seVe('asistente'), seUsa()]);

  /** Corre en la página: lo que muestra el menú abierto y lo que esté mal (tapado, cortado, por fuera, letra pequeña). */
  function mirar() {
    const capa = document.querySelector('.radial-capa'), malos = [], W = innerWidth, H = innerHeight, cel = Math.min(W, H) < 600;
    const de = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest('button'); };
    const hex = (c) => { const e = document.createElement('i'); e.style.color = c; return e.style.color; };
    const botones = [...capa.querySelectorAll('button')].map((b) => {
      const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n, area = 0;
      while ((n = w.nextNode())) {
        const g = document.createRange(), t = n.textContent.trim(); g.selectNodeContents(n);
        for (const q of g.getClientRects()) {
          if (q.left < 0 || q.top < 0 || q.right > W || q.bottom > H) malos.push('se sale de la pantalla: ' + t);
          else for (const [x, y] of [[q.left + 1, q.top + q.height * .3], [q.right - 1, q.top + q.height * .3], [q.left + 1, q.top + q.height * .7], [q.right - 1, q.top + q.height * .7]]) if (de(x, y) !== b) { malos.push('tapado o por fuera de su botón: ' + t); break; }
        }
        const px = parseFloat(getComputedStyle(n.parentElement).fontSize); if (px < (cel ? 11 : 12) - .01) malos.push('letra de ' + px + ' px: ' + t);
      }
      const r = b.getBoundingClientRect(); for (let x = r.left + 2; x < r.right; x += 4) for (let y = r.top + 2; y < r.bottom; y += 4) if (de(x, y) === b) area += 16;
      if (area < 1700) malos.push('difícil de tocar: ' + b.innerText + ' (' + area + ' px²)');
      const e = getComputedStyle(b); return { id: b.dataset.op || b.dataset.sec || '', op: !!b.dataset.op, sec: !!b.dataset.sec, fondo: e.backgroundColor, letra: e.color, aro: e.boxShadow, icono: [...b.querySelectorAll('.ico')].some((i) => i.getBoundingClientRect().width), aqui: (b.innerText.match(/Está aquí/g) || []).length, chulo: b.dataset.op ? !!b.querySelector('.ico') : null, actual: b.getAttribute('aria-current'), abre: b.getAttribute('aria-expanded'), dice: b.getAttribute('aria-label') };
    });
    // entre una opción y la siguiente hay un corte, y la sección abierta llega sin huecos por lo menos a una de ellas
    const medio = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [cx, cy] = medio(capa.querySelector('.centro'));
    const polar = ([x, y]) => [Math.hypot(x - cx, y - cy), Math.atan2(y - cy, x - cx)];
    function huecos(a, b, girando) { // puntos sin botón en el camino de una a otra: derecho, o por el arco
      const [ra, ga] = polar(a), [rb, gb] = polar(b), g = Math.atan2(Math.sin(gb - ga), Math.cos(gb - ga)); let n = 0;
      for (let i = 0; i <= 1; i += .008) { const r = ra + (rb - ra) * i, s = ga + g * i; if (!(girando ? de(cx + r * Math.cos(s), cy + r * Math.sin(s)) : de(a[0] + (b[0] - a[0]) * i, a[1] + (b[1] - a[1]) * i))) n++; }
      return n;
    }
    const ops = [...capa.querySelectorAll('.op .nom')], ab = capa.querySelector('.abierta .nom');
    ops.slice(1).forEach((b, i) => { if (!huecos(medio(ops[i]), medio(b), true)) malos.push('sin corte entre ' + ops[i].innerText + ' y ' + b.innerText); });
    if (!ops.some((b) => !huecos(medio(ab), medio(b)))) malos.push(ab.innerText + ' no se une con sus opciones');
    const ruta = capa.querySelector('.radial-donde').getBoundingClientRect(); if (ruta.left < 0 || ruta.top < 0 || ruta.right > W) malos.push('la ruta de arriba se corta');
    if (capa.scrollHeight > capa.clientHeight + 1) malos.push('hay que bajar: mide ' + capa.scrollHeight + ' y caben ' + capa.clientHeight);
    // con la pantalla al 125 % el alto de la ventana trae decimales: si la rueda lo ocupara todo, saldría una barra de bajar que no baja nada
    const cuerpo = capa.querySelector('.radial-cuerpo'), e = getComputedStyle(cuerpo); if (cuerpo.firstChild.offsetHeight + parseFloat(e.paddingTop) + parseFloat(e.paddingBottom) > capa.clientHeight - 1) malos.push('no deja ni un punto libre a lo alto');
    if (capa.scrollWidth > capa.clientWidth + 1) malos.push('se sale por el lado');
    return { malos: [...new Set(malos)], botones, adentro: !!capa.querySelector('.radial.adentro'), encabezado: (capa.querySelector('.radial-donde') || {}).innerText, colores: Object.fromEntries(Menu.MENU.map((s) => [s.id, hex(s.color)])) };
  }

  /** Todas las secciones, abiertas una por una, en computador y en celular. */
  async function seVe(rol) {
    const t = await abrir({ rol, movil: rol === 'asistente' }), p = t.page, admin = rol === 'admin';
    await p.emulateMedia({ reducedMotion: 'reduce' });
    const secs = await p.evaluate((ad) => Menu.menuPara(ad).map((s) => ({ id: s.id, label: s.label, ops: s.ops.map((o) => s.id + '/' + o.id) })), admin);
    assert.equal(secs.length, admin ? 7 : 5);
    const donde = admin ? 'finanzas/plan' : 'ventas/facturas', suya = donde.split('/')[0];
    const comoSeVe = (que) => nombre(p, que).evaluate((e) => { const s = getComputedStyle(e.closest('button')); return [s.backgroundColor, s.backgroundImage, s.boxShadow]; });
    await t.ir(donde);
    for (const [w, h] of admin ? [[1536, 730], [1280, 720], [1024, 600], [390, 664], [360, 640], [320, 568]] : [[390, 664], [360, 640], [320, 568], [820, 1180], [1366, 768]]) {
      await p.setViewportSize({ width: w, height: h });
      await p.click('.btn-jota');
      for (const s of [secs.find((x) => x.id === suya)].concat(secs.filter((x) => x.id !== suya))) {
        if (s.id !== suya) await nombre(p, s.id).click();
        await p.mouse.move(1, 1); // sin el ratón encima de ninguna
        const x = await p.evaluate(mirar), en = w + '×' + h + ' ' + s.id, ops = x.botones.filter((b) => b.op), cerradas = x.botones.filter((b) => b.sec && b.id !== s.id), ab = x.botones.find((b) => b.id === s.id);
        assert.deepEqual(x.malos, [], en + ': ' + x.malos.join('; '));
        assert.deepEqual(ops.map((b) => b.id), s.ops, en + ': las opciones de esa sección y ninguna otra');
        // qué puede tocar: la sección abierta y sus opciones son del mismo color; las demás secciones, blancas
        assert.deepEqual([ab.fondo, ab.letra, ab.abre], [x.colores[s.id], BLANCO, 'true'], en);
        assert.ok(ops.every((b) => b.letra === BLANCO && (b.fondo === x.colores[s.id] || b.id === donde)), en);
        assert.deepEqual(cerradas.map((b) => [b.fondo, b.letra, b.abre]), cerradas.map(() => [BLANCO, TINTA, 'false']), en);
        assert.equal(cerradas.length, secs.length - 1, en + ': se puede pasar a cualquier otra');
        assert.deepEqual(cerradas.concat(ab).filter((b) => !b.icono).map((b) => b.id), x.adentro && s.id !== suya ? [suya] : [], en + ': cada sección con su ícono, menos la que en un círculo pequeño dice «Está aquí»');
        // dónde está: una sola cosa lo dice en la rueda, y no solo con el color
        const aqui = x.botones.filter((b) => b.aqui);
        assert.deepEqual(aqui.map((b) => [b.id, b.aqui]), [[s.id === suya ? donde : suya, 1]], en);
        if (s.id === suya) assert.deepEqual([aqui[0].fondo, aqui[0].chulo, aqui[0].actual], [TINTA, true, 'page'], en);
        else assert.deepEqual([aqui[0].dice, aqui[0].aro, ops.some((b) => b.actual || b.chulo)], [secs.find((y) => y.id === suya).label + ', está aquí', TINTA + ' 0px 0px 0px 3px', false], en);
        assert.equal(x.encabezado.replace(/\s+/g, ' '), 'Está en ' + (admin ? 'Finanzas › Plan de capital' : 'Ventas › Facturas'), en);
        if (w === 1280 || w === 390) await foto(t, rol + '-' + w + '-' + s.id);
      }
      // con el ratón encima se nota qué va a tocar: la opción se oscurece y el círculo se pinta suave de su color
      if (w === 1280) for (const que of ['inventario', suya, 'control/usuarios']) { // quedó abierta Control, la última
        await p.mouse.move(1, 1); const sin = await comoSeVe(que); await nombre(p, que).hover(); const con = await comoSeVe(que);
        assert.deepEqual([sin[1], con[0], con[1].startsWith('linear-gradient')], ['none', sin[0], true], que + ': ' + con.join(' '));
        await p.mouse.move(1, 1);
      }
      assert.equal(await p.locator('.radial-capa').evaluate((c) => c.getAnimations({ subtree: true }).length), 0, 'sin movimiento, si así lo tiene el equipo');
      await p.keyboard.press('Escape'); assert.equal(await abierto(p), false, 'Escape lo cierra');
    }
    // con doble clic, el segundo no cae en lo que queda debajo: «Salir» detrás de «Cerrar», o una opción donde estaba la sección
    if (admin) for (const w of [1280, 390]) {
      await p.setViewportSize({ width: w, height: 720 }); await p.waitForTimeout(450); await p.click('.btn-jota');
      await nombre(p, 'ventas').dblclick(); assert.deepEqual([await abierto(p), await hash(p), await p.locator('.radial [aria-expanded="true"]').getAttribute('data-sec')], [true, '#finanzas/plan', 'ventas']);
      await p.locator('.radial-cerrar').dblclick(); assert.deepEqual([await abierto(p), await p.locator('.btn-jota').count()], [false, 1]);
    }
    // el blanco se lee sobre los siete colores
    const contraste = await p.evaluate(() => Menu.MENU.map((s) => { const v = [1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16) / 255).map((c) => (c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4))); return [s.id, 1.05 / (.2126 * v[0] + .7152 * v[1] + .0722 * v[2] + .05)]; }));
    contraste.forEach(([id, c]) => assert.ok(c >= 4.5, id + ': ' + c.toFixed(1)));
  }

  /** Con el dedo o el ratón, con el teclado, con «Atrás», al girar el celular y con algo sin guardar. */
  async function seUsa() {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page, menu = p.getByRole('dialog', { name: 'Menú', exact: true });
    const jota = async () => { await p.waitForTimeout(450); await p.locator('.btn-jota').tap(); }; // más seguido, la app lo toma como el segundo de un doble toque (util.js)
    await p.setViewportSize({ width: 390, height: 664 });
    await t.ir('finanzas/plan'); await jota();
    // abre otra sección y toca una opción: va a esa pantalla, y al abrir otra vez es ahí donde está
    await nombre(p, 'ventas').tap(); await nombre(p, 'ventas').tap(); assert.ok(await abierto(p), 'tocar la que ya está abierta no la cierra');
    await nombre(p, 'ventas/lista').tap(); await t.quieto();
    assert.deepEqual([await hash(p), await abierto(p), await p.locator('h1.titulo').innerText()], ['#ventas/lista', false, 'Lista de precios']);
    await jota();
    assert.deepEqual([await p.locator('[aria-current="page"][data-op]').getAttribute('data-op'), (await p.locator('.radial-donde').innerText()).replace(/\s+/g, ' ')], ['ventas/lista', 'Está en Ventas › Lista de precios']);
    // se cierra con el centro o con «Cerrar», y sigue en la misma pantalla
    await p.locator('.radial .centro').tap(); assert.equal(await abierto(p), false);
    await jota(); await menu.getByRole('button', { name: 'Cerrar', exact: true }).tap(); assert.deepEqual([await abierto(p), await hash(p)], [false, '#ventas/lista']);
    // «Atrás» con el menú abierto solo lo cierra; otra vez «Atrás», ahora sí, vuelve a la pantalla de antes
    await jota(); await p.goBack(); await menu.waitFor({ state: 'detached' });
    assert.deepEqual([await hash(p), await p.locator('h1.titulo').innerText()], ['#ventas/lista', 'Lista de precios']);
    await p.goBack(); await p.waitForFunction(() => location.hash === '#finanzas/plan'); await t.quieto();
    // en el celular la rueda se corre al abrir otra sección, y debajo del dedo queda una opción: un segundo toque ahí, medio segundo después, no se va a ella
    await t.ir('inicio/resumen'); await jota(); const q = await nombre(p, 'ventas').boundingBox(), dedo = [q.x + q.width / 2, q.y + q.height / 2];
    const cdp = await p.context().newCDPSession(p), h0 = Date.now() / 1000, toca = async (seg) => { for (const [type, touchPoints, ya] of [['touchStart', [{ x: dedo[0], y: dedo[1] }], 0], ['touchEnd', [], .02]]) await cdp.send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: h0 + seg + ya }); }; // con la hora del dedo escrita: no depende de qué tan ocupado esté este computador
    await toca(0); await p.waitForTimeout(500);
    assert.equal(await p.evaluate(([x, y]) => document.elementFromPoint(x, y).closest('button').dataset.op, dedo), 'ventas/margenes');
    await toca(.5); assert.deepEqual([await abierto(p), await hash(p)], [true, '#inicio/resumen']);
    await toca(.9); assert.equal(await hash(p), '#ventas/margenes', 'pasado ese rato, sí');
    await p.goBack(); await p.goBack(); await p.waitForFunction(() => location.hash === '#finanzas/plan'); await t.quieto();
    // en Android, «Atrás» le pide cerrar a lo que esté abierto antes de devolverse: sirve también recién abierta la app, cuando no hay a dónde
    await p.evaluate(() => { const V = window.CloseWatcher; window.CloseWatcher = function () { return (window.vigia = new V()); }; }); await jota();
    await p.evaluate(() => window.vigia.requestClose()); assert.deepEqual([await abierto(p), await hash(p)], [false, '#finanzas/plan']);
    // al girar el celular con el menú abierto se acomoda, con la misma sección abierta
    await jota(); await nombre(p, 'compras').tap(); await p.setViewportSize({ width: 740, height: 360 });
    await p.waitForFunction(() => { const r = document.querySelector('.radial').getBoundingClientRect(); return r.left > 150 && r.right < 660; });
    assert.equal(await p.locator('.radial [aria-expanded="true"]').getAttribute('data-sec'), 'compras'); assert.equal(await foco(p), 'compras'); await foto(t, 'acostado');
    assert.deepEqual(await p.evaluate(() => { const c = (s) => document.querySelector(s).getBoundingClientRect(), r = c('.radial'); return [c('.radial-donde').right <= r.left, c('.radial-cerrar').left >= r.right]; }), [true, true], 'la ruta y «Cerrar» no quedan encima de la rueda');
    await p.setViewportSize({ width: 390, height: 664 }); await p.keyboard.press('Escape');
    // con algo escrito sin guardar pregunta antes de irse, con el menú ya cerrado
    await t.ir('control/parametros'); const plazo = p.locator('main input').first(); await plazo.fill('77'); await plazo.blur();
    await jota(); await nombre(p, 'control/usuarios').tap(); const pregunta = p.locator('dialog[open]');
    await pregunta.getByText('Hay cambios sin guardar').waitFor(); assert.equal(await abierto(p), false);
    await pregunta.getByRole('button', { name: 'Cancelar' }).tap(); assert.deepEqual([await hash(p), await plazo.inputValue()], ['#control/parametros', '77']);
    await jota(); await nombre(p, 'control/usuarios').tap(); await pregunta.getByRole('button', { name: 'Salir sin guardar' }).tap(); await t.quieto(); assert.equal(await hash(p), '#control/usuarios');

    // teclado: al abrir, el foco queda en la opción donde está; Tab pasa por todo sin salirse; Enter entra; Escape cierra y el foco vuelve a JOTA
    await p.focus('.btn-jota'); await p.keyboard.press('Enter'); assert.equal(await foco(p), 'control/usuarios');
    assert.equal(await nombre(p, 'control/usuarios').evaluate((e) => getComputedStyle(e).outlineStyle), 'solid', 'con el teclado se ve cuál tiene el foco');
    const total = await menu.locator('button').count(), vistos = [];
    for (let i = 0; i < total; i++) { vistos.push(await foco(p)); await p.keyboard.press('Tab'); }
    assert.deepEqual([new Set(vistos).size, await foco(p)], [total, 'control/usuarios'], 'da la vuelta completa: ' + vistos.join(' '));
    await p.keyboard.press('Shift+Tab'); assert.equal(await foco(p), vistos[total - 1]); await p.keyboard.press('Tab');
    await p.focus('.radial [data-sec="cartera"]'); await p.keyboard.press('Enter'); assert.equal(await foco(p), 'cartera', 'al abrir otra sección el foco sigue en ella');
    // en Safari, Tab se salta los botones (aquí, porque no están en el recorrido): también da la vuelta, y no se va a un campo de atrás
    const son = await menu.evaluate((m) => { const b = [...m.querySelectorAll('button')]; b.forEach((x) => { x.tabIndex = -1; }); return b.length; }), otros = [];
    for (let i = 0; i < son; i++) { otros.push(await foco(p)); await p.keyboard.press('Tab'); }
    assert.deepEqual([new Set(otros).size, await foco(p)], [son, 'cartera'], otros.join(' '));
    await p.keyboard.press('Escape'); assert.deepEqual([await abierto(p), await p.evaluate(() => document.activeElement.className), await p.evaluate(() => document.body.style.overflow)], [false, 'btn-jota', ''], 'y la página se puede volver a bajar');
    await p.keyboard.press('Tab'); await p.keyboard.press('Shift+Tab'); // con el menú cerrado, Tab vuelve a ser de la página: si algo falla queda en t.errores
    // si deja oprimido el Enter con que lo abrió, no entra de una vez a la opción
    await p.focus('.btn-jota'); for (let i = 0; i < 3; i++) await p.keyboard.down('Enter'); await p.keyboard.up('Enter'); assert.ok(await abierto(p));
    // con una ventana encima (un guardado que no quedó), Escape la cierra a ella y no al menú
    await p.evaluate(() => { U.modal('Prueba'); }); await p.keyboard.press('Escape'); assert.deepEqual([await p.locator('dialog[open]').count(), await abierto(p)], [0, true]);
    await p.focus('.radial .centro'); await p.keyboard.press('Enter'); assert.equal(await abierto(p), false); await p.focus('.btn-jota');
    await p.keyboard.press('Enter'); await p.focus('.radial [data-op="control/bitacora"]'); await p.keyboard.press('Enter'); await t.quieto(); assert.equal(await hash(p), '#control/bitacora');
    // con el dedo no sale ese marco, ni al tomarle una foto a la pantalla con el teclado
    const marco = () => nombre(p, 'control/bitacora').evaluate((e) => getComputedStyle(e).outlineStyle);
    await jota(); assert.equal(await marco(), 'none'); for (const k of ['Shift', 'Control', 'Alt', 'Meta']) await p.keyboard.press(k); assert.equal(await marco(), 'none');
    await p.keyboard.press('Escape');
    // «Atrás» con el menú o una ventana encima no corre la página de atrás a donde iba la otra pantalla (en Safari se notaba más: el foco no vuelve a JOTA)
    await t.ir('inicio/resumen'); await p.evaluate(() => scrollTo(0, 900)); await t.ir('finanzas/plan');
    for (const abre of [() => { document.activeElement.blur(); document.querySelector('.btn-jota').click(); }, () => { U.modal('Prueba'); }]) {
      await p.evaluate(() => scrollTo(0, 250)); await p.evaluate(abre); await p.goBack(); await p.waitForFunction(() => !Menu.abierto() && !document.querySelector('dialog[open]')); await p.waitForTimeout(100);
      assert.deepEqual(await p.evaluate(() => [location.hash, Math.round(scrollY)]), ['#finanzas/plan', 250]);
    }
    await p.evaluate(() => { const j = document.querySelector('.btn-jota'); scrollTo(0, 40); j.focus({ preventScroll: true }); j.click(); }); await p.waitForTimeout(450); await p.locator('.radial-cerrar').tap();
    assert.deepEqual([await abierto(p), await p.evaluate(() => scrollY)], [false, 40], 'al cerrarlo, la página queda donde estaba');
    await p.evaluate(() => scrollTo(0, 0)); await t.ir('control/bitacora'); await jota();
    // si la sesión vence con el menú abierto, queda el ingreso a la vista
    await p.evaluate(() => { API.guardarSesion(Object.assign({}, API.sesion(), { session: 'vencida' })); return API.llamar('getInicio').then(() => null, () => null); });
    await p.locator('[data-entrar="admin"]').waitFor({ timeout: 4000 }); assert.equal(await abierto(p), false);
  }
};

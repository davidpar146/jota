'use strict';
/**
 * Clientes y proveedores: crear, completar datos, ficha, unir repetidos, desactivar y lo que ve cada rol.
 * Los datos de los demás módulos cambian lo que debe cada cliente: lo que no es propio se le pregunta al servidor, no se deja escrito aquí.
 */
module.exports = async ({ abrir, assert, foto }) => {
  /** Los accesos a otros módulos se cambian por testigos: aquí se prueba que lleguen con el dato correcto, no su pantalla. */
  const testigos = (p) => p.evaluate(() => {
    window.llamadas = [];
    window.Abonos = { nuevo: (ctx, o) => { llamadas.push(['abono', o.cliente_id]); o.alGuardar({}); }, abrir: (ctx, id) => llamadas.push(['ver abono', id]), devolver: (ctx, o) => { llamadas.push(['devolver', o.cliente_id, o.a_favor]); o.alGuardar('Se le devolvió la plata.'); } };
    window.Facturas = { abrir: (ctx, id) => llamadas.push(['factura', id]) };
    window.Docs = { abrir: (ctx, o) => llamadas.push([o.tipo, o.id]) };
    window.open = (u) => { llamadas.push(['abre', u]); return null; };
    ['ventaNueva', 'consignacion', 'pedidos', 'porpagar', 'abonos'].forEach((n) => { Pantallas.S[n] = (ctx) => { U.vaciar(ctx.root).textContent = 'llegó a ' + n + ' con ' + JSON.stringify(ctx.params); }; });
  });
  const texto = (t) => t.page.locator('#app main').innerText();
  const pesos = (n) => '\\$\\s' + String(n).replace(/\B(?=(\d{3})+$)/g, '\\.'); // 12100000 → expresión para "$ 12.100.000"
  const ventana = (t) => t.page.locator('dialog[open]').last();
  const guardar = async (t, boton) => { await ventana(t).getByRole('button', { name: boton || 'Guardar', exact: true }).click(); await t.page.waitForTimeout(200); await t.quieto(); };
  const deNombre = async (t, nombre) => (await t.api('listarTerceros', { incluirInactivos: true })).find((x) => x.nombre === nombre);
  const accion = (t, id) => t.page.locator('[data-accion="' + id + '"]').click();
  /** Escribe filas en la hoja de la demostración y vuelve a cargar la página: para los casos viejos o mal escritos que la app no deja crear. */
  const sembrar = async (t, hojas) => {
    await t.page.evaluate((nuevas) => {
      const d = JSON.parse(sessionStorage.getItem('jota_demo_estado'));
      Object.keys(nuevas).forEach((n) => nuevas[n].forEach((o) => d.hojas[n].push(d.hojas[n][0].map((c) => (o[c] === undefined ? '' : o[c])))));
      sessionStorage.setItem('jota_demo_estado', JSON.stringify(d));
    }, hojas);
    await t.page.reload(); await t.page.waitForSelector('.btn-jota'); await t.quieto();
  };
  /** ¿El error se ve de verdad? Ni fuera de la pantalla ni tapado por el pie fijo donde está el botón. */
  const errorALaVista = (t, donde) => t.page.evaluate((sel) => {
    const a = [...document.querySelectorAll(sel + ' .mensajes .aviso.error')].pop(), r = a && a.getBoundingClientRect();
    return !!r && [r.top + 4, r.bottom - 4].every((y) => a.contains(document.elementFromPoint(r.left + 20, y)));
  }, donde);
  const buscar = async (t, q) => { await t.page.locator('.cli-cab input[type=search]').fill(q); await t.page.waitForTimeout(260); };

  /* ---------- administrador, en el celular ---------- */
  const celular = async () => {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    await testigos(p);
    // las dos primeras son la misma persona (una mal escrita); la tercera no, aunque solo cambie una letra
    for (const nombre of ['Camila Quintero', 'Camila Kintero', 'Camilo Quintero']) await t.api('guardarTercero', { nombre, tipo: 'cliente' });
    await t.ir('ventas/clientes');
    await foto(t, 'lista-admin-celular');
    await buscar(t, 'pereira epsi');
    assert.match(await texto(t), /1 cliente\b[\s\S]*CLIENTE EPSILON[\s\S]*300 000 0010[\s\S]*Margen: \$ 150\.000 por equipo/);
    await buscar(t, 'quien no existe');
    assert.match(await texto(t), /Ningún cliente coincide con “quien no existe”/);
    await buscar(t, '');
    await p.click('[data-filtro="repetidos"]');
    assert.match(await texto(t), /CAMILA QUINTERO\s+Nombre parecido a CAMILA KINTERO/);
    assert.match(await texto(t), /CLIENTE OMEGA\s+Nombre parecido a CLIENTE OMEGA CELULARES/);
    assert.doesNotMatch(await texto(t), /CAMILO QUINTERO/);
    assert.equal(await t.desborda(), false, 'la lista cabe en el celular');

    // crear: avisa del parecido, no deja un número incompleto y abre la ficha
    await accion(t, 'nuevo');
    await ventana(t).getByLabel('Nombre').fill('Cliente Omegga');
    await ventana(t).locator('.cli-yahay').getByText('CLIENTE OMEGA', { exact: true }).waitFor();
    await foto(t, 'nuevo-parecido-celular');
    await ventana(t).getByLabel('Nombre').fill('Prueba Sigma');
    await ventana(t).getByLabel('WhatsApp').fill('300 123 45');
    await guardar(t);
    assert.match(await ventana(t).innerText(), /Revise el WhatsApp\. Faltan 2 números\./);
    await ventana(t).getByLabel('WhatsApp').fill('+1 305 555 0100');
    await ventana(t).getByLabel('Margen para este cliente').fill('7,5');
    await ventana(t).getByLabel('Plazo de crédito').fill('10');
    await guardar(t);
    const sigma = await deNombre(t, 'PRUEBA SIGMA');
    assert.deepEqual([sigma.tipo, sigma.telefono_whatsapp, sigma.margen_tipo, sigma.margen_valor, sigma.plazo_dias], ['cliente', '13055550100', 'pct', 7.5, 10]);
    assert.match(await p.evaluate(() => location.hash), new RegExp('^#ventas/clientes\\?t=' + sigma.id));
    assert.match(await texto(t), /PRUEBA SIGMA quedó en la lista de clientes\.[\s\S]*\+1 305 555 0100[\s\S]*Plazo de crédito: 10 días · Margen: 7,5 % \(propio\)/);

    // un toque a cada cosa
    await accion(t, 'whatsapp'); await accion(t, 'estado'); await accion(t, 'abonar'); await t.quieto();
    assert.deepEqual(await p.evaluate(() => llamadas), [['abre', 'https://wa.me/13055550100?text='], ['estado', sigma.id], ['abono', sigma.id]]);
    await accion(t, 'vender'); await t.quieto();
    assert.match(await texto(t), new RegExp('llegó a ventaNueva con {"cliente":"' + sigma.id + '"}'));
    await p.goBack(); await t.quieto();
    await accion(t, 'consignar'); await t.quieto();
    assert.match(await texto(t), new RegExp('llegó a consignacion con {"tab":"entregar","t":"' + sigma.id + '"}'));

    // margen: el cambio queda en el historial
    await t.ir('ventas/clientes?t=' + sigma.id);
    await p.click('[data-tab="margenes"]');
    await accion(t, 'cambiar-margen');
    await ventana(t).locator('.seg [data-id="cop"]').click();
    await ventana(t).locator('.margen input').fill('120000');
    await guardar(t);
    assert.match(await texto(t), /Desde ahora el margen de PRUEBA SIGMA es \$ 120\.000 por equipo\.[\s\S]*Todas sus ventas\s+7,5 %\s+\$ 120\.000 por equipo/, 'el historial dice cómo estaba y cómo quedó');
    await foto(t, 'ficha-margenes-celular');

    // unir: muestra qué se pasa, pide confirmar y deja una sola ficha
    const omega = await deNombre(t, 'CLIENTE OMEGA'), repetido = await deNombre(t, 'CLIENTE OMEGA CELULARES');
    await t.ir('ventas/clientes?t=' + omega.id);
    await accion(t, 'unir');
    await ventana(t).locator('.selec-eq').first().waitFor();
    assert.match(await ventana(t).locator('.selec-eq').first().innerText(), /CLIENTE OMEGA CELULARES\s+Nombre parecido/, 'el parecido sale de primero');
    await ventana(t).locator('[data-id="' + repetido.id + '"]').click();
    await ventana(t).getByRole('button', { name: 'Unir', exact: true }).click();
    await p.locator('dialog[open] [data-si]').waitFor();
    assert.match(await ventana(t).innerText(), /Todo esto pasa a CLIENTE OMEGA:[\s\S]*De CLIENTE OMEGA CELULARES/);
    await foto(t, 'unir-confirmar-celular');
    await p.click('dialog[open] [data-si]'); await p.waitForTimeout(200); await t.quieto();
    assert.match(await texto(t), /CLIENTE OMEGA CELULARES se unió con CLIENTE OMEGA\.[\s\S]*900000011-2[\s\S]*Pide factura a nombre del local/);
    assert.equal((await deNombre(t, 'CLIENTE OMEGA CELULARES')).activo, false);
    assert.equal(await t.desborda(), false, 'la ficha cabe en el celular');
  };

  /* ---------- administrador en el computador y, en la misma pestaña, el asistente ---------- */
  const computador = async () => {
    const t = await abrir({ rol: 'admin' }), p = t.page;
    await testigos(p);
    // ficha con cartera: abre la factura y se corrige con Editar
    const alfa = await t.api('getTercero', { id: 'TE-000002' }), compra = alfa.ultimas_ventas[0];
    await t.ir('ventas/clientes?t=TE-000002');
    await foto(t, 'ficha-admin-computador');
    assert.match(await texto(t), new RegExp('Ha comprado\\s+' + pesos(alfa.comprado_cop) + '[\\s\\S]*Ganancia facturada'));
    await p.click('[data-tab="compras"]');
    await p.getByRole('button', { name: 'Factura ' + compra.numero, exact: true }).click();
    assert.deepEqual(await p.evaluate(() => llamadas.pop()), ['factura', compra.id]);
    await accion(t, 'editar');
    await ventana(t).getByLabel('Correo').fill('alfa@ejemplo.com');
    await guardar(t);
    assert.match(await texto(t), /Los datos de CLIENTE ALFA quedaron guardados\.[\s\S]*alfa@ejemplo\.com/);
    await foto(t, 'ficha-editada-computador');

    // completar datos: Enter pasa al siguiente, lo escrito no se pierde al salir y se guarda todo junto
    const gama = 'CLIENTE GAMA', omega = 'CLIENTE OMEGA', campo = (que, quien) => p.getByLabel(que + ' de ' + quien, { exact: true });
    await t.ir('ventas/clientes');
    await accion(t, 'completar'); await t.quieto();
    await campo('WhatsApp', gama).fill('304 555 88');
    await campo('WhatsApp', gama).press('Enter');
    assert.match(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), /^WhatsApp de /, 'Enter baja a la misma columna');
    await campo('WhatsApp', omega).fill('300 000 0002');
    assert.match(await p.locator('.cli-fila', { has: campo('WhatsApp', omega) }).innerText(), /Es el mismo de CLIENTE ALFA/);
    await campo('Ciudad', omega).fill('Tunja');
    await accion(t, 'guardar-contactos');
    assert.match(await texto(t), /Revise el WhatsApp de CLIENTE GAMA \(faltan 2 números\)/);
    await t.ir('ventas/clientes');
    assert.match(await texto(t), /Tiene datos de 2 clientes escritos y sin guardar/);
    await accion(t, 'completar'); await t.quieto();
    assert.equal(await campo('WhatsApp', gama).inputValue(), '304 555 88', 'recuerda lo escrito');
    await campo('WhatsApp', gama).fill('304 555 8801');
    await campo('WhatsApp', omega).fill('304 555 8802');
    await foto(t, 'completar-computador');
    await accion(t, 'guardar-contactos'); await p.waitForTimeout(200); await t.quieto();
    assert.match(await texto(t), /quedaron guardados los datos de 2 clientes/);
    assert.deepEqual([(await deNombre(t, gama)).telefono_whatsapp, (await deNombre(t, omega)).telefono_whatsapp, (await deNombre(t, omega)).ciudad], ['573045558801', '573045558802', 'Tunja']);

    // proveedor nuevo: contacto, lo que se le debe y pedidos; después se desactiva y se vuelve a activar
    await t.ir('compras/proveedores');
    await accion(t, 'nuevo');
    await ventana(t).getByLabel('Nombre').fill('Proveedor Theta');
    await ventana(t).getByLabel('WhatsApp').fill('3045558803');
    assert.equal(await ventana(t).getByLabel('Margen para este cliente').isVisible(), false, 'a un proveedor no se le pone margen de venta');
    await guardar(t);
    const theta = await deNombre(t, 'PROVEEDOR THETA');
    assert.equal(theta.tipo, 'proveedor');
    assert.match(await texto(t), /PROVEEDOR THETA quedó en la lista de proveedores\.[\s\S]*Se le debe hoy\s+\$ 0/);
    await foto(t, 'proveedor-computador');
    await accion(t, 'pedidos'); await t.quieto();
    assert.match(await texto(t), /llegó a pedidos/);
    await t.ir('compras/proveedores?t=' + theta.id);
    await accion(t, 'desactivar'); await guardar(t, 'Desactivar');
    assert.match(await texto(t), /PROVEEDOR THETA quedó inactivo/);
    await p.click('[data-filtro="inactivos"]');
    await p.getByRole('button', { name: 'PROVEEDOR THETA' }).click(); await t.quieto();
    await p.getByRole('button', { name: 'Volver a activar' }).click(); await p.waitForTimeout(200); await t.quieto();
    assert.equal((await deNombre(t, 'PROVEEDOR THETA')).activo, true);

    // a quien debe no se le puede desactivar: el mensaje dice por qué
    const deudor = (await t.api('getCartera'))[0];
    await t.ir('ventas/clientes?t=' + deudor.tercero_id);
    await accion(t, 'desactivar'); await guardar(t, 'Desactivar');
    assert.ok((await ventana(t).innerText()).includes('No se puede desactivar a ' + deudor.nombre + ' porque debe $'));
    await p.keyboard.press('Escape');

    // el Excel lleva lo que se está viendo
    await t.ir('ventas/clientes'); await buscar(t, 'epsilon');
    const [excel] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar="clientes"]')]);
    assert.match(excel.suggestedFilename(), /^JOTA_clientes_.*\.xlsx$/);

    // tableta y celular angosto: nada se sale por los lados, ni dentro de una tabla que toque correr con el dedo
    for (const [width, ruta] of [[768, 'ventas/clientes?t=TE-000002'], [641, 'ventas/clientes?completar=1'], [360, 'ventas/clientes?t=TE-000002']]) {
      await p.setViewportSize({ width, height: 900 }); await t.ir(ruta);
      const seSale = await p.evaluate(() => [...document.querySelectorAll('.cli *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.tagName + ' ' + e.className).slice(0, 3));
      assert.deepEqual(seSale, [], ruta + ' a ' + width + ' puntos de ancho');
    }
    await p.setViewportSize({ width: 1280, height: 900 });

    // en la misma pestaña entra el asistente: no le queda en memoria nada de lo que cargó el administrador
    await p.evaluate(() => Promise.all([UI.terceros(''), UI.equipos()]));
    await p.getByRole('button', { name: 'Salir' }).click();
    await p.click('[data-entrar="asistente"]'); await p.waitForSelector('.btn-jota'); await t.quieto();
    assert.equal(await p.evaluate(() => Promise.all([UI.terceros(''), UI.equipos()]).then((r) => /margen|costo/.test(JSON.stringify(r)))), false);
    await t.ir('compras/proveedores');
    assert.doesNotMatch(await p.evaluate(() => location.hash), /proveedores/, 'el asistente no entra a proveedores');
  };

  /* ---------- asistente, en el celular ---------- */
  const asistente = async () => {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page;
    await testigos(p);
    await t.ir('ventas/clientes');
    assert.doesNotMatch(await texto(t), /margen|repetidos|inactivos/i);
    const delta = await t.api('getTercero', { id: 'TE-000005' });
    await t.ir('ventas/clientes?t=TE-000005');
    await foto(t, 'ficha-asistente-celular');
    assert.match(await texto(t), new RegExp('CLIENTE DELTA[\\s\\S]*Debe\\s+' + pesos(delta.saldo) + '[\\s\\S]*' + delta.facturas.map((f) => 'Factura ' + f.numero + '\\b').join('[\\s\\S]*')));
    assert.doesNotMatch(await texto(t), /margen|ganancia|nivel|unir|desactivar/i);
    assert.deepEqual(await p.locator('[role=tab]').allInnerTexts(), ['Lo que debe', 'Compras', 'Abonos']);
    await p.click('[data-tab="abonos"]');
    await p.locator('.cli table tbody tr.clic').first().click();
    assert.deepEqual(await p.evaluate(() => llamadas.pop()), ['ver abono', delta.ultimos_abonos[0].id]);

    // lo mismo que usan Nueva venta y Abonos: buscar el cliente y, si no está, crearlo sin salir de la ventana
    await p.evaluate(() => { const c = UI.campoTercero({ root: document.body, admin: false, avisar() {} }, { alElegir: (x) => { window.elegido = x; } }); U.modal('Otra ventana').cuerpo.appendChild(c.nodo); });
    await p.getByRole('combobox', { name: 'Cliente' }).fill('prueba kappa');
    await p.getByRole('button', { name: /Crear cliente "PRUEBA KAPPA"/ }).click();
    assert.equal(await ventana(t).getByLabel('Nombre').inputValue(), 'prueba kappa');
    assert.equal(await ventana(t).getByText('Margen').count() + await ventana(t).getByText('Plazo').count(), 0);
    await ventana(t).getByLabel('WhatsApp').fill('3000000002'); // el mismo de CLIENTE ALFA: pregunta antes
    await ventana(t).getByRole('button', { name: 'Guardar', exact: true }).click();
    await p.locator('dialog[open] [data-si]').waitFor();
    assert.match(await ventana(t).innerText(), /WhatsApp \+57 300 000 0002 de PRUEBA KAPPA ya está en la ficha de CLIENTE ALFA/);
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    await ventana(t).getByLabel('WhatsApp').fill('3045558804');
    await guardar(t);
    assert.equal(await p.evaluate(() => window.elegido.nombre), 'PRUEBA KAPPA');
    // si ya existe como proveedor, "usar esa ficha" también lo deja como cliente
    await p.getByRole('combobox', { name: 'Cliente' }).fill('transportadora demo');
    await p.locator('.combo-crear').click();
    await ventana(t).locator('[data-usar="TE-000008"]').click(); await p.waitForTimeout(300);
    assert.deepEqual(await p.evaluate(() => [window.elegido.id, window.elegido.tipo]), ['TE-000008', 'cliente,proveedor']);
    await p.keyboard.press('Escape');

    await t.ir('ventas/clientes?completar=1');
    await p.getByLabel('WhatsApp de CLIENTE GAMA', { exact: true }).click();
    await p.keyboard.type('3045558805');
    await p.locator('.cli-fila.actual .cli-sig').click(); // el teclado de números del iPhone no tiene Enter
    assert.notEqual(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'WhatsApp de CLIENTE GAMA');
    await foto(t, 'completar-asistente-celular');
    await accion(t, 'guardar-contactos'); await p.waitForTimeout(200); await t.quieto();
    assert.equal((await deNombre(t, 'CLIENTE GAMA')).telefono_whatsapp, '573045558805');
    assert.equal(await t.desborda(), false);
  };

  /* ---------- lo que trae la hoja de antes, y lo que se le debe a un proveedor (administrador, en el celular) ---------- */
  const deAntes = async () => {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page;
    const hace = (n) => p.evaluate((x) => UI.masDias(U.hoyISO(), -x), n), diez = await hace(10), cinco = await hace(5);
    await sembrar(t, {
      terceros: [
        { id: 'TE-900001', nombre: 'CLIENTE VIEJO', tipo: 'cliente', activo: false, plazo_dias: 5 },
        { id: 'TE-900002', nombre: 'CLIENTE RARO', tipo: 'cliente', activo: true, telefono_whatsapp: '573045558810', margen_tipo: 'pct', margen_valor: 'cinco' },
        { id: 'TE-900003', nombre: 'CLIENTE ANTES', tipo: 'cliente', activo: false, nota: 'Unido a CLIENTE ALFA el 01/12/2026' },
        { id: 'TE-900004', nombre: 'PROVEEDOR ZETA', tipo: 'proveedor,prestamista', activo: true, telefono_whatsapp: '573045558811' },
        { id: 'TE-900005', nombre: 'CLIENTE SOBRANTE', tipo: 'cliente', activo: false }
      ],
      abonos: [{ id: 'AB-900001', fecha: diez, tercero_id: 'TE-900005', monto_cop: 50000 }],
      ventas: [{ id: 'VE-900001', numero: '9001', fecha: diez, vence: cinco, cliente_id: 'TE-900001', tipo: 'credito', total_cop: 1200000, saldo: 1200000, estado: 'abierta' }],
      pedidos: [{ id: 'PE-900001', numero: '77', fecha: diez, proveedor_id: 'TE-900004', estado: 'abierto', moneda: 'USDT', total_usdt: 1000 }],
      cuentas_por_pagar: [
        { id: 'CP-900001', fecha: diez, proveedor_id: 'TE-900004', pedido_id: 'PE-900001', concepto: 'mercancia', moneda: 'USDT', valor: 1000, tasa_registro: 3500, estado: 'abierta' },
        { id: 'CP-900002', fecha: cinco, proveedor_id: 'TE-900004', concepto: 'otro', moneda: 'COP', valor: 300000, estado: 'abierta', nota: 'Cajas y empaque' }
      ],
      pagos_proveedor: [{ id: 'PG-900001', fecha: diez, cxp_id: 'CP-900001', proveedor_id: 'TE-900004', pedido_id: 'PE-900001', moneda: 'USDT', monto: 800, tasa: 3500, monto_cop: 2800000 }],
      prestamos: [{ id: 'PT-900001', acreedor_id: 'TE-900004', nombre: 'PRESTAMO ZETA', capital: 5000000, saldo_capital: 4000000, activo: true }]
    });
    await testigos(p);
    await p.evaluate(() => { Pantallas.S.plan = (ctx) => { U.vaciar(ctx.root).textContent = 'llegó a plan con ' + JSON.stringify(ctx.params); }; });

    // un inactivo que todavía debe no se esconde, el total es el de la cartera, y con el plazo pasado no sale "Al día"
    const cartera = (await t.api('getCartera')).reduce((s, c) => s + c.saldo, 0);
    await t.ir('ventas/clientes');
    assert.match(await texto(t), new RegExp('CLIENTE VIEJO\\s+Inactivo[\\s\\S]*' + pesos(1200000) + '[\\s\\S]*Vencida hace 5 días[\\s\\S]*Total[\\s\\S]*' + pesos(cartera)));
    await p.click('[data-filtro="debe"]');
    assert.match(await texto(t), new RegExp('CLIENTE VIEJO[\\s\\S]*Total[\\s\\S]*' + pesos(cartera)));
    await foto(t, 'con-saldo-celular');
    // y se le puede cobrar sin volverlo a activar: abonar y estado de cuenta sí, vender y consignar no
    await p.getByRole('button', { name: 'CLIENTE VIEJO' }).click(); await t.quieto();
    assert.deepEqual(await p.locator('.cli-accesos button').allInnerTexts(), ['Registrar abono', 'Estado de cuenta']);
    await accion(t, 'abonar'); await t.quieto();
    assert.deepEqual(await p.evaluate(() => llamadas.pop()), ['abono', 'TE-900001']);
    // si solo le sobró plata no hay qué abonar (el servidor no lo recibiría), pero sí se le puede devolver
    await t.ir('ventas/clientes?t=TE-900005');
    assert.match(await texto(t), new RegExp('No debe nada[\\s\\S]*A favor\\s+' + pesos(50000)));
    assert.deepEqual(await p.locator('.cli-accesos button').allInnerTexts(), ['Devolverle la plata', 'Estado de cuenta']);
    await accion(t, 'devolver'); await t.quieto();
    assert.deepEqual(await p.evaluate(() => llamadas.pop()), ['devolver', 'TE-900005', 50000]);
    assert.match(await texto(t), /Se le devolvió la plata\.[\s\S]*CLIENTE SOBRANTE/, 'la ficha se vuelve a leer y lo que se hizo queda a la vista');
    await t.ir('ventas/clientes');

    // margen que en la hoja quedó mal escrito: la ficha abre, lo dice y se corrige ahí mismo
    await p.click('[data-filtro="todos"]'); await buscar(t, 'raro');
    assert.match(await texto(t), /CLIENTE RARO[\s\S]*Margen: Revisar/);
    await p.getByRole('button', { name: 'CLIENTE RARO' }).click(); await t.quieto();
    assert.match(await texto(t), /El margen de este cliente está mal escrito en la hoja[\s\S]*Margen: por revisar/);
    await accion(t, 'corregir-margen');
    assert.equal(await ventana(t).locator('.margen input').inputValue(), '', 'no propone un número que nadie escribió');
    await ventana(t).locator('.margen input').fill('6');
    await guardar(t);
    assert.match(await texto(t), /Desde ahora el margen de CLIENTE RARO es 6 %\.[\s\S]*Margen: 6 % \(propio\)/);
    assert.doesNotMatch(await texto(t), /mal escrito en la hoja/);

    // en la ventana de editar, el error queda al lado del botón aunque el campo esté arriba o abajo
    await accion(t, 'editar');
    await ventana(t).getByLabel('Nombre').fill('');
    await guardar(t);
    assert.equal(await errorALaVista(t, 'dialog[open]'), true, 'se ve "Escriba el nombre"');
    await ventana(t).getByLabel('Nombre').fill('Cliente Raro');
    await ventana(t).getByLabel('Plazo de crédito').fill('900');
    await guardar(t);
    assert.match(await ventana(t).innerText(), /El plazo debe estar entre 1 y 365 días/);
    assert.equal(await errorALaVista(t, 'dialog[open]'), true, 'también el que responde el servidor');
    await foto(t, 'editar-error-celular');
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    // y al completar datos, con una lista larga, también
    await t.ir('ventas/clientes?completar=1');
    await p.locator('[data-col="telefono_whatsapp"]').first().fill('300 12');
    await accion(t, 'guardar-contactos'); await p.waitForTimeout(100);
    assert.equal(await errorALaVista(t, '.barra-total'), true, 'se ve qué número está mal');
    await foto(t, 'completar-error-celular');
    await p.locator('[data-col="telefono_whatsapp"]').first().fill('');

    // un repetido que ya se unió: dice con quién y lleva allá; activarlo otra vez se pregunta
    await t.ir('ventas/clientes?t=TE-900003');
    assert.match(await texto(t), /Esta ficha se unió con CLIENTE ALFA: sus facturas y abonos están allá/);
    await p.getByRole('button', { name: 'Volver a activar' }).click(); await p.locator('dialog[open] [data-si]').waitFor();
    assert.match(await ventana(t).innerText(), /CLIENTE ANTES se unió con CLIENTE ALFA/);
    await ventana(t).getByRole('button', { name: 'Cancelar' }).click();
    await accion(t, 'ver-unido'); await t.quieto();
    assert.match(await p.evaluate(() => location.hash), /t=TE-000002/);

    // proveedor: en la lista cada valor dice qué es, y la ficha suma lo mismo (cuentas y préstamo)
    const zeta = await t.api('getTercero', { id: 'TE-900004' }), total = zeta.por_pagar_total_cop + zeta.prestamo_cop;
    assert.deepEqual([zeta.por_pagar_usdt, zeta.por_pagar_cop, zeta.prestamo_cop], [200, 300000, 4000000]);
    await t.ir('compras/proveedores'); await buscar(t, 'zeta');
    assert.match(await texto(t), new RegExp('PROVEEDOR ZETA[\\s\\S]*200 USDT\\s+En pesos: ' + pesos(300000) + '\\s+Préstamo ' + pesos(4000000) + '\\s+' + pesos(total)));
    await foto(t, 'proveedores-celular');
    await p.getByRole('button', { name: 'PROVEEDOR ZETA' }).click(); await t.quieto();
    assert.match(await texto(t), new RegExp('Se le debe hoy\\s+' + pesos(total) + '\\s+En 2 cuentas y 1 préstamo \\(sin intereses\\), a la tasa de hoy'));
    assert.match(await texto(t), /Mercancía del pedido 77[\s\S]*Otro\s+Cajas y empaque/);
    await foto(t, 'proveedor-celular');
    assert.equal(await t.desborda(), false);
    // cada acceso llega a lo suyo, no a la lista de todos
    const llega = async (tocar, a) => { await t.ir('compras/proveedores?t=TE-900004'); await tocar(); await t.quieto(); assert.match(await texto(t), new RegExp('llegó a ' + a.replace(/[{}]/g, '\\$&'))); };
    await llega(() => accion(t, 'pagar'), 'porpagar con {"t":"TE-900004"}');
    await llega(() => p.getByRole('button', { name: 'Mercancía del pedido 77' }).click(), 'porpagar con {"d":"CP-900001"}');
    await llega(() => accion(t, 'nuevo-pedido'), 'pedidos con {"nuevo":"1","t":"TE-900004"}');
    await llega(async () => { await p.click('[data-tab="pedidos"]'); await p.getByRole('button', { name: 'Pedido 77' }).click(); }, 'pedidos con {"p":"PE-900001"}');
    await llega(() => accion(t, 'plan'), 'plan con {"prestamo":"PT-900001"}');
  };

  await Promise.all([celular(), computador(), asistente(), deAntes()]);
};

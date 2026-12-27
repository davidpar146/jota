'use strict';
/**
 * Compras de punta a punta, con el ejemplo del dueño: un pedido de 1.000 USDT, 800 pagados a 3.500 y 200 a 3.700, más un flete en USDT.
 * Cada parte abre su propio navegador con datos nuevos y solo comprueba sus registros (los demás módulos también llenan la demostración).
 */
module.exports = async ({ abrir, assert, foto }) => {
  let n = 0;
  /** IMEI válido que no usa nadie más (empieza por 9900). */
  const imei = () => {
    const base = '9900' + String(1000000000 + (++n)).slice(-10);
    const suma = base.split('').reverse().reduce((s, c, i) => { const d = Number(c) * (i % 2 ? 1 : 2); return s + (d > 9 ? d - 9 : d); }, 0);
    return base + ((10 - suma % 10) % 10);
  };
  /** Lo que se usa en todas las partes: campos por su etiqueta, ventana abierta, aviso de lo guardado. */
  const manos = (t) => {
    const p = t.page, m = {};
    p.setDefaultTimeout(8000);
    m.campo = (etiqueta, base) => (base || p).locator('.campo', { hasText: new RegExp('^' + etiqueta) }).locator('input,select,textarea').first();
    m.accion = (id, base) => (base || p).locator('[data-accion="' + id + '"]').first();
    m.ventana = () => p.locator('dialog[open]').last();
    m.elegir = async (etiqueta, texto, opcion, base) => { await m.campo(etiqueta, base).fill(texto); await p.getByRole('option', { name: opcion }).first().click(); };
    m.cuenta = async (texto, base) => { const s = m.campo('¿De qué cuenta sale', base); await s.selectOption(await s.locator('option', { hasText: texto }).first().getAttribute('value')); };
    m.texto = async (sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ');
    /** Toca un botón que guarda y devuelve el aviso de lo que quedó hecho. */
    m.guardar = async (nombre, base) => { await (base || m.ventana()).getByRole('button', { name: nombre, exact: true }).click(); await p.locator('.cmp-hecho', { hasText: /\./ }).waitFor({ timeout: 10000 }); await t.quieto(); return m.texto('.cmp-hecho span'); };
    m.kpi = (nombre) => m.texto('.kpi:has(.l:text-is("' + nombre + '"))');
    return m;
  };

  // ---------- administrador en el computador: pedido nuevo, pagos a dos tasas, flete, recepción, anular y cerrar ----------
  const administrador = async () => {
    const t = await abrir({ rol: 'admin' }), p = t.page, m = manos(t);
    const hoy = await p.evaluate(() => U.hoyISO()), hace20 = await p.evaluate(() => UI.masDias(U.hoyISO(), -20));
    await t.ir('compras/pedidos');
    assert.match(await m.texto('main'), /P-0002 · PROVEEDOR USA DEMO/);
    await m.accion('nuevo-pedido').click(); await t.quieto();
    await m.elegir('Proveedor', 'usa demo', /PROVEEDOR USA DEMO/);
    await m.campo('¿Qué día pidió').fill(hace20);
    await m.campo('Tasa de ese día').fill('3.500');
    // un producto que ya existe y otro que se crea aquí mismo
    const renglon = (i) => p.locator('.cmp-renglon').nth(i);
    await p.waitForTimeout(400);
    await m.elegir('Producto', 'macbook', /MACBOOK/, renglon(0));
    await m.campo('Cantidad', renglon(0)).fill('1'); await m.campo('Valor de cada uno', renglon(0)).fill('600');
    await m.accion('otro-producto').click();
    await m.campo('Producto', renglon(1)).fill('iphone 99 pro 256gb azul');
    await p.getByRole('button', { name: /Es nuevo: IPHONE 99/ }).click();
    assert.deepEqual([await m.campo('Modelo', m.ventana()).inputValue(), await m.campo('Capacidad', m.ventana()).inputValue(), await m.campo('Color', m.ventana()).inputValue(), await m.campo('Categoría', m.ventana()).inputValue()], ['IPHONE 99 PRO', '256GB', 'AZUL', 'iPhone']);
    await m.accion('usar-producto').click();
    await m.campo('Cantidad', renglon(1)).fill('2'); await m.campo('Valor de cada uno', renglon(1)).fill('200');
    assert.match(await m.texto('.barra-total'), /1\.000 USDT 3 equipos · a 3\.500 son \$ 3\.500\.000/);
    // paga 800 de una vez, desde la cuenta en pesos con 4x1000
    await p.getByText('Pagó algo al hacer el pedido').click();
    const hoyPaga = p.locator('.cmp-parte').first();
    await m.cuenta('Bancolombia', hoyPaga);
    await m.campo('¿Cuántos USDT paga', hoyPaga).fill('800');
    if (!await hoyPaga.getByRole('checkbox').isChecked()) await hoyPaga.getByRole('checkbox').check();
    assert.match(await m.texto('.cmp-parte .cmp-cuentas'), /Salen \$ 2\.800\.000 y \$ 11\.200 de 4x1000 de Bancolombia.*Quedan por pagar 200 USDT/);
    await foto(t, 'nuevo');
    let aviso = await m.guardar('Guardar pedido', p.locator('.barra-total'));
    const numero = aviso.match(/Pedido (P-\d+) guardado/)[1];
    assert.match(aviso, /3 equipos por 1\.000 USDT\. Pagó 800 USDT a 3\.500 = \$ 2\.800\.000/);
    const id = await p.evaluate(() => location.hash.split('p=')[1]);
    // segundo pago: se escribe lo que salió en pesos y la tasa se acomoda sola
    await m.accion('pagar').click();
    await m.cuenta('Bancolombia', m.ventana());
    assert.equal(await m.campo('¿Cuántos USDT paga', m.ventana()).inputValue(), '200');
    await m.campo('Pesos que salen', m.ventana()).fill('740000');
    assert.equal(await m.campo('Tasa \\(pesos', m.ventana()).inputValue(), '3.700');
    await foto(t, 'pagar');
    assert.match(await m.guardar('Guardar pago'), new RegExp('Pagó 200 USDT a 3\\.700 = \\$ 740\\.000 desde Bancolombia\\. Mercancía del pedido ' + numero + ': ya está todo pagado'));
    // (2.800.000 + 740.000) / 1.000 = 3.540
    assert.match(await m.kpi('Tasa efectiva'), /3\.540/);
    assert.match(await m.kpi('Total pagado'), /1\.000 USDT en pesos fueron \$ 3\.540\.000/);
    assert.match(await m.texto('.cmp-plata'), /Pidió 1\.000 USDT Ese día valía \$ 3\.500\.000 .*Pagó 800 USDT a 3\.500 = \$ 2\.800\.000.*Pagó 200 USDT a 3\.700 = \$ 740\.000.*En total costó \$ 3\.540\.000: \$ 40\.000 más/);
    // flete de 30 USDT a 3.600, por pagar: 10 USDT = $ 36.000 a cada uno de los 3
    await m.accion('flete').click();
    await m.campo('Valor', m.ventana()).fill('30');
    await m.campo('Tasa de ese día', m.ventana()).fill('3.600');
    assert.match(await m.texto('dialog[open] .cmp-reparto'), /A cada uno de los 3 equipos le tocan \$ 36\.000 \(10 USDT a 3\.600\)/);
    await foto(t, 'flete');
    assert.match(await m.guardar('Guardar'), /Guardado: Flete del pedido P-\d+ por 30 USDT, \$ 36\.500 por equipo a la tasa de hoy\. Queda por pagar/);
    // se paga desde "Por pagar": 30 a 3.700 = 111.000 → 37.000 por equipo
    await t.ir('compras/porpagar');
    await p.locator('.buscador input').fill(numero); await p.waitForTimeout(250);
    assert.equal(await p.locator('tbody tr').count(), 1);
    assert.match(await m.texto('tbody tr'), /Flete · P-\d+.*30 USDT.*Nada.*30 USDT.*Sin pagar/);
    await m.accion('pagar').click();
    await m.cuenta('Bancolombia', m.ventana()); await m.campo('Tasa \\(pesos', m.ventana()).fill('3.700');
    assert.match(await m.guardar('Guardar pago'), /Pagó 30 USDT a 3\.700 = \$ 111\.000/);
    await t.ir('compras/pedidos?p=' + id);
    // IPHONE: 200 × 3.540 + 37.000 = 745.000 · MACBOOK: 600 × 3.540 + 37.000 = 2.161.000
    assert.match(await m.kpi('Flete por equipo'), /\$ 37\.000 \$ 111\.000 entre 3 equipos/);
    const pidio = await m.texto('.cmp-pidio');
    assert.match(pidio, /\$ 2\.161\.000/); assert.match(pidio, /\$ 745\.000/);
    // recibir: la recepción por lote abre con el pedido elegido
    await m.accion('recibir').click(); await t.quieto();
    await p.locator('.cmp-chip', { hasText: 'IPHONE 99' }).click();
    assert.equal(await m.campo('Producto').inputValue(), 'IPHONE 99 PRO');
    assert.equal(await m.campo('Producto').getAttribute('readonly') !== null, true, 'con pedido, el producto no se escribe');
    assert.equal(await p.locator('.cmp-costo').isVisible(), false, 'el costo sale del pedido');
    const uno = imei(); // de los 2 que faltan llega 1
    await m.campo('IMEI 1').fill(uno); await p.getByRole('button', { name: 'Agregar al lote' }).click();
    await p.getByRole('button', { name: /Registrar lote · 1 equipo/ }).click();
    await p.getByRole('button', { name: 'Sí, registrar' }).click();
    await p.getByText('Listo: IPHONE 99 PRO 256GB AZUL quedó registrado en').waitFor();
    assert.match(await m.texto('main'), new RegExp('Del pedido ' + numero + ' falta 1\\.'));
    const eq = await t.api('buscarImei', { imei: uno });
    assert.equal(eq.costo_total, 745000);
    // cerrar con lo que llegó: 1 de 3. Quedan 200 USDT y ya se habían pagado 1.000 → antes de cerrar dice que sobran 800 (una sola confirmación)
    await t.ir('compras/pedidos?p=' + id);
    assert.match(await m.texto('.cmp-llegaron'), new RegExp(uno));
    await m.accion('cerrar').click();
    assert.match(await m.texto('dialog[open]'), /No llegó: .*baja de 1\.000 USDT a 200 USDT\. Como ya pagó 1\.000 USDT, quedan 800 USDT pagados de más/);
    assert.match(await m.guardar('Cerrar pedido'), /cerrado con 1 equipo: quedó en 200 USDT\. Pagó 800 USDT de más/);
    assert.equal(await p.locator('dialog[open]').count(), 0);
    assert.match(await m.texto('.cmp-plata'), /Hay 800 USDT pagados de más/);
    // de los 800 que sobran, 500 pagan otro pedido del mismo proveedor (P-0003, de 4.500) y 300 los devuelve; van a 3.540, la tasa a la que se pagaron en promedio
    await m.accion('sobrante', p.locator('.cmp-hecho')).click();
    const cual = m.campo('¿Cuál deuda', m.ventana());
    await cual.selectOption(await cual.locator('option', { hasText: 'P-0003' }).getAttribute('value'));
    assert.equal(await m.campo('¿Cuántos USDT', m.ventana()).inputValue(), '800');
    await m.campo('¿Cuántos USDT', m.ventana()).fill('900');
    assert.match(await m.texto('dialog[open]'), /Solo hay 800 USDT pagados de más/);
    await m.campo('¿Cuántos USDT', m.ventana()).fill('500');
    assert.match(await m.texto('dialog[open] .cmp-cuentas'), /^Mercancía del pedido P-0003: quedan por pagar 4\.000 USDT\. Todavía quedan 300 USDT pagados de más\.$/);
    await foto(t, 'sobrante');
    assert.match(await m.guardar('Guardar'), /Usó 500 USDT en: Mercancía del pedido P-0003\. Le faltan 4\.000 USDT/);
    await m.accion('sobrante', p.locator('.cmp-plata')).click();
    await m.ventana().locator('.seg [data-id="devuelto"]').click();
    assert.match(await m.texto('dialog[open] .cmp-cuentas'), /^Entran 300 USDT a Wallet USDT\.$/);
    assert.match(await m.guardar('Guardar'), /Entraron 300 USDT a Wallet USDT, de la devolución\./);
    assert.match(await m.texto('.cmp-plata'), /Usó 500 USDT en: Mercancía del pedido P-0003 Pasaron a 3\.540.*Le devolvieron 300 USDT a 3\.540 = \$ 1\.062\.000 Wallet USDT/);
    assert.doesNotMatch(await m.texto('.cmp-plata'), /pagados de más/);
    // en Bancos esa entrada tiene su nombre y lleva a la deuda de donde salió
    const wallet = (await t.api('listarCuentas')).cuentas.find((c) => c.nombre === 'Wallet USDT').id;
    await t.ir('finanzas/bancos?tipo=anio&c=' + wallet);
    await p.locator('.bco-movs tr.clic', { hasText: 'Devolución de PROVEEDOR USA DEMO · pedido ' + numero }).click();
    assert.match(await m.texto('dialog[open]'), /^Devolución de proveedor .*\+.?300 USDT.*Viene de una devolución de un proveedor: se corrige o se anula en Compras › Por pagar/);
    await foto(t, 'devolucion-en-bancos');
    await m.accion('ir-origen', m.ventana()).click(); await t.quieto();
    assert.match(await m.texto('dialog[open]'), new RegExp('Mercancía del pedido ' + numero + '.*Le devolvieron 300 USDT a 3\\.540'));
    await p.keyboard.press('Escape'); await p.waitForSelector('dialog[open]', { state: 'detached' });
    // en el otro pedido se ve de dónde salió ese pago; mientras tanto el pago original no se puede anular
    const otro = await t.api('listarPedidos', { texto: 'P-0003' });
    await t.ir('compras/pedidos?p=' + otro[0].id);
    assert.match(await m.texto('.cmp-plata'), new RegExp('Pagó 500 USDT a 3\\.540 = \\$ 1\\.770\\.000 Con lo que sobró de: Mercancía del pedido ' + numero));
    await t.ir('compras/pedidos?p=' + id);
    await p.locator('.cmp-paso', { hasText: 'Pagó 800 USDT' }).getByRole('button').click();
    await m.ventana().locator('textarea').fill('x'); await m.ventana().getByRole('button', { name: 'Anular pago' }).click();
    await m.ventana().getByText(/ya se usó en Mercancía del pedido P-0003\. Primero anule ese cruce/).waitFor();
    await m.ventana().getByRole('button', { name: /Cancelar|Cerrar/ }).first().click();
    // se anulan los dos y vuelve a quedar como estaba
    for (const [paso, queda] of [['Usó 500 USDT', 500], ['Le devolvieron 300 USDT', 800]]) {
      await p.locator('.cmp-paso:not(.nulo)', { hasText: paso }).getByRole('button').click();
      await m.ventana().locator('textarea').fill('Era una prueba');
      assert.match(await m.guardar('Anular'), new RegExp('Anulado\\. Mercancía del pedido P-\\d+: ya está todo pagado y sobran ' + queda + ' USDT\\.'));
    }
    // anular el pago de 800: queda debiendo 0 y el sobrante desaparece (pagó 200 de 200)
    await p.locator('.cmp-paso', { hasText: 'Pagó 800 USDT' }).getByRole('button').click();
    await m.ventana().locator('textarea').fill('Fue de otro pedido');
    assert.match(await m.guardar('Anular pago'), /Pago anulado\. Mercancía del pedido P-\d+: ya está todo pagado\./);
    assert.match(await m.texto('.cmp-plata .cmp-paso.nulo'), /Pagó 800 USDT/);
    assert.match(await m.kpi('Tasa efectiva'), /3\.700/);
    await foto(t, 'detalle');
    // editar: vuelve a pedir 2 y el pedido se abre otra vez
    await m.accion('editar').click(); await t.quieto();
    assert.equal(await p.locator('.cmp-fijo').first().innerText(), 'IPHONE 99 PRO 256GB AZUL', 'lo que ya llegó no se cambia');
    await m.campo('Cantidad', renglon(0)).fill('2');
    assert.match(await m.texto('.barra-total'), /400 USDT 2 equipos .*antes 200 USDT/);
    assert.match(await m.guardar('Guardar cambios', p.locator('.barra-total')), /guardado: 2 equipos por 400 USDT/);
    assert.match(await m.kpi('Falta por pagar'), /200 USDT/);
    // otra vez en la lista: anular uno sin recibir (el de ayer de la demostración)
    await t.ir('compras/pedidos');
    await p.locator('tr', { hasText: 'P-0003' }).click(); await t.quieto();
    await m.accion('anular-pedido').click();
    await m.ventana().locator('textarea').fill('El proveedor no tenía');
    assert.match(await m.guardar('Anular pedido'), /P-0003 quedó anulado/);
    await t.ir('compras/pedidos');
    await p.locator('.chip', { hasText: 'Anulados' }).click();
    assert.match(await m.texto('tbody'), /P-0003.*Anulado/);
    assert.ok(hoy > hace20);
  };

  // ---------- administrador en el celular: deuda suelta (y si es un gasto), flete para equipos escogidos, vincular y costo en USDT ----------
  const celular = async () => {
    const t = await abrir({ rol: 'admin', movil: true }), p = t.page, m = manos(t);
    const ancho = async (donde) => assert.equal(await t.desborda(), false, donde + ' no se sale a lo ancho en el celular');
    /** Los botones de la pantalla (y de la ventana abierta) se pueden tocar con el dedo. */
    const dedos = async (donde) => assert.deepEqual(await p.evaluate(() => Array.from((document.querySelector('dialog[open]') || document.querySelector('main > .pila')).querySelectorAll('button, select, input:not([type=checkbox])')).filter((b) => b.offsetParent && b.offsetHeight < 36).map((b) => b.innerText || b.tagName)), [], donde + ': botones muy chicos');
    await t.ir('compras/pedidos'); await ancho('La lista de pedidos'); await foto(t, 'celular-lista');
    await p.locator('tr', { hasText: 'P-0002' }).click(); await t.quieto();
    await ancho('El pedido'); await dedos('El pedido'); await foto(t, 'celular-pedido');
    // vincular uno que entró antes de anotar el pedido (de los que ya estaban en el inventario)
    await m.accion('vincular').click();
    await p.locator('dialog[open] .selec-eq').first().waitFor();
    await p.locator('dialog[open] .selec-eq').first().click();
    assert.match(await m.texto('dialog[open] .cmp-elegidos'), /Escogidos: 1 de 1/);
    await ancho('La ventana de vincular'); await foto(t, 'celular-vincular');
    assert.match(await m.guardar('Vincular al pedido'), /1 equipo quedó vinculado al pedido P-0002\. Ya llegó todo/);
    // y se puede deshacer
    await m.accion('desvincular').click();
    assert.match(await m.guardar('Quitar del pedido'), /ya no es del pedido P-0002/);
    // deuda suelta en USDT: 100 a 3.600; se corrige a 120 y se anula
    await t.ir('compras/porpagar'); await ancho('Por pagar'); await foto(t, 'celular-porpagar');
    await m.accion('nueva-deuda').click();
    await m.campo('¿Qué se debe', m.ventana()).fill('Empaques de prueba');
    await m.elegir('¿A quién', 'usa demo', /PROVEEDOR USA DEMO/, m.ventana());
    await m.ventana().locator('.seg [data-id="USDT"]').click();
    await m.campo('Valor', m.ventana()).fill('100'); await m.campo('Tasa de ese día', m.ventana()).fill('3600');
    assert.match(await m.texto('dialog[open]'), /Ese día eran \$ 360\.000/);
    await dedos('La deuda nueva');
    assert.match(await m.guardar('Guardar'), /Anotado: Empaques de prueba por 100 USDT a PROVEEDOR USA DEMO/);
    const fila = () => p.locator('tr', { hasText: 'Empaques de prueba' });
    await m.accion('ver', fila()).click();
    await m.accion('corregir', m.ventana()).click();
    await m.campo('Valor', m.ventana()).fill('120');
    assert.match(await m.guardar('Guardar'), /Corregido: Empaques de prueba por 120 USDT/);
    await m.accion('ver', fila()).click();
    await m.accion('anular-deuda', m.ventana()).click();
    await m.ventana().locator('textarea').fill('Era de prueba');
    assert.match(await m.guardar('Anular'), /Anulado: Empaques de prueba por 120 USDT/);
    assert.equal(await fila().count(), 0);
    // un gasto que todavía no se ha pagado: hay que decirlo, y elegir su categoría. Si no se dice, no es gasto
    const cont = () => p.locator('tr', { hasText: 'Contador de prueba' }), gastos = async () => (await t.api('listarGastos', { texto: 'Contador de prueba' })).gastos.map((g) => [g.valor, g.categoria, g.pago.texto]);
    await m.accion('nueva-deuda').click();
    assert.equal(await m.ventana().locator('.cmp-gasto [aria-pressed="true"]').innerText(), 'No');
    assert.match(await m.texto('dialog[open] .cmp-gasto'), /No baja la ganancia\. Es lo normal si es mercancía o algo que ya debía desde antes de usar la app\.$/);
    await m.campo('¿Qué se debe', m.ventana()).fill('Contador de prueba'); await m.campo('Valor', m.ventana()).fill('600000');
    assert.match(await m.guardar('Guardar'), /^Anotado: Contador de prueba por \$ 600\.000\.$/);
    assert.deepEqual(await gastos(), []);
    await m.accion('ver', cont()).click(); await m.accion('corregir', m.ventana()).click();
    await m.ventana().getByRole('button', { name: 'Sí, es un gasto' }).click();
    assert.match(await m.texto('dialog[open] .cmp-gasto'), /Cuenta como gasto desde esa fecha, aunque todavía no lo haya pagado\. Categoría del gasto$/);
    await m.ventana().getByRole('button', { name: 'Guardar', exact: true }).click();
    assert.match(await m.ventana().innerText(), /Elija la categoría\./);
    await m.elegir('Categoría del gasto', 'nomina', /Nómina y honorarios/, m.ventana());
    await ancho('La deuda que es un gasto'); await dedos('La deuda que es un gasto'); await foto(t, 'celular-gasto');
    assert.match(await m.guardar('Guardar'), /Corregido: Contador de prueba por \$ 600\.000\. Cuenta como gasto en Nómina y honorarios\.$/);
    assert.match((await cont().innerText()).replace(/\s+/g, ' '), /^Contador de prueba Gasto: Nómina y honorarios/);
    assert.deepEqual(await gastos(), [[600000, 'Nómina y honorarios', 'Por pagar']]);
    await m.accion('ver', cont()).click();
    assert.match(await m.texto('dialog[open]'), /Es un gasto: Nómina y honorarios\. Cuenta desde el .*, aunque falte pagarlo\./);
    await m.accion('corregir', m.ventana()).click(); await m.ventana().locator('.cmp-gasto [data-id="no"]').click();
    assert.match(await m.guardar('Guardar'), /Corregido: Contador de prueba por \$ 600\.000\. Ya no cuenta como gasto\.$/);
    assert.deepEqual([await gastos(), await cont().count()], [[], 1], 'la deuda sigue, el gasto no');
    // aduana en pesos para dos equipos escogidos: 90.000 → 45.000 cada uno
    await t.ir('compras/flete'); await ancho('Flete');
    await m.accion('nuevo-flete').click();
    await m.ventana().locator('.seg [data-id="aduana"]').click();
    await m.ventana().locator('.seg [data-id="equipos"]').click();
    await p.locator('dialog[open] .selec-eq').first().waitFor();
    await p.locator('dialog[open] .selec-eq').nth(0).click(); await p.locator('dialog[open] .selec-eq').nth(1).click();
    await m.ventana().locator('.seg [data-id="COP"]').click();
    await m.campo('Valor', m.ventana()).fill('90000');
    assert.match(await m.texto('dialog[open] .cmp-reparto'), /A cada uno de los 2 equipos le tocan \$ 45\.000$/);
    await ancho('La ventana del flete'); await dedos('La ventana del flete'); await foto(t, 'celular-flete');
    assert.match(await m.guardar('Guardar'), /Guardado: Aduana por \$ 90\.000, \$ 45\.000 por equipo\. Queda por pagar/);
    // recibir sin pedido, con costo en USDT: 500 a 3.650 = 1.825.000
    await t.ir('compras/recepcion');
    const uno = imei();
    await m.campo('Producto').fill('IPHONE 99'); await m.campo('IMEI leído').fill(uno);
    await p.locator('.cmp-costo .seg [data-id="USDT"]').click();
    await p.locator('.cmp-costo .margen-num input').fill('500');
    await m.campo('Tasa \\(pesos').fill('3650');
    assert.match(await m.texto('.cmp-costo'), /= \$ 1\.825\.000/);
    await ancho('Recepción'); await foto(t, 'celular-recepcion');
    await p.getByRole('button', { name: 'Registrar equipo' }).click();
    await p.getByText('Registrado: IPHONE 99').waitFor();
    assert.equal((await t.api('buscarImei', { imei: uno })).costo_total, 1825000);
    // un pedido que se cerró con menos de lo pagado: en "Por pagar" se ve que el proveedor debe, y al pagar otro pedido se ofrece usarlo
    const prov = (await t.api('listarPedidos', { texto: 'P-0003' }))[0].proveedor_id, wallet = (await t.api('listarPorPagar')).cuentas_pago.find((c) => c.moneda === 'USDT').cuenta_id;
    const ped = await t.api('guardarPedido', { proveedor_id: prov, moneda: 'USDT', lineas: [{ modelo: 'IPHONE 99', cantidad: 2, valor_unit: 150 }], pago: { cuenta_id: wallet, monto: 300 } });
    await t.api('recibirLote', { pedido_linea_id: ped.lineas[0].id, procedencia: 'nuevo', bodega_id: (await t.api('listarBodegas'))[0].id, unidades: [{ imei: imei() }] });
    await t.api('cerrarPedido', { id: ped.id, confirmar_cierre: true });
    await t.ir('compras/proveedores?t=' + prov); await foto(t, 'celular-ficha-a-favor'); await ancho('La ficha de un proveedor que debe');
    assert.match(await m.texto('main'), new RegExp('Le debe a usted 150 USDT: se los pagó de más en Mercancía del pedido ' + ped.numero));
    await p.locator('[data-accion="pagado-de-mas"]').click(); await m.ventana().waitFor(); assert.match(await m.texto('dialog[open]'), /Hay 150 USDT pagados de más/); await p.keyboard.press('Escape');
    await t.ir('compras/pedidos'); await p.evaluate(() => { UI.olvidar(); }); await t.ir('compras/porpagar');
    assert.match(await m.texto('.cmp-favor'), new RegExp('PROVEEDOR USA DEMO le debe 150 USDT: los pagó de más en Mercancía del pedido ' + ped.numero));
    await ancho('Por pagar, con saldo a favor'); await dedos('Por pagar, con saldo a favor'); await foto(t, 'celular-a-favor');
    await m.accion('pagar', p.locator('tr', { hasText: 'P-0003' })).click();
    await m.accion('sobrante', m.ventana()).click();
    assert.match(await m.campo('¿Cuál deuda', m.ventana()).evaluate((x) => x.selectedOptions[0].textContent.replace(/\s+/g, ' ')), /P-0003 · falta 4\.500 USDT/);
    await ancho('La ventana de lo pagado de más'); await dedos('La ventana de lo pagado de más'); await foto(t, 'celular-sobrante');
    assert.match(await m.guardar('Guardar'), /Usó 150 USDT en: Mercancía del pedido P-0003\. Le faltan 4\.350 USDT/);
    assert.equal(await p.locator('.cmp-favor').count(), 0);
  };

  // ---------- asistente en el celular: recibe lo que falta de un pedido y no ve ningún valor ----------
  const asistente = async () => {
    const t = await abrir({ rol: 'asistente', movil: true }), p = t.page, m = manos(t);
    const sinValores = async (donde) => assert.doesNotMatch(await m.texto('#app'), /\$|USDT|costo|tasa/i, donde + ': el asistente no ve valores');
    await t.ir('compras/recepcion');
    const lista = m.campo('¿De qué pedido es');
    await p.waitForFunction(() => !document.querySelector('[data-pedido] select').disabled);
    const opciones = (await lista.locator('option').allInnerTexts()).join(' | ').replace(/\s+/g, ' ');
    assert.match(opciones, /No es de un pedido \| P-0002 · falta 1 · PROVEEDOR USA DEMO \| P-0003 · faltan 6 · PROVEEDOR USA DEMO/);
    await sinValores('Recepción');
    // P-0003 trae dos referencias: hay que tocar cuál
    await lista.selectOption({ label: (await lista.locator('option', { hasText: 'P-0003' }).innerText()) });
    assert.equal(await p.locator('.cmp-chip').count(), 2);
    await m.campo('IMEI leído').fill(imei()); await p.getByRole('button', { name: 'Registrar equipo' }).click();
    assert.match(await m.texto('main'), /Toque arriba qué referencia del pedido va a recibir/);
    await p.locator('.cmp-chip', { hasText: 'APPLE WATCH' }).click();
    assert.match(await m.texto('[data-pedido]'), /faltan 2 de 2\. El producto y el proveedor salen del pedido/);
    assert.doesNotMatch(await m.texto('main'), /Toque arriba qué referencia/);
    await sinValores('Con el pedido elegido'); await foto(t, 'asistente-recepcion');
    await p.getByRole('button', { name: 'Registrar equipo' }).click();
    await p.getByText('Registrado: APPLE WATCH').waitFor();
    assert.match(await m.texto('main'), /Del pedido P-0003 falta 1\. Escanee el siguiente/);
    // si la lista de pedidos no llega, no se registra por fuera del pedido: se avisa y se busca otra vez
    await p.evaluate(() => { const real = API.llamar; API.llamar = function (a) { if (a !== 'pedidosAbiertos') return real.apply(API, arguments); API.llamar = real; return Promise.reject(Object.assign(new Error('Sin conexión. Intente de nuevo.'), { code: 'RED' })); }; });
    await t.ir('compras/lote?p=PE-000002');
    await p.getByText('No se pudo cargar el pedido: Sin conexión').waitFor();
    await p.getByRole('button', { name: 'Buscar de nuevo' }).click();
    // por lote, el que falta del otro: el lote no deja pasar más de los que faltan
    await p.waitForFunction(() => document.querySelector('[data-pedido] select').value);
    assert.equal(await t.desborda(), false, 'el lote no se sale a lo ancho en el celular');
    await m.campo('IMEI 1').fill(imei()); await p.getByRole('button', { name: 'Agregar al lote' }).click();
    await m.campo('IMEI 1').fill(imei()); await p.getByRole('button', { name: 'Agregar al lote' }).click();
    await p.getByText('Del pedido solo falta 1 y en el lote hay 2').waitFor();
    assert.equal(await p.getByRole('button', { name: /Registrar lote · 2/ }).isDisabled(), true);
    await sinValores('Lote'); await foto(t, 'asistente-lote');
    await p.getByRole('button', { name: /^Quitar 9900/ }).first().click();
    await p.getByRole('button', { name: /Registrar lote · 1 equipo/ }).click();
    assert.match(await m.texto('dialog[open]'), /del pedido P-0002/);
    await p.getByRole('button', { name: 'Sí, registrar' }).click();
    await p.getByText('Listo: IPAD AIR M3 128GB GRIS quedó registrado en').waitFor();
    assert.match(await m.texto('[data-pedido]'), /Ya llegó todo lo de IPAD AIR.*el pedido quedó completo/);
    assert.equal(await m.campo('Producto').inputValue(), '', 'el siguiente equipo no se registra solo por fuera del pedido');
    await sinValores('Después de registrar');
    // las pantallas de compras con valores no son para el asistente
    for (const ruta of ['compras/pedidos', 'compras/flete', 'compras/porpagar']) {
      await t.ir(ruta);
      assert.equal(await p.locator('h1.titulo').innerText(), 'Inicio', ruta + ' lleva al asistente al inicio');
    }
  };

  // ---------- cosas de antes de usar la app: no se sabe la tasa de ese día, y la nota trae el código largo de una transferencia ----------
  const diaViejo = async () => {
    const t = await abrir({ rol: 'admin' }), p = t.page, m = manos(t);
    const viejo = await p.evaluate(() => UI.masDias(U.hoyISO(), -80)), reciente = await p.evaluate(() => UI.masDias(U.hoyISO(), -10));
    const tasa = () => m.campo('Tasa', m.ventana());
    // en un pago: con registro propone la de ese día; sin registro la deja vacía y no guarda hasta que la escriban
    await t.ir('compras/porpagar');
    await m.accion('pagar', p.locator('tr', { hasText: 'P-0003' })).click();
    await m.cuenta('Wallet', m.ventana()); await m.campo('¿Cuántos USDT paga', m.ventana()).fill('100');
    assert.equal(await tasa().inputValue(), '3.650');
    await m.campo('¿Qué día pagó', m.ventana()).fill(reciente);
    assert.match(await tasa().inputValue(), /^3\.6[01]\d$/); assert.match(await m.texto('dialog[open] .cmp-ref'), /de ese día 3\.6[01]\d/);
    await m.campo('¿Qué día pagó', m.ventana()).fill(viejo);
    assert.equal(await tasa().inputValue(), '', 'la de hoy no se pone sola en un día viejo');
    assert.match(await m.texto('dialog[open] .cmp-campos'), /No quedó guardada la tasa del .*: escriba a cuánto estaba el USDT/);
    assert.doesNotMatch(await m.texto('dialog[open] .cmp-ref'), /de ese día/);
    await m.ventana().getByRole('button', { name: 'Guardar pago' }).click();
    assert.match(await m.texto('dialog[open] .mensajes'), /Escriba la tasa/);
    await tasa().fill('3.555');
    await m.campo('Nota', m.ventana()).fill('a3f9c1e07b5d48826f1c9e3d7a5b0c4e8f2d6a1b3c5e7f9012a4b6c8d0e2f413');
    assert.match(await m.guardar('Guardar pago'), /Pagó 100 USDT a 3\.555 = \$ 355\.500 desde Wallet/);
    // en una deuda: lo mismo, y la de hoy se puede usar con un toque
    await m.accion('nueva-deuda').click();
    await m.campo('¿Qué se debe', m.ventana()).fill('Saldo viejo');
    await m.ventana().locator('.seg [data-id="USDT"]').click(); await m.campo('Valor', m.ventana()).fill('300');
    await m.campo('¿Desde cuándo', m.ventana()).fill(viejo);
    await m.campo('Nota', m.ventana()).fill('TXID a3f9c1e07b5d48826f1c9e3d7a5b0c4e8f2d6a1b3c5e7f9012a4b6c8d0e2f413');
    assert.equal(await tasa().inputValue(), '');
    await m.ventana().getByRole('button', { name: 'Guardar' }).click();
    assert.match(await m.texto('dialog[open] .mensajes'), /Escriba la tasa de ese día/);
    await m.accion('tasa-hoy', m.ventana()).click();
    assert.equal(await tasa().inputValue(), '3.650');
    await foto(t, 'dia-viejo');
    assert.match(await m.guardar('Guardar'), /Anotado: Saldo viejo por 300 USDT/);
    // el código largo no empuja el botón Pagar por fuera de la tarjeta
    assert.deepEqual(await p.evaluate(() => Array.from(document.querySelectorAll('[data-accion="pagar"]')).filter((b) => b.getBoundingClientRect().right > b.closest('.card').getBoundingClientRect().right).length), 0);
    // y en un pedido en pesos con flete en USDT también se pide
    await t.ir('compras/pedidos?nuevo=1'); await p.waitForTimeout(400);
    await m.campo('¿Qué día pidió').fill(viejo);
    assert.equal(await m.campo('Tasa de ese día').inputValue(), '');
    await p.locator('.seg [data-id="COP"]').first().click();
    assert.equal(await m.campo('Tasa de ese día').isVisible(), false);
    await p.getByText('Ya sé cuánto cuesta el flete').click();
    assert.equal(await m.campo('Tasa de ese día').isVisible(), true);
    await p.waitForTimeout(100);
    assert.match(await m.texto('.cmp-datos'), /No quedó guardada la tasa/);
  };

  // ---------- dos personas en el mismo computador: lo que leyó o dejó a medias el administrador no le queda al asistente ----------
  const mismaPestana = async () => {
    const t = await abrir({ rol: 'admin' }), p = t.page, m = manos(t);
    const cambiar = async (rol) => { await p.getByRole('button', { name: 'Salir' }).click(); await p.click('[data-entrar="' + rol + '"]'); await p.waitForSelector('.btn-jota'); await t.quieto(); };
    const guardado = () => p.evaluate(() => Object.keys(sessionStorage).filter((k) => !/^jota_(demo_|sesion$|quien$)/.test(k)).sort().join());
    await t.ir('compras/pedidos?nuevo=1'); await p.waitForTimeout(400);
    await m.campo('Cantidad').fill('2'); await m.campo('Valor de cada uno').fill('517');
    await t.ir('compras/lote');
    await m.campo('Producto').fill('IPHONE 99'); await p.locator('.cmp-costo .margen-num input').fill('1234567');
    assert.ok(await p.evaluate(() => UI.equipos().then((l) => l.some((e) => e.costo_total > 0))), 'el administrador sí ve costos');
    assert.equal(await guardado(), 'jota_compras_pedido,jota_lote');
    await cambiar('admin');
    assert.equal(await guardado(), '', 'al salir no quedan sus borradores: traen costos');
    await p.evaluate(() => Promise.all([UI.equipos(), UI.leer('listarPorPagar'), UI.leer('listarPedidos')]));
    await cambiar('asistente');
    assert.equal(await guardado(), '');
    const ve = await p.evaluate(() => Promise.all([UI.equipos().then((l) => JSON.stringify(l)), UI.leer('listarPorPagar').then(() => 'la leyó', (e) => e.code), UI.leer('listarPedidos').then(() => 'la leyó', (e) => e.code)]));
    assert.doesNotMatch(ve[0], /costo|flete_|utilidad/); assert.deepEqual(ve.slice(1), ['FORBIDDEN', 'FORBIDDEN']);
    // si la sesión vence con una ventana abierta, la ventana no queda tapando el ingreso
    await cambiar('admin');
    await t.ir('compras/porpagar'); await p.getByRole('button', { name: /^Sin proveedor/ }).click(); await m.accion('nueva-deuda').click();
    await m.campo('¿Qué se debe', m.ventana()).fill('X'); await m.campo('Valor', m.ventana()).fill('1');
    await p.evaluate(() => API.guardarSesion(Object.assign(API.sesion(), { session: 'vencida' })));
    await m.ventana().getByRole('button', { name: 'Guardar' }).click();
    await p.getByText('Su sesión venció').waitFor();
    assert.equal(await p.locator('dialog').count(), 0);
    // y si la sesión venció (no salió), la misma persona vuelve a encontrar lo que estaba haciendo: la ventana con lo escrito y los borradores
    await p.click('[data-entrar="admin"]'); await p.waitForSelector('.btn-jota');
    assert.equal(await m.campo('¿Qué se debe', m.ventana()).inputValue(), 'X');
    assert.match(await m.guardar('Guardar'), /^Anotado: X por \$ 1\./, 'filtrando lo que no tiene proveedor, la deuda nueva tampoco lo lleva');
    await t.ir('compras/lote'); await m.campo('Producto').fill('IPHONE 99'); await p.waitForTimeout(300);
    await p.evaluate(() => API.guardarSesion(Object.assign(API.sesion(), { session: 'vencida' })));
    await t.ir('compras/porpagar'); await p.getByText('Su sesión venció').waitFor();
    await p.click('[data-entrar="admin"]'); await p.waitForSelector('.btn-jota');
    assert.equal(await guardado(), 'jota_lote');
  };

  await Promise.all([administrador(), celular(), asistente()]);
  await Promise.all([diaViejo(), mismaPestana()]);
};

'use strict';
/**
 * Documentos: vista previa, PDF, el recibo en imagen, WhatsApp, impresión y casilla de soporte, como administrador y como asistente, en computador, en celular y en iPhone.
 * Las ventas, los abonos y la entrega de esta prueba se crean aquí mismo con las funciones del núcleo (no en la demostración):
 * se agrega una acción de prueba al servidor simulado antes de entrar.
 * Con FOTOS=/carpeta también guarda los PDF.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

/** Corre dentro del servidor simulado. */
function datosDePrueba_(d, usuario) {
  return conLock_(function () {
    var hoy = hoyISO_(), hace = function (n) { return sumarDias_(hoy, -n); }, r = {};
    function cliente(o) { return insertar_('terceros', Object.assign({ id: siguienteId_('TE'), tipo: 'cliente', nivel_precio: 'B', plazo_dias: 15, activo: true, nota: 'NOTA INTERNA' }, o)); }
    var a = cliente({ nombre: 'COMERCIALIZADORA ÑANDÚ', telefono_whatsapp: '573000000077', documento: '900000077-7', direccion: 'Calle 77 # 7-07, local 214', ciudad: 'Bogotá', correo: 'compras@ejemplo.com' });
    var sinTel = cliente({ nombre: 'CLIENTE SIN TELEFONO', ciudad: 'Pasto' }), aFavor = cliente({ nombre: 'CLIENTE A FAVOR', telefono_whatsapp: '3000000088' });
    var inactivo = cliente({ nombre: 'CLIENTE INACTIVO', activo: false }), largo = cliente({ nombre: 'COMERCIALIZADORA INTERNACIONAL DE TECNOLOGIA Y ACCESORIOS DE EJEMPLO SAS' });
    fijarParametro_('remision_condiciones', 'Equipo revisado y recibido a satisfacción.\n\n\n\n1.\tGarantía de 30 días.');
    var prods = [['iPhone', 'IPHONE 17 PRO MAX', '2TB', 'NARANJA'], ['iPhone', 'IPHONE 17 PRO MAX', '2TB', 'AZUL'], ['iPhone', 'IPHONE 14 PRO USADO', '1TB', 'MORADO'], ['Watch', 'APPLE WATCH ULTRA 3 49MM', '', 'NEGRO'],
      ['iPhone', 'IPHONE 17 PRO MAX', '2TB', 'NARANJA'], ['Otro', 'CARGADOR USB-C 20W', '', 'BLANCO'], ['', 'PARLANTE WIFI', '', ''], ['iPhone', 'IPHONE 13', '128GB', '']].map(function (p) { // el NARANJA quedó repetido en el catálogo
      return insertar_('productos', { id: siguienteId_('PR'), categoria: p[0], modelo: p[1], capacidad: p[2], color: p[3], sku_texto: p.slice(1).filter(Boolean).join(' '), activo: true });
    });
    var n = 0;
    function equipo(p, o) {
      n++;
      return insertar_('equipos', Object.assign({ id: siguienteId_('EQ'), imei: '3599990000' + String(10000 + n), producto_id: prods[p].id, procedencia: p === 2 ? 'usado' : 'nuevo', bateria_pct: p === 2 ? 87 : 100, fecha_ingreso: hace(10), bodega_id: 'BO-000001', estado: 'disponible', costo_cop: 3111111, costo_total: 3111111 }, o));
    }
    var medio = function (tipo) { return filas_('cuentas').filter(function (c) { return c.tipo === tipo; })[0].id; };
    function venta(c, lista, o) { return registrarVenta_(Object.assign({ cliente: c, lineas: lista }, o), usuario).venta; }
    r.contado = venta(a, [{ equipo: equipo(0), precio_cop: 6200000 }, { equipo: equipo(2), precio_cop: 3150000 }], { tipo: 'contado', fecha: hace(3), observacion: 'Se entrega con cargador original y caja 📦.', pagos: [{ medio_id: medio('banco'), monto: 5665000 }, { medio_id: medio('wallet'), monto: 1000, tasa: 3685 }] });
    r.vieja = venta(a, [{ equipo: equipo(1), precio_cop: 6100000 }], { tipo: 'credito', fecha: hace(20) });
    var muchos = [];
    for (var i = 0; i < 40; i++) muchos.push({ equipo: equipo([0, 1, 2, 3][i % 4]), precio_cop: [6200000, 6180000, 3150000, 3900000][i % 4] });
    r.larga = venta(a, muchos, { tipo: 'credito', fecha: hace(2) });
    r.abono = registrarAbono_({ tercero_id: a.id, medio_id: medio('wallet'), monto: 2500.5, tasa: 3652.5, fecha: hoy, nota: 'Transferencia de la tarde 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08' }, usuario).abono;
    r.favor = registrarAbono_({ tercero_id: aFavor.id, medio_id: medio('banco'), monto: 500000, fecha: hoy }, usuario).abono;
    r.anulada = venta(sinTel, [{ equipo: equipo(3), precio_cop: 3900000 }], { tipo: 'credito', fecha: hace(1) });
    anularVenta_(r.anulada, { motivo: 'MOTIVO INTERNO' }, usuario);
    r.sinTel = venta(sinTel, [{ equipo: equipo(3), precio_cop: 3900000 }], { tipo: 'credito', fecha: hoy });
    r.inactivo = venta(inactivo, [{ equipo: equipo(3), precio_cop: 3900000 }], { tipo: 'credito', fecha: hoy });
    var lote = 'C-9901';
    [0, 1, 2].forEach(function (k) {
      insertar_('consignaciones', { id: siguienteId_('CO'), fecha_entrega: hoy, tercero_id: a.id, equipo_id: equipo(k, { estado: 'consignado' }).id, precio_pactado: [6250000, 6250000, 3200000][k], estado: 'en_consignacion', abonado_migrado: k === 2 ? 200000 : 0, lote: lote, usuario: usuario.email, nota: 'Con caja y cable' });
    });
    for (var j = 0; j < 5; j++) equipo(j % 3);
    equipo(4, { costo_cop: 2000000, costo_total: 2000000 }); equipo(5); equipo(6);
    equipo(7, { color: 'NEGRA' }); equipo(7, { color: 'AZUL' }); // de la carga inicial: el color está en el equipo y no en el producto
    if (d && d.logo) fijarParametro_('empresa_logo', d.logo);
    return { contado: r.contado.id, contadoN: r.contado.numero, vieja: r.vieja.id, viejaN: r.vieja.numero, larga: r.larga.id, largaN: r.larga.numero, abono: r.abono.id, anulada: r.anulada.id, sinTel: r.sinTel.id, lote: lote, cliente: a.id, aFavor: aFavor.id, reciboFavor: r.favor.id, inactivo: r.inactivo.id, largo: largo.id };
  });
}

/** Texto de un PDF hecho con letra estándar (sin programas externos): une lo que escribe cada página. */
function leerPdf(ruta) {
  const b = fs.readFileSync(ruta), s = b.toString('latin1');
  const hojas = [];
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const ini = m.index + m[0].length, fin = s.indexOf('endstream', ini);
    let t; try { t = zlib.inflateSync(b.subarray(ini, fin)).toString('latin1'); } catch (e) { continue; }
    hojas.push([...t.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((x) => x[1].replace(/\\([()\\])/g, '$1')).join(' ').replace(/\u00a0/g, ' '));
  }
  return { kb: b.length / 1024, paginas: (s.match(/\/Type\s*\/Page\b(?!s)/g) || []).length, hojas, texto: hojas.join('\n') };
}

module.exports = async ({ abrir, assert, foto }) => {
  /** Entra con la acción de prueba puesta y deja listas las trampas: lo que se abre, se comparte, se copia o se imprime. */
  async function entrar(o, logo) {
    const t = await abrir(o);
    await t.page.route('**/JOTA_servidor.gs', async (ruta) => {
      const r = await ruta.fetch();
      await ruta.fulfill({ response: r, body: (await r.text()).replace('datosRemision: {', 'datosDePrueba: { fn: datosDePrueba_, roles: AMBOS }, datosRemision: {') + '\n' + datosDePrueba_ });
    });
    await t.page.evaluate(() => sessionStorage.clear());
    await t.entrar(o.rol);
    await t.page.evaluate((admin) => {
      window.R = { avisos: [], abiertos: [], compartido: [], copiado: '', cambios: [], impresiones: 0, dibujado: [], pasos: [] };
      window.CTX = { root: document.querySelector('main'), admin, avisar: (a, b) => R.avisos.push(a + ': ' + b), recargar() {} };
      window.open = (u) => { if (R.bloquea) return null; R.abiertos.push(u); R.pasos.push('chat'); return {}; };
      window.print = () => { R.impresiones++; };
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (x) => { R.copiado = x; return Promise.resolve(); } } });
      window.ver = (tipo, id, filtros) => { Docs.abrir(CTX, { tipo, id, filtros, alCambiar: (c) => R.cambios.push(c) }); };
      const escribir = CanvasRenderingContext2D.prototype.fillText; // lo que se dibuja en la imagen del recibo: qué dice, dónde y de qué tamaño
      CanvasRenderingContext2D.prototype.fillText = function (s, x, y) {
        const w = this.measureText(s).width, izq = this.textAlign === 'right' ? x - w : this.textAlign === 'center' ? x - w / 2 : x;
        R.dibujado.push({ s, izq, der: izq + w, y, tam: parseInt(/(\d+)px/.exec(this.font)[1], 10), alto: this.canvas.height });
        return escribir.apply(this, arguments);
      };
    }, o.rol === 'admin');
    t.ids = await t.api('datosDePrueba', { logo: logo ? await t.page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 420; c.height = 180;
      const g = c.getContext('2d'); g.fillStyle = '#15191F'; g.beginPath(); g.arc(90, 90, 80, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.font = 'bold 60px Arial'; g.fillText('JD', 48, 112); g.fillStyle = '#1F4E8C'; g.font = 'bold 64px Arial'; g.fillText('DEMO', 190, 114);
      return c.toDataURL('image/png');
    }) : '' });
    const p = t.page, dlg = p.locator('dialog.doc-dlg');
    t.dlg = dlg;
    t.boton = (id) => dlg.locator('[data-doc="' + id + '"]');
    t.ver = async (tipo, id, filtros) => {
      if (await dlg.count()) await dlg.getByRole('button', { name: 'Cerrar' }).click();
      await p.evaluate(([a, b, c]) => ver(a, b, c), [tipo, id, filtros]);
      await dlg.locator('.doc-cab').waitFor();
      const txt = (await dlg.locator('.doc-hoja').innerText()).replace(/\u00a0/g, ' ');
      assert.ok(!/undefined|NaN|null|\[object/.test(txt), 'textos vacíos en ' + tipo + ': ' + txt);
      assert.ok(!/3\.111\.111|NOTA INTERNA|MOTIVO INTERNO|[A-Z]{2}-0000/.test(txt), 'dato interno en ' + tipo);
      assert.deepEqual(await dlg.evaluate((d) => [d, ...d.querySelectorAll('.doc-mesa, .doc-hoja')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className)), [], tipo + ' se sale a lo ancho');
      return txt;
    };
    /** El recibo se ve y se manda en imagen. → {texto (lo dibujado, un renglón por línea), corrido (todo seguido), num, alto} */
    t.recibo = async (id) => {
      if (await dlg.count()) await dlg.getByRole('button', { name: 'Cerrar' }).click();
      await p.evaluate((x) => { R.dibujado = []; ver('recibo', x); }, id);
      const img = dlg.locator('.doc-imagen');
      await img.waitFor();
      const r = await img.evaluate((i) => i.decode().then(() => ({ ancho: i.naturalWidth, alto: i.naturalHeight, alt: i.alt, l: R.dibujado })));
      // todo queda dentro de la imagen, con sus márgenes, y del tamaño para leerlo en el chat (el sello de anulado va atravesado)
      const mal = r.l.filter((x) => x.tam < 200 && (x.izq < 59 || x.der > 1021 || x.y - x.tam < 30 || x.y > r.alto - 25 || x.tam < 24 || x.alto !== r.alto));
      assert.deepEqual([r.ancho, mal], [1080, []], 'el recibo en imagen');
      const texto = r.l.map((x) => x.s).join('\n').replace(/\u00a0/g, ' ');
      assert.doesNotMatch(texto, /\$$/m, 'el signo $ no se separa de su número');
      for (const x of [texto, r.alt]) assert.ok(!/undefined|NaN|null|\[object|3\.111\.111|NOTA INTERNA|MOTIVO INTERNO|[A-Z]{2}-0000/.test(x), 'dato que no va en el recibo: ' + x);
      return { texto, corrido: texto.replace(/\n/g, ' '), num: /N\.º (R-\d+)/.exec(texto)[1], alto: r.alto };
    };
    t.bajar = async (nombre, clic) => {
      const [x] = await Promise.all([p.waitForEvent('download'), (clic || t.boton('pdf')).click()]);
      assert.equal(x.suggestedFilename(), nombre);
      const ruta = path.join(process.env.FOTOS || require('node:os').tmpdir(), 'documentos-' + (process.env.FOTOS ? o.rol + '-' + nombre : process.pid + '.pdf'));
      await x.saveAs(ruta);
      const r = leerPdf(ruta);
      if (!process.env.FOTOS) fs.unlinkSync(ruta);
      assert.ok(r.kb < 300, nombre + ' pesa ' + r.kb);
      assert.ok(!/undefined|NaN|3\.111\.111|NOTA INTERNA|MOTIVO INTERNO/.test(r.texto), nombre);
      return r;
    };
    return t;
  }

  // ---------- administrador en computador ----------
  const a = await entrar({ rol: 'admin', movil: false }, true), n = a.ids;
  let txt = await a.ver('remision', n.contado);
  for (const x of ['N.º ' + n.contadoN, 'COMERCIALIZADORA ÑANDÚ', 'iPhone 17 Pro Max 2 TB Naranja', 'Usado · batería 87 %', '$ 9.350.000', '1.000 USDT a $ 3.685', 'cargador original y caja.']) assert.ok(txt.includes(x), 'falta ' + x + ' en ' + txt); // la vista previa muestra lo que sale en el PDF: sin emojis
  await foto(a, 'computador-remision');
  let pdf = await a.bajar('Remision ' + n.contadoN + ' COMERCIALIZADORA NANDU.pdf');
  assert.equal(pdf.paginas, 1);
  for (const x of ['REMISIÓN', 'N.º ' + n.contadoN, 'COMERCIALIZADORA ÑANDÚ', '$ 9.350.000', '359999000010001', 'Condiciones y garantía', 'Página 1 de 1']) assert.ok(pdf.texto.includes(x), 'falta ' + x + ' en el PDF: ' + pdf.texto);
  // WhatsApp en computador: baja el PDF, abre el chat del cliente con el texto y pregunta; la casilla no se marca sola
  await a.bajar('Remision ' + n.contadoN + ' COMERCIALIZADORA NANDU.pdf', a.boton('enviar'));
  const url = new URL((await a.page.evaluate(() => R.abiertos))[0]);
  assert.equal(url.origin + url.pathname, 'https://wa.me/573000000077');
  assert.match(url.searchParams.get('text'), /\*Total: \$ 9\.350\.000\*/);
  const casilla = a.dlg.getByRole('checkbox', { name: /Soporte enviado/ });
  assert.equal(await casilla.isChecked(), false);
  await foto(a, 'computador-remision-enviada');
  await a.boton('si-enviado').click();
  await a.dlg.getByText('quedó marcado como enviado').waitFor();
  assert.equal(await casilla.isChecked(), true);
  assert.equal(await a.page.evaluate(() => R.cambios.length === 1 && R.cambios[0].soporte_enviado), true);
  assert.equal((await a.api('datosRemision', { venta_id: n.contado })).soporte_enviado, true);

  // doble clic: un solo PDF y un solo chat. El segundo clic no puede caer en «Sí, ya lo envié», que sale donde estaba el botón
  let bajados = 0;
  a.page.on('download', () => bajados++);
  await a.ver('remision', n.contado);
  await a.dlg.locator('.doc-detalle', { hasText: '.pdf' }).waitFor();
  await a.page.evaluate(() => { R.abiertos = []; });
  await a.boton('pdf').dblclick(); await a.dlg.getByText('PDF descargado').waitFor();
  await a.boton('enviar').dblclick(); await a.dlg.getByText('se abrió WhatsApp').waitFor();
  assert.deepEqual([bajados, await a.page.evaluate(() => R.abiertos.length)], [2, 1], 'un archivo por cada botón y un solo chat');
  await a.ver('remision', n.sinTel);
  await a.boton('enviar').click();
  await a.boton('chat').dblclick(); await a.dlg.getByText('Elija el chat').waitFor();
  await a.boton('no-enviado').click({ trial: true }); // espera a que los botones vuelvan a recibir clics
  assert.equal(await casilla.isChecked(), false, 'un doble clic no marca el soporte');
  assert.equal((await a.api('datosRemision', { venta_id: n.sinTel })).soporte_enviado, false);

  // 40 equipos: varias páginas con el encabezado repetido; el mensaje se resume y al copiar salen todos
  await a.ver('remision', n.larga);
  pdf = await a.bajar('Remision ' + n.largaN + ' COMERCIALIZADORA NANDU.pdf');
  assert.ok(pdf.paginas >= 2 && pdf.paginas <= 3, 'páginas ' + pdf.paginas);
  assert.equal(pdf.texto.split('IMEI o serie').length - 1 >= 2, true, 'el encabezado de la tabla se repite');
  assert.ok(pdf.texto.includes('Página 2 de ' + pdf.paginas) && pdf.texto.includes('Total (40 equipos)'));
  await a.boton('copiar').click();
  assert.equal((await a.page.evaluate(() => R.copiado)).split('IMEI ').length - 1, 40);
  await a.bajar('Remision ' + n.largaN + ' COMERCIALIZADORA NANDU.pdf', a.boton('enviar'));
  const largo = new URL((await a.page.evaluate(() => R.abiertos)).pop()).searchParams.get('text');
  assert.ok(largo.includes('10 × iPhone 17 Pro Max 2 TB Naranja: $ 62.000.000') && largo.length < 900, largo);
  await foto(a, 'computador-40-equipos');
  // las firmas nunca quedan solas en otra hoja, haya o no condiciones escritas
  await a.page.evaluate(() => {
    const llamar = API.llamar;
    API.llamar = (accion, d, o) => llamar(accion, d, o).then((r) => (window.CORTE && accion === 'datosRemision' ? Object.assign(r, { equipos: r.equipos.slice(0, CORTE[0]), empresa: Object.assign(r.empresa, { condiciones: CORTE[1] }) }) : r));
  });
  for (const corte of [[12, 'Uno.\nDos.\nTres.'], [14, 'Uno.\nDos.\nTres.'], [16, ''], [17, '']]) {
    await a.page.evaluate((c) => { window.CORTE = c; }, corte);
    await a.ver('remision', n.larga);
    pdf = await a.bajar('Remision ' + n.largaN + ' COMERCIALIZADORA NANDU.pdf');
    assert.match(pdf.hojas.find((x) => x.includes('Nombre, documento y firma')), /Medio de pago|Condiciones y garant/, 'con ' + corte[0] + ' equipos las firmas quedan solas');
  }
  await a.page.evaluate(() => { window.CORTE = null; });

  // recibo, consignación, estado de cuenta, lista y anulada
  let rec = await a.recibo(n.abono);
  // 2.500,50 × 3.652,50 = 9.133.076: paga 6.100.000 de la vieja y 3.033.076 de la larga
  const delRecibo = ['JOTA DEMO', 'RECIBO DE ABONO', 'COMERCIALIZADORA ÑANDÚ', 'NIT o C.C. 900000077-7', '$ 9.133.076', 'Nueve millones ciento treinta y tres mil setenta y seis pesos M/CTE', '2.500,50 USDT a $ 3.652,50', 'Factura ' + n.viejaN, '$ 6.100.000', 'Pagada', 'Factura ' + n.largaN, '$ 3.033.076', 'Observaciones'];
  for (const x of delRecibo) assert.ok(rec.corrido.includes(x), 'falta ' + x + ' en ' + rec.corrido);
  assert.match(rec.texto, /\nSaldo \$ [\d.]+\nSaldo pendiente al \d+-\w+-\d{4}\n\$ [\d.]+\n/);
  assert.equal(rec.texto.replace(/\n/g, '').includes('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'), true, 'un código más largo que el renglón sale completo, partido');
  assert.doesNotMatch(rec.texto, /Calle 77|compras@ejemplo\.com|firma/, 'la dirección, el correo y las firmas son para el papel');
  await foto(a, 'computador-recibo');
  // se puede bajar en imagen y en PDF
  const nombreRecibo = 'Recibo ' + rec.num + ' COMERCIALIZADORA NANDU', esPng = async (x) => { const b = fs.readFileSync(await x.path()); return [x.suggestedFilename(), b.subarray(1, 4).toString(), b.readUInt32BE(16), b.readUInt32BE(20), b.length < 6e5]; };
  const [img] = await Promise.all([a.page.waitForEvent('download'), a.boton('imagen').click()]);
  assert.deepEqual(await esPng(img), [nombreRecibo + '.png', 'PNG', 1080, rec.alto, true]);
  if (process.env.FOTOS) await img.saveAs(path.join(process.env.FOTOS, 'documentos-recibo.png'));
  pdf = await a.bajar(nombreRecibo + '.pdf');
  assert.ok(pdf.texto.includes('Nueve millones ciento treinta y tres mil setenta y seis pesos M/CTE') && pdf.texto.includes('Recibido por') === false && /firma/.test(pdf.texto));
  // en el computador la imagen queda copiada antes de abrir el chat (después el navegador ya no deja), con un mensaje corto, y se dice cómo pegarla
  await a.page.evaluate(() => {
    R.abiertos = []; R.pasos = []; R.pegado = [];
    navigator.clipboard.write = async (l) => { const b = await l[0].getType('image/png'); if (R.noDeja) throw new Error('no deja'); R.pasos.push('copiada'); R.pegado.push([l[0].types.join(), b.size > 5000]); };
  });
  bajados = 0;
  await a.boton('enviar').dblclick(); await a.dlg.getByText(/La imagen quedó copiada y se abrió WhatsApp .* péguela con Ctrl \+ V/).waitFor();
  assert.deepEqual(await a.page.evaluate(() => [R.pasos, R.pegado]), [['copiada', 'chat'], [['image/png', true]]], 'con un doble clic se copia y se abre una sola vez');
  const chat = new URL((await a.page.evaluate(() => R.abiertos))[0]);
  assert.deepEqual([chat.pathname, chat.searchParams.get('text').split('\n').slice(1, 3).join('|')], ['/573000000077', 'Recibo de abono N.º ' + rec.num + ' del ' + await a.page.evaluate(() => U.fecha(U.hoyISO())) + '|*Valor: $ 9.133.076*']);
  assert.match(chat.searchParams.get('text'), /\*Saldo pendiente: \$ [\d.]+\*\n\nGracias por su pago\.$/);
  assert.equal(await casilla.isChecked(), false);
  await foto(a, 'computador-recibo-enviado');
  await a.boton('copiar-imagen').click(); await a.dlg.getByRole('button', { name: 'Copiada ✓' }).waitFor();
  await a.boton('otra-vez').click();
  assert.deepEqual([await a.page.evaluate(() => R.pasos), bajados], [['copiada', 'chat', 'copiada', 'chat'], 0]);
  // si el navegador no deja copiarla, se baja para adjuntarla
  await a.page.evaluate(() => { R.noDeja = true; });
  const [suelta] = await Promise.all([a.page.waitForEvent('download'), a.boton('enviar').click()]);
  assert.equal(suelta.suggestedFilename(), nombreRecibo + '.png');
  await a.dlg.getByText('Se descargó «' + nombreRecibo + '.png»').waitFor();
  assert.equal(await a.boton('copiar-imagen').count(), 0);
  // si el navegador bloquea la ventana del chat no se dice que se abrió: queda el botón para abrirlo, y ahí sí se pregunta si lo envió
  await a.page.evaluate(() => { R.noDeja = false; R.bloquea = true; R.pasos = []; });
  await a.boton('enviar').click(); await a.dlg.getByText('La imagen quedó copiada. Falta abrir el chat: toque «Abrir WhatsApp».').waitFor();
  assert.deepEqual([await a.boton('si-enviado').count(), await a.page.evaluate(() => { R.bloquea = false; return R.pasos; })], [0, ['copiada']]);
  await foto(a, 'computador-recibo-bloqueado');
  await a.boton('abrir-chat').click(); await a.dlg.getByText('La imagen quedó copiada y se abrió WhatsApp').waitFor(); await a.boton('si-enviado').waitFor();
  assert.deepEqual(await a.page.evaluate(() => R.pasos), ['copiada', 'chat']);
  // Safari solo deja abrir la ventana en el mismo toque: allá no se espera a que termine de copiar
  await a.page.evaluate(() => { R.pasos = []; Object.defineProperty(navigator, 'vendor', { configurable: true, get: () => 'Apple Computer, Inc.' }); });
  await a.boton('enviar').click({ trial: true });
  assert.deepEqual(await a.boton('enviar').evaluate((b) => { b.click(); return R.pasos.slice(); }), ['chat'], 'el chat se abre en el toque');
  await a.page.waitForFunction(() => R.pasos.length === 2); await a.dlg.getByText('La imagen quedó copiada y se abrió WhatsApp').waitFor();
  assert.deepEqual(await a.page.evaluate(() => { delete navigator.vendor; return R.pasos; }), ['chat', 'copiada'], 'y una sola vez');
  // lo que responde el servidor, cambiado para ver otros recibos
  await a.page.evaluate(() => {
    const llamar = API.llamar;
    API.llamar = (accion, d, o) => llamar(accion, d, o).then((r) => (window.OTRO && accion === 'datosRecibo' ? OTRO(r) : r));
    window.muchas = (cuantas) => { window.OTRO = (r) => Object.assign(r, { aplicado: Array.from({ length: cuantas }, (x, i) => ({ numero: String(900 + i), fecha: r.fecha, monto_cop: 1000 * (i + 1), saldo: i === cuantas - 1 ? 777 : 0 })) }); };
  });
  // muchas facturas: salen las primeras y la última (la que puede quedar con saldo); de las demás, cuáles son y cuánto suman
  await a.page.evaluate(() => muchas(30));
  rec = await a.recibo(n.abono);
  assert.match(rec.texto, /\nFactura 909\n\$ 10\.000\n[^\n]+\nPagada\nOtras 19 facturas\n\$ 380\.000\n910, 911, [\d,\s]+, 928\nFactura 929\n\$ 30\.000\n[^\n]+\nSaldo \$ 777\n/); // 11.000 + … + 29.000
  assert.doesNotMatch(rec.texto, /Factura 910|en PDF/);
  await foto(a, 'computador-recibo-muchas');
  await a.page.evaluate(() => muchas(12));
  rec = await a.recibo(n.abono); assert.match(rec.texto, /\nFactura 910\n[\s\S]+\nFactura 911\n/); assert.doesNotMatch(rec.texto, /Otras/);
  // el de un abono de otro día dice a qué fecha son los saldos: pudo pagarlas otro abono. Y un valor nunca queda partido en dos renglones
  assert.match(rec.texto, /\nFacturas a las que se aplicó\n/);
  await a.page.evaluate(() => { window.OTRO = (r) => Object.assign(r, { fecha: UI.masDias(r.hoy, -14), nota: Array.from({ length: 40 }, (x, i) => '$ ' + (i + 1) * 1111).join(' ') }); });
  assert.ok((await a.recibo(n.abono)).texto.includes('\nFacturas a las que se aplicó (saldos al ' + await a.page.evaluate(() => U.fecha(U.hoyISO())) + ')\n'));
  await a.page.evaluate(() => { window.OTRO = null; });
  // un navegador que entrega la imagen en blanco: se ve y se manda el PDF
  await a.page.evaluate(() => { window.leerPuntos = CanvasRenderingContext2D.prototype.getImageData; CanvasRenderingContext2D.prototype.getImageData = function (x, y, w, h) { return new ImageData(w, h); }; });
  txt = await a.ver('recibo', n.abono);
  assert.ok(txt.includes('Nueve millones ciento treinta y tres mil setenta y seis pesos M/CTE'), txt);
  await a.dlg.getByText('Este navegador no deja hacer la imagen: se envía en PDF.').waitFor();
  assert.equal(await a.boton('imagen').isVisible(), false);
  await a.bajar(nombreRecibo + '.pdf', a.boton('enviar'));
  // el de un abono que se acaba de guardar dice qué quedó, y ese aviso no se borra; "Registrar otro abono" cierra el recibo y sigue
  await a.dlg.getByRole('button', { name: 'Cerrar' }).click();
  const recien = () => a.page.evaluate((id) => Docs.abrir(CTX, { tipo: 'recibo', id, aviso: { tipo: 'ok', texto: 'Abono guardado.' }, seguir: { texto: 'Registrar otro abono', clic: () => { R.sigue = document.querySelectorAll('dialog[open]').length; } } }), n.abono);
  await recien(); await a.dlg.getByText('se envía en PDF').waitFor();
  assert.match(await a.dlg.locator('.doc-msg').innerText(), /^Abono guardado\.\s+Este navegador no deja hacer la imagen: se envía en PDF\.$/);
  await a.page.evaluate(() => { CanvasRenderingContext2D.prototype.getImageData = window.leerPuntos; });
  await a.dlg.getByRole('button', { name: 'Registrar otro abono' }).click();
  assert.equal(await a.page.evaluate(() => R.sigue), 0, 'cierra el recibo y después abre el otro abono');
  await recien(); await a.dlg.locator('.doc-imagen').waitFor(); assert.equal(await a.dlg.locator('.doc-msg').innerText(), 'Abono guardado.');

  txt = await a.ver('consignacion', n.lote);
  // lo mismo que dice el estado de cuenta: 15.700.000 entregados − 200.000 que ya abonó = 15.500.000. Los textos con tabuladores y renglones de más quedan limpios
  assert.ok(txt.includes('siguen siendo propiedad de') && /Total \(3 equipos\)\s+\$ 15\.700\.000\s+Ya abonado\s+\$ 200\.000\s+Falta por pagar\s+\$ 15\.500\.000/.test(txt), txt);
  assert.ok(txt.includes('Condiciones y garantía\n\nEquipo revisado y recibido a satisfacción.\n\n1. Garantía de 30 días.'), txt);
  await foto(a, 'computador-consignacion');
  pdf = await a.bajar('Consignacion C-9901 COMERCIALIZADORA NANDU.pdf');
  assert.ok(pdf.texto.includes('Falta por pagar') && pdf.texto.includes('$ 15.500.000') && pdf.texto.includes('1. Garantía de 30 días.'), pdf.texto);
  await a.boton('copiar').click();
  assert.match(await a.page.evaluate(() => R.copiado), /Ya abonado: \$ 200\.000\n\*Falta por pagar: \$ 15\.500\.000\*/);

  txt = await a.ver('estado', n.cliente);
  // en consignación: 15.700.000 − 200.000 que ya abonó = 15.500.000
  for (const x of ['Total a pagar', 'Facturas por pagar', 'Últimos movimientos', 'Equipos en consignación', '$ 200.000', '$ 15.500.000']) assert.ok(txt.includes(x), 'falta ' + x + ' en ' + txt);
  await foto(a, 'computador-estado');
  await a.dlg.getByLabel(/Mostrar los equipos de cada factura/).check();
  assert.equal(await a.dlg.locator('.doc-sub').count(), 40);
  const hoy = await a.page.evaluate(() => U.hoyISO());
  pdf = await a.bajar('Estado de cuenta COMERCIALIZADORA NANDU ' + hoy + '.pdf');
  assert.ok(pdf.texto.includes('ESTADO DE CUENTA') && pdf.texto.includes('359999000010004'));

  await a.ver('estado', n.largo);
  await a.bajar('Estado de cuenta COMERCIALIZADORA INTERNACIONAL DE TECNOLOGIA Y ACCESORI ' + hoy + '.pdf'); // la fecha cabe aunque el nombre sea largo

  // solo tiene saldo a favor: no debe nada
  txt = await a.ver('estado', n.aFavor);
  assert.match(txt, /Saldo a su favor\s+\$ 500\.000\s+Total a pagar\s+\$ 0\s+No tiene facturas pendientes/);
  rec = await a.recibo(n.reciboFavor);
  assert.match(rec.corrido, /Quinientos mil pesos M\/CTE .*Este abono queda a su favor para la próxima factura.* Saldo a su favor \$ 500\.000/);
  await a.api('anularAbono', { id: n.reciboFavor, motivo: 'MOTIVO INTERNO' });
  rec = await a.recibo(n.reciboFavor);
  assert.ok(rec.texto.includes('RECIBO DE ABONO ANULADO') && rec.texto.split('\n').includes('ANULADO') && !rec.texto.includes('Saldo pendiente'), rec.texto);
  await foto(a, 'computador-recibo-anulado');

  await a.ver('lista', null, {});
  await foto(a, 'computador-lista');
  pdf = await a.bajar('Lista de precios ' + hoy + '.pdf');
  assert.ok(pdf.texto.includes('iPhone 17 Pro Max 2 TB') && pdf.texto.includes('sujetos a cambio'), pdf.texto);
  // un color sale una sola vez aunque el producto esté repetido con otro precio, y va el mayor; lo que no tiene color no dice nada
  const precios = await a.api('datosListaPrecios', {}), naranja = precios.productos.filter((x) => x.modelo === 'IPHONE 17 PRO MAX' && x.capacidad === '2TB' && x.color === 'NARANJA').map((x) => x.precio);
  assert.ok(naranja.length === 2 && naranja[0] !== naranja[1], 'el producto repetido tiene dos precios: ' + naranja);
  await a.boton('copiar').click();
  txt = await a.page.evaluate(() => R.copiado);
  const promax = txt.split('*iPhone 17 Pro Max 2 TB*\n')[1].split('\n*')[0];
  assert.deepEqual([promax.split('Naranja').length - 1, new RegExp('Naranja.*\\$ ' + Math.max(...naranja).toLocaleString('es-CO').replace(/\./g, '\\.')).test(promax)], [1, true], promax);
  assert.ok(txt.includes('*Cargador USB-C 20W*\nBlanco: *$') && /\*Parlante Wi-Fi\*\n\*\$ /.test(txt) && txt.split('_*OTROS*_').length === 2, txt);
  // con filtros puestos en Precios va solo eso: lo usado, lo nuevo o un color, también si el color es el de cada equipo
  for (const [que, va, bien] of [['usados', (x) => x.procedencia === 'usado', (x) => /\(usado\)/.test(x)], ['nuevos', (x) => x.procedencia === 'nuevo', (x) => !/\(usado\)/.test(x)],
    ['iPhone 13 azul', (x) => x.modelo === 'IPHONE 13' && x.color === 'AZUL', (x) => /^iPhone 13 128 GB Azul \$/.test(x)]]) {
    const solo = await a.page.evaluate((l) => l.map((x) => [x.producto_id, x.procedencia, Pantallas.ui.colorNorm(x.color)].join('|')), precios.productos.filter(va));
    txt = await a.ver('lista', null, { solo });
    const lineas = (await a.dlg.locator('.doc-t tbody tr:not(.doc-banda):not(.sigue)').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
    assert.ok(lineas.length && lineas.every(bien), que + ': ' + lineas.join(' / '));
    assert.match(await a.dlg.locator('.doc-opciones').innerText(), /Sale solo lo que tenía filtrado/);
  }

  txt = await a.ver('remision', n.anulada);
  assert.ok(txt.includes('ANULADA') && txt.includes('No tiene validez'), txt);
  await foto(a, 'computador-anulada');
  pdf = await a.bajar('Remision ' + (await a.dlg.locator('.doc-num strong').innerText()).replace('N.º ', '') + ' CLIENTE SIN TELEFONO.pdf');
  assert.ok(pdf.texto.includes('ANULADA'));

  // ---------- asistente en celular ----------
  const s = await entrar({ rol: 'asistente', movil: true }), m = s.ids;
  await s.page.evaluate(() => {
    navigator.canShare = (x) => !!(x.files && x.files.length);
    navigator.share = (x) => { R.compartido.push({ nombre: x.files[0].name, tipo: x.files[0].type, kb: x.files[0].size / 1024, texto: x.text }); return Promise.resolve(); };
    Clientes.editar = (ctx, t) => { R.editados.push(t && t.nombre); return Promise.resolve(null); };
    R.editados = [];
  });
  // sin internet para la librería del PDF: lo dice, el texto se puede copiar y al volver la señal funciona
  await s.page.route('**/vendor/jspdf/*.js', (r) => r.abort());
  txt = await s.ver('remision', m.contado);
  await s.boton('enviar').click();
  await s.dlg.getByText('Revise el internet e intente de nuevo').waitFor();
  await s.boton('copiar').click();
  await s.dlg.getByText('Texto copiado').waitFor();
  await s.page.unroute('**/vendor/jspdf/*.js');
  await foto(s, 'celular-remision');
  assert.equal(await s.dlg.locator('.doc-lado .btn').evaluateAll((l) => l.every((b) => b.getBoundingClientRect().height >= 40)), true, 'botones de 40 px o más');
  await s.boton('enviar').click();
  await s.dlg.getByText('¿Ya le envió el documento al cliente?').waitFor();
  const c = (await s.page.evaluate(() => R.compartido))[0];
  assert.deepEqual([c.nombre, c.tipo, c.kb < 300, /Remisión N\.º/.test(c.texto)], ['Remision ' + m.contadoN + ' COMERCIALIZADORA NANDU.pdf', 'application/pdf', true, true]);
  await foto(s, 'celular-remision-enviada');
  await s.boton('no-enviado').click();
  assert.equal(await s.dlg.getByRole('checkbox', { name: /Soporte enviado/ }).isChecked(), false, 'si no se envió, no se marca');

  // se arrepiente en la hoja de compartir: no se pregunta nada ni se marca
  await s.page.evaluate(() => { window.compartir = navigator.share; navigator.share = () => Promise.reject(Object.assign(new Error('cancelado'), { name: 'AbortError' })); });
  await s.boton('enviar').click();
  await s.dlg.getByText('No se envió').waitFor();
  assert.equal(await s.boton('si-enviado').count(), 0);
  // doble toque: la hoja de compartir se abre una sola vez. Si sigue abierta y se toca otra vez, lo dice; no baja el PDF ni abre otro chat
  const dosToques = async (b) => { const q = await b.boundingBox(), x = q.x + q.width / 2, y = q.y + q.height / 2; await s.page.touchscreen.tap(x, y); await s.page.touchscreen.tap(x, y); };
  await s.page.evaluate(() => { R.hojas = 0; navigator.share = () => (++R.hojas > 1 ? Promise.reject(Object.assign(new Error('ya hay una'), { name: 'InvalidStateError' })) : new Promise(() => {})); });
  await s.boton('enviar').click({ trial: true });
  await dosToques(s.boton('enviar'));
  assert.equal(await s.page.evaluate(() => R.hojas), 1);
  await s.boton('enviar').click();
  await s.dlg.getByText('Ya hay una ventana de compartir abierta').waitFor();
  assert.equal(await s.page.evaluate(() => R.abiertos.length), 0);
  // la casilla también se marca y se desmarca a mano
  const caja = s.dlg.getByRole('checkbox', { name: /Soporte enviado/ });
  await caja.check(); await s.dlg.getByText('quedó marcado como enviado').waitFor();
  assert.match(await s.dlg.locator('.soporte').innerText(), /Enviado el \d/);
  await caja.uncheck(); await s.dlg.getByText('Todavía no se ha enviado').waitFor();
  assert.deepEqual(await s.page.evaluate(() => R.cambios.map((x) => x.soporte_enviado)), [true, false]);

  // el recibo de un abono se comparte en imagen, con el mensaje corto
  const mio = await s.recibo(m.abono), manda = async () => { await s.boton('enviar').click(); await s.dlg.getByText('¿Ya le envió').waitFor(); return s.page.evaluate(() => R.compartido.pop()); };
  await foto(s, 'celular-recibo');
  assert.equal(await s.dlg.locator('.doc-lado .btn').evaluateAll((l) => l.every((b) => b.getBoundingClientRect().height >= 40 && b.scrollWidth <= b.clientWidth)), true, 'botones de 40 px o más y con su texto completo');
  await s.page.evaluate(() => { navigator.share = (x) => { R.compartido.push({ nombre: x.files[0].name, tipo: x.files[0].type, texto: x.text, titulo: x.title }); return new Promise((ya) => setTimeout(ya, 60)); }; R.copiado = ''; });
  let va = await manda();
  assert.deepEqual([va.nombre, va.tipo, /^\*JOTA DEMO\*\nRecibo de abono N\.º /.test(va.texto)], ['Recibo ' + mio.num + ' COMERCIALIZADORA NANDU.png', 'image/png', true]);
  await s.dlg.getByText('¿Ya le envió la imagen al cliente? Si WhatsApp no puso el mensaje, péguelo: quedó copiado.').waitFor();
  // en el iPhone va solo el archivo (con el mensaje, WhatsApp lo pierde) y el mensaje queda copiado; también con el PDF de una venta
  await s.page.evaluate(() => Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }));
  await s.recibo(m.abono); va = await manda();
  assert.deepEqual([va.tipo, va.texto, va.titulo, /Valor: \$ 9\.133\.076/.test(await s.page.evaluate(() => R.copiado))], ['image/png', undefined, undefined, true]);
  await s.dlg.getByText('El mensaje quedó copiado: si quiere, péguelo también en el chat.').waitFor();
  await foto(s, 'celular-recibo-enviado');
  await s.ver('remision', m.contado); va = await manda();
  assert.deepEqual([va.tipo, va.texto, /Remisión N\.º/.test(await s.page.evaluate(() => R.copiado))], ['application/pdf', undefined, true]);
  await s.page.evaluate(() => { delete navigator.userAgent; });
  await s.ver('consignacion', m.lote); await foto(s, 'celular-consignacion');
  await s.ver('estado', m.cliente); await foto(s, 'celular-estado');

  // cliente sin teléfono: ofrece agregarlo; si el celular no comparte archivos, también elegir el chat a mano
  await s.ver('remision', m.sinTel);
  await s.boton('telefono').click();
  await s.page.waitForFunction(() => R.editados[0] === 'CLIENTE SIN TELEFONO');
  await s.page.evaluate(() => { navigator.canShare = () => false; });
  await s.boton('enviar').click();
  await s.dlg.getByText('no tiene un teléfono para WhatsApp').waitFor();
  await foto(s, 'celular-sin-telefono');
  await Promise.all([s.page.waitForEvent('download'), s.boton('chat').click()]);
  assert.match((await s.page.evaluate(() => R.abiertos))[0], /^https:\/\/wa\.me\/\?text=/);

  // apenas carga, la casilla queda donde estaba "Enviar por WhatsApp": quien siguió tocando ahí no la marca. Un segundo después del último toque ya responde
  await s.page.evaluate(() => { window.pedir = API.llamar; API.llamar = (accion, d, o) => (accion === 'datosRemision' ? new Promise((r) => { window.llega = r; }) : Promise.resolve()).then(() => pedir(accion, d, o)); R.cambios = []; });
  await s.dlg.getByRole('button', { name: 'Cerrar' }).click(); await s.page.evaluate((id) => ver('remision', id), m.sinTel);
  await s.page.waitForFunction(() => window.llega); await s.page.evaluate(() => { llega(); API.llamar = pedir; });
  const suya = s.dlg.getByRole('checkbox', { name: /Soporte enviado/ }); await suya.waitFor();
  for (let i = 0; i < 4; i++) { const q = await suya.boundingBox(); await s.page.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 2); await s.page.waitForTimeout(400); } // cuatro toques en 1,6 s
  assert.deepEqual([await suya.isChecked(), await s.page.evaluate(() => R.cambios.length)], [false, 0]);
  await suya.check(); await s.dlg.getByText('quedó marcado como enviado').waitFor(); await suya.uncheck(); await s.dlg.getByText('Todavía no se ha enviado').waitFor();

  // a un cliente inactivo se le abre su ficha, no la de un cliente nuevo; y con doble toque se abre una sola
  await s.ver('remision', m.inactivo);
  await s.page.evaluate(() => {
    const llamar = API.llamar;
    UI.olvidar(); R.editados = [];
    API.llamar = (accion, d, o) => (accion === 'listarTerceros' ? new Promise((r) => setTimeout(r, 400)) : Promise.resolve()).then(() => llamar(accion, d, o));
  });
  await dosToques(s.boton('telefono'));
  await s.page.waitForFunction(() => R.editados.length > 0);
  await s.boton('telefono').click({ trial: true });
  assert.deepEqual(await s.page.evaluate(() => R.editados), ['CLIENTE INACTIVO']);

  // lista: quitar líneas, mostrar cantidades y texto con negrillas
  await s.ver('lista', null, {});
  await foto(s, 'celular-lista');
  const linea = s.dlg.locator('tr', { hasText: 'iPhone 17 Pro Max 2 TB' });
  await s.dlg.getByLabel('Mostrar cantidades').check();
  assert.match(await linea.innerText(), /Azul \(\d+\)/);
  await linea.getByRole('button', { name: /^Quitar iPhone 17 Pro Max 2 TB/ }).click();
  assert.equal(await linea.count(), 0);
  await s.boton('copiar').click();
  txt = await s.page.evaluate(() => R.copiado);
  assert.ok(!txt.includes('17 Pro Max 2 TB') && /\*iPhone .+\*\n.+ \(\d+\): \*\$ [\d.]+\*/.test(txt) && txt.includes('_Precios sujetos a cambio y disponibilidad._'), txt);
  await s.dlg.locator('[data-reponer]').click();
  assert.equal(await linea.count(), 1);

  // imprimir en el celular: sale la hoja, no la app
  await s.ver('remision', m.larga);
  await s.boton('imprimir').click();
  assert.equal(await s.page.evaluate(() => R.impresiones), 1);
  if (process.env.FOTOS) await s.page.pdf({ path: path.join(process.env.FOTOS, 'documentos-impresion-celular.pdf'), preferCSSPageSize: true });
  const filas = () => s.page.evaluate(() => document.querySelectorAll('.doc-impresion .doc-t:not(.chica) tbody tr').length);
  assert.equal(await filas(), 40);
  await s.dlg.getByRole('button', { name: 'Cerrar' }).click();
  assert.equal(await filas(), 0, 'al cerrar no queda nada por imprimir');
};

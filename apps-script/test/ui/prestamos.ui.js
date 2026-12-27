'use strict';
/**
 * Préstamos y plan de capital (Finanzas › Plan de capital), de punta a punta. Todo es solo del administrador.
 * Cada parte trabaja con el préstamo que ella misma crea (o con el de la demostración, buscándolo por su nombre):
 * no comprueba totales generales, porque otros módulos agregan sus datos a la demostración.
 */
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const masMeses = (mes, n) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const mesTxt = (mes) => MESES[+mes.slice(5) - 1] + '-' + mes.slice(0, 4);
const DEMO = 'PRÉSTAMO DE CAPITAL DEMO';

/** Atajos sobre la pantalla abierta: tarjeta de un préstamo, botones por su data-accion, textos y datos del servidor. */
function manejar(t) {
  const p = t.page;
  p.setDefaultTimeout(8000);
  /** Campo visible por el comienzo de su etiqueta (la etiqueta también trae el "$" y la nota). */
  const campoEn = (raiz) => (etiqueta) => p.locator(raiz + ' .campo:not(.oculto)').filter({ hasText: new RegExp('^\\s*' + etiqueta.replace(/[?()]/g, '\\$&')) }).locator('input, select, textarea').first();
  const m = {
    tarjeta: (nombre) => p.locator('[data-prestamo]', { hasText: nombre }),
    tocar: (accion, dentro) => (dentro || p.locator('main')).locator('[data-accion="' + accion + '"]').first().click(),
    abrir: async (nombre, accion) => { await m.tocar(accion, m.tarjeta(nombre)); await p.waitForSelector('dialog[open]'); await p.waitForTimeout(60); },
    campo: campoEn('dialog[open]'), atajo: campoEn('.plan-atajos'),
    enviar: () => p.locator('dialog[open] .dlg-pie .btn').last().click(),
    guardar: async () => { await m.enviar(); await p.waitForFunction(() => !document.querySelector('dialog[open]')); await t.quieto(); },
    texto: (selector) => p.locator(selector).first().innerText().then((s) => s.replace(/\s+/g, ' ').trim()),
    prestamo: (nombre) => t.api('getPrestamos').then((d) => Object.assign(d.prestamos.find((x) => x.nombre === nombre), { mes: d.mes_actual }))
  };
  return m;
}

/** Celular: préstamo nuevo que entra al banco → plan → pago → cómo vamos → anular. */
async function adminCelular({ abrir, assert, foto }) {
  const t = await abrir({ rol: 'admin', movil: true }), p = t.page, m = manejar(t), YO = 'PRUEBA CELULAR';
  const sinDesborde = async (donde) => assert.equal(await t.desborda(), false, 'se sale a lo ancho: ' + donde);
  await t.ir('finanzas/plan');
  // $75.500.000 al 3 %
  assert.match(await m.tarjeta(DEMO).innerText(), /Interés de este mes\s+\$\s2\.265\.000[\s\S]+Se debe hoy\s+\$\s75\.500\.000/);
  await sinDesborde('inicio');

  // préstamo nuevo: el dinero entra a una cuenta
  await m.tocar('nuevo');
  await m.campo('Nombre para reconocerlo').fill(YO);
  await m.campo('¿Quién lo prestó?').fill('prestamista');
  await p.getByRole('option', { name: /PRESTAMISTA DEMO/ }).click();
  await m.campo('Valor del préstamo').fill('60000000');
  await m.campo('Interés mensual').fill('2');
  await m.campo('¿A qué cuenta entró?').selectOption({ label: 'Bancolombia' });
  assert.equal(await m.campo('¿Cuánto entró?').inputValue(), '60.000.000', 'propone el valor del préstamo');
  await foto(t, 'cel-nuevo');
  await m.guardar();
  assert.match(await m.tarjeta(YO).innerText(), /Se le debe a PRESTAMISTA DEMO[\s\S]+\$\s1\.200\.000[\s\S]+Sin plan/);
  await foto(t, 'cel-guardado');

  // plan: $10.000.000 al mes = 6 meses; intereses 1.200.000 + 1.000.000 + … + 200.000 = 4.200.000
  const mes = (await m.prestamo(YO)).mes, abono = (n) => p.getByLabel('Abono a capital de ' + mesTxt(masMeses(mes, n)));
  await m.tocar('siguiente');
  await m.atajo('¿Cuánto cada mes?').fill('10000000');
  assert.equal(await m.texto('.plan-pista'), 'Terminaría en ' + mesTxt(masMeses(mes, 5)) + ' y pagaría $ 4.200.000 de intereses.');
  await m.tocar('aplicar');
  await m.tocar('guardar-plan'); await t.quieto();
  assert.match(await m.texto('.mensajes'), new RegExp('Plan guardado\\. Si se cumple, ' + YO + ' se termina de pagar en ' + mesTxt(masMeses(mes, 5))));
  // un mes a mano: 10, 20, 10, 10 y 10 millones → intereses 1.200.000 + 1.000.000 + 600.000 + 400.000 + 200.000 = 3.400.000
  await abono(1).fill('20000000');
  assert.match(await m.texto('.plan-resultado'), /Sin guardar 5 meses · \$ 3\.400\.000 de intereses Se ahorra 1 mes y \$ 800\.000 de intereses frente al plan guardado\./);
  await sinDesborde('plan');
  await foto(t, 'cel-plan');
  // lo que no se ha guardado sigue ahí al volver
  await t.ir('inicio/resumen'); await t.ir('finanzas/plan');
  assert.equal(await abono(1).inputValue(), '20.000.000');
  await m.tocar('volver');
  assert.equal(await abono(1).inputValue(), '10.000.000');
  // tocar un botón con el campo todavía activo no pierde el toque: $5.000.000 menos al final dejan un saldo por repartir
  await abono(5).fill('5000000');
  await m.tocar('sumar-ultimo');
  assert.equal(await abono(5).inputValue(), '10.000.000');

  // pago: interés de un mes y el abono que dice el plan
  await p.evaluate(() => { const real = UI.tasa; UI.tasa = () => { const r = real(); UI.tasa = real; return new Promise((ok) => { window.llegaTasa = () => r.then(ok); }).then(() => r); }; });
  await m.abrir(YO, 'pagar');
  await p.getByRole('button', { name: /^Un mes/ }).click();
  await p.getByRole('button', { name: /^Del plan/ }).click();
  // con internet lento la tasa del día llega cuando ya se está en el campo: no se mezcla con lo que se escribe
  await m.campo('¿De qué cuenta salió?').selectOption({ label: 'Wallet USDT' });
  await m.campo('Tasa del día').click();
  await p.evaluate(() => window.llegaTasa().then(() => new Promise((ok) => setTimeout(ok, 50))));
  await p.keyboard.insertText('3600');
  assert.equal(await m.campo('Tasa del día').inputValue(), '3600');
  // del banco salen también 4.800 + 40.000 de 4x1000, y se puede decir que no lo cobró
  await m.campo('¿De qué cuenta salió?').selectOption({ label: 'Bancolombia' });
  await p.waitForFunction(() => /4x1000\./.test(document.querySelector('dialog[open] .plan-total').innerText));
  assert.match(await m.texto('dialog[open] .plan-total'), /Sale: \$ 11\.244\.800 El pago de \$ 11\.200\.000 y \$ 44\.800 de 4x1000\./);
  await p.locator('dialog[open] [data-id="no"]').last().click();
  assert.match(await m.texto('dialog[open] .plan-total'), /^Sale: \$ 11\.200\.000 Después/);
  await m.campo('¿De qué cuenta salió?').selectOption({ label: 'Efectivo' });
  assert.match(await m.texto('dialog[open] .plan-total'), /Sale: \$ 11\.200\.000 Después de este pago se deben \$ 50\.000\.000 de capital\./);
  // la ventana es más alta que la pantalla: el botón de guardar se ve sin bajar
  await p.evaluate(() => { document.querySelector('dialog[open]').scrollTop = 0; });
  const [largo, pie, alto] = await p.evaluate(() => { const d = document.querySelector('dialog[open]'); return [d.scrollHeight - d.clientHeight, [...d.querySelectorAll('.dlg-pie .btn')].pop().getBoundingClientRect().bottom, innerHeight]; });
  assert.ok(largo > 0 && pie <= alto, 'el botón de guardar queda a la vista: ' + [largo, pie, alto]);
  await foto(t, 'cel-pago');
  await m.guardar();
  assert.match(await m.texto('.mensajes'), /Pago registrado: \$ 1\.200\.000 de interés y \$ 10\.000\.000 de capital\. Ahora se deben \$ 50\.000\.000 de capital\./);

  // cómo vamos: el mes quedó cumplido y la gráfica se puede leer con el teclado
  await p.locator('[data-tab="real"]').click();
  assert.match(await m.texto('[data-detalle] .aviso'), /^Va al día con el capital: ya se debe lo que el plan dice para el final de este mes\.$/);
  assert.match(await p.locator('.plan-par', { hasText: 'Cumplido' }).first().innerText(), /Cumplido/);
  await p.waitForSelector('.plan-lienzo text'); await p.locator('.plan-lienzo').focus();
  assert.match(await m.texto('.plan-tip'), new RegExp('Hoy, ' + mesTxt(mes) + ' \\$ 50\\.000\\.000 real \\$ 50\\.000\\.000 plan'));
  await p.keyboard.press('ArrowRight');
  assert.match(await m.texto('.plan-tip'), /\$ 40\.000\.000 plan/);
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft');
  assert.match(await m.texto('.plan-tip'), /Al empezar el plan \$ 60\.000\.000 real \$ 60\.000\.000 plan/, 'arranca desde lo prestado, no desde cero');
  await sinDesborde('cómo vamos');
  await foto(t, 'cel-vamos');

  // anular con motivo: la deuda vuelve y el pago queda entre los anulados
  await p.locator('[data-tab="pagos"]').click();
  const filas = p.locator('.plan-pagos').first().locator('tbody tr');
  assert.equal(await filas.count(), 2, 'el dinero que entró y el pago');
  await filas.filter({ hasText: '11.200.000' }).locator('[data-accion="anular"]').click();
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Escriba el motivo/);
  await m.campo('Motivo').fill('Cuenta equivocada');
  await m.guardar();
  assert.match(await m.texto('.mensajes'), /Pago anulado\. Ahora se deben \$ 60\.000\.000 de capital\./);
  await m.tocar('ver-anulados');
  assert.match(await m.texto('.plan-anulados'), /Anulado: Cuenta equivocada/);
  await sinDesborde('pagos');
  await foto(t, 'cel-pagos');
  // el correcto llega escrito: solo se cambia lo que estaba mal
  await m.tocar('siguiente');
  await p.waitForFunction(() => /Efectivo/.test((document.querySelector('dialog[open] select') || { selectedOptions: [{}] }).selectedOptions[0].textContent));
  assert.deepEqual([await m.campo('Interés').inputValue(), await m.campo('Abono a capital').inputValue()], ['1.200.000', '10.000.000']);
  await m.campo('¿De qué cuenta salió?').selectOption({ label: 'Bancolombia' });
  await m.guardar();
  assert.match(await m.texto('.mensajes'), /Ahora se deben \$ 50\.000\.000 de capital\./);
}

/** Celular: lo que se corrige después. Pagar sin fecha y ponerla, otro pago ese día, intereses atrasados, una entrada mal anotada y un préstamo archivado. */
async function correcciones({ abrir, assert, foto }) {
  const t = await abrir({ rol: 'admin', movil: true }), p = t.page, m = manejar(t), YO = 'PRUEBA CORRECCIONES';
  const id = (await t.api('guardarPrestamo', { nombre: YO, capital: 50000000, tasa_mensual: 0.04 })).id;
  await t.ir('finanzas/plan');
  // paga el interés del mes antes de poner la fecha; al poner la de ese día, el pago no se cuenta otra vez
  await m.abrir(YO, 'pagar');
  await m.campo('¿De qué cuenta salió?').selectOption({ label: 'Wallet USDT' });
  await m.campo('Tasa del día').fill('4000');
  await m.guardar();
  assert.match(await m.tarjeta(YO).innerText(), /este mes ya pagó \$\s2\.000\.000[\s\S]+Falta la fecha/);
  await m.abrir(YO, 'fecha');
  await m.tocar('ultimo-pago', p.locator('dialog[open]'));
  assert.match(await m.texto('dialog[open]'), /Interés que quedó debiendo ese día.+Después de los \$ 2\.000\.000 que ya registró ese día\. Vacío si con eso quedó al día\./);
  await foto(t, 'cel-fecha');
  await m.guardar();
  assert.match(await m.texto('.mensajes'), /está al día con los intereses hasta hoy/);
  assert.match(await m.tarjeta(YO).innerText(), /Intereses pendientes\s+\$\s0\s/, 'ni debe ni pagó por adelantado');

  // otro pago de ese mismo día: pudo ser el que lo dejó al día o uno por adelantado, y eso cambia la cuenta
  await m.abrir(YO, 'pagar');
  await m.campo('Interés').fill('500000');
  await m.campo('¿De qué cuenta salió?').selectOption({ label: 'Efectivo' });
  // con la fecha borrada no se guarda como si fuera de hoy
  const hoy = await m.campo('¿Qué día pagó?').inputValue();
  await m.campo('¿Qué día pagó?').fill('');
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Elija qué día pagó/);
  await m.campo('¿Qué día pagó?').fill(hoy);
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Conteste la pregunta sobre los intereses del/);
  await foto(t, 'cel-pregunta');
  await p.locator('dialog[open] .plan-pregunta:not(.oculto) [data-id="no"]').click();
  await m.guardar();
  assert.match(await m.tarjeta(YO).innerText(), /pagó \$\s500\.000\s+por adelantado/);
  // si se contestó mal, al registrarlo otra vez vuelve a preguntar; o en Ajustar datos se dice que ese día quedó al día
  const anular = async (motivo) => {
    await p.locator('[data-tab="pagos"]').click();
    await p.locator('.plan-pagos tbody tr', { hasText: '500.000' }).filter({ hasNotText: '2.000.000' }).locator('[data-accion="anular"]').click();
    await m.campo('Motivo').fill(motivo);
    await m.guardar();
    await m.tocar('siguiente');
    await p.waitForFunction(() => /500\.000/.test(document.querySelector('dialog[open] input').value));
  };
  await anular('no era adelantado');
  assert.match(await m.texto('dialog[open]'), /Según lo anotado, el \S+ quedó al día con los intereses\. ¿Fue con este pago\?/);
  await p.locator('dialog[open] .plan-pregunta:not(.oculto) [data-id="no"]').first().click();
  await m.guardar();
  await m.abrir(YO, 'ajustar');
  assert.match(await m.texto('dialog[open]'), /ese día quedó con \$ 500\.000 pagados por adelantado\. Si no fue así, escriba lo que quedó debiendo \(0 si quedó al día\)/);
  await m.campo('Interés que quedó debiendo ese día').fill('0');
  await m.guardar();
  assert.match(await m.tarjeta(YO).innerText(), /Intereses pendientes\s+\$\s0\s/);
  // ese pago tenía mal el valor: al registrar el correcto sigue al día, sin que la diferencia quede como adelanto o como deuda
  await anular('eran 600.000');
  assert.equal(await p.locator('dialog[open] .plan-pregunta:not(.oculto)').filter({ hasText: 'intereses' }).count(), 0, 'con el mismo valor no hay nada que preguntar');
  await m.campo('Interés').fill('600000');
  assert.match(await m.texto('dialog[open]'), /Con el pago que anuló, el \S+ quedó al día con los intereses\. ¿Con este también\?/);
  await foto(t, 'cel-corregir');
  await p.locator('dialog[open] .plan-pregunta:not(.oculto) [data-id="si"]').first().click();
  await m.guardar();
  assert.match(await m.tarjeta(YO).innerText(), /Intereses pendientes\s+\$\s0\s/, 'ni adelantado ni debiendo');

  // los USDT que salieron se ven en el pago: 2.000.000 ÷ 4.000 = 500
  await p.locator('[data-tab="pagos"]').click();
  assert.match(await m.texto('.plan-pagos'), /Wallet USDT 500 USDT a \$ 4\.000/);

  // con dos meses completos y 2.600.000 pagados faltan 1.400.000: "al día" con el capital no esconde los intereses
  const mes = (await m.prestamo(YO)).mes;
  await t.api('guardarPrestamo', { id, fecha_inicio: masMeses(mes, -2) + '-01', interes_inicial: 0 });
  await t.api('guardarPlan', { prestamo_id: id, filas: [{ periodo: mes, abono_capital: 0 }, { periodo: masMeses(mes, 1), abono_capital: 50000000 }] });
  await t.ir('inicio/resumen'); await t.ir('finanzas/plan?prestamo=' + id + '&ver=real');
  assert.match(await m.texto('[data-detalle] .aviso'), /^Va al día con el capital: .+ Faltan por pagar \$ 1\.400\.000 de intereses de meses que ya se cumplieron\.$/);
  await foto(t, 'cel-atrasado');
  // un pago de antes de esa fecha: el calendario deja elegir el día y, después de preguntar, queda sin bajar lo pendiente
  await m.abrir(YO, 'pagar');
  await m.campo('Interés').fill('100000');
  await m.campo('¿De qué cuenta salió?').selectOption({ label: 'Efectivo' });
  await m.campo('¿Qué día pagó?').fill(masMeses(mes, -3) + '-15');
  assert.equal(await m.campo('¿Qué día pagó?').evaluate((x) => x.validity.valid), true);
  await m.enviar();
  await p.waitForSelector('[data-si]');
  assert.match(await m.texto('dialog[open]:has([data-si])'), /Este pago es de antes del 1-\S+, el día desde el que se cuentan los intereses/);
  await p.locator('[data-si]').click(); await t.quieto();
  assert.deepEqual([(await m.prestamo(YO)).interes_vencido, (await m.prestamo(YO)).pagos.length], [1400000, 3]);

  // desde Bancos se llega con el pago: esa fila queda marcada y a la vista, aunque sea la última de la lista
  const primero = (await m.prestamo(YO)).pagos.slice(-1)[0].id, caja = (await t.api('mediosPago')).find((x) => x.nombre === 'Efectivo').medio_id;
  for (let i = 0; i < 8; i++) await t.api('registrarPagoPrestamo', { prestamo_id: id, cuenta_id: caja, capital: 1000 });
  await t.ir('inicio/resumen'); await t.ir('finanzas/plan?pago=' + primero);
  assert.equal(await p.evaluate(() => { const f = document.querySelector('.plan-pagos tr.marcada'), c = f && f.getBoundingClientRect(); return !!c && c.top >= 0 && c.bottom <= innerHeight; }), true);

  // archivado: se ven sus pagos, pero para corregirlos primero se activa
  await t.api('guardarPrestamo', { id, activo: false, confirmar_archivar: true });
  await t.ir('inicio/resumen'); await t.ir('finanzas/plan?prestamo=' + id + '&ver=pagos');
  assert.match(await m.texto('[data-detalle]'), /primero vuelva a activar el préstamo/);
  assert.equal(await p.locator('[data-detalle] [data-accion="anular"]').count(), 0);
  await foto(t, 'cel-archivado');

  // la entrada era en pesos y se anotó en USDT: al corregirla llega el mismo valor
  const wallet = (await t.api('mediosPago')).find((x) => x.moneda === 'USDT').medio_id, DOS = 'PRUEBA ENTRADA';
  const dos = (await t.api('guardarPrestamo', { nombre: DOS, capital: 60000000, tasa_mensual: 0.02, entrada: { cuenta_id: wallet, monto: 16438.36, tasa: 3650 } })).id;
  await t.ir('inicio/resumen'); await t.ir('finanzas/plan?prestamo=' + dos + '&ver=pagos');
  await m.tocar('anular');
  await m.campo('Motivo').fill('Entró en pesos');
  await m.guardar();
  assert.match(await m.tarjeta(DOS).innerText(), /Sin deuda[\s\S]+está en cero[\s\S]+Anotar el dinero/);
  await foto(t, 'cel-en-cero');
  await m.tocar('siguiente');
  await p.waitForFunction(() => [...document.querySelectorAll('dialog[open] input')].some((x) => x.value === '16.438,36'));
  await m.campo('¿A qué cuenta entró?').selectOption({ label: 'Bancolombia' });
  assert.equal(await m.campo('¿Cuánto entró?').inputValue(), '60.000.000');
  const dia = await m.campo('¿Qué día entró?').inputValue();
  await m.campo('¿Qué día entró?').fill('');
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Elija qué día entró el dinero/);
  await m.campo('¿Qué día entró?').fill(dia);
  await m.guardar();
  assert.equal((await m.prestamo(DOS)).saldo_capital, 60000000);
  assert.equal(await t.desborda(), false);

  // con un préstamo de más de mil millones los valores del eje de la gráfica salen completos, y la tasa con sus tres decimales (1.200 millones × 2,875 %)
  await t.api('guardarPrestamo', { id: dos, capital: 1200000000, saldo_capital: 1200000000, tasa_mensual: 0.02875 });
  await t.api('guardarPlan', { prestamo_id: dos, filas: [{ periodo: mes, abono_capital: 100000000 }, { periodo: masMeses(mes, 1), abono_capital: 1100000000 }] });
  await t.ir('inicio/resumen');
  await p.evaluate(() => { new MutationObserver((c, o) => { const l = document.querySelector('.plan-lienzo'); if (l) { o.disconnect(); l.focus(); } }).observe(document.body, { childList: true, subtree: true }); }); // el cursor le llega antes de que se dibuje
  await t.ir('finanzas/plan?prestamo=' + dos + '&ver=real');
  await p.waitForSelector('.plan-lienzo text'); assert.equal(await p.locator('.plan-tip').isVisible(), true, 'muestra el mes que tiene el foco');
  assert.match(await m.tarjeta(DOS).innerText(), /2,875 % mensual[\s\S]+\$\s34\.500\.000\s+2,875 % de \$\s1\.200\.000\.000/);
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.plan-lienzo text')].filter((x) => x.getBBox().x < 0).map((x) => x.textContent)), []);
}

/** Computador: préstamo que viene de antes y sin fecha → poner la fecha → terminar en N meses → abono extra → USDT → archivar. */
async function adminComputador({ abrir, assert, foto }) {
  const t = await abrir({ rol: 'admin', movil: false }), p = t.page, m = manejar(t), YO = 'PRUEBA COMPUTADOR';
  await t.ir('finanzas/plan');
  await m.tocar('nuevo');
  await p.locator('dialog[open] [data-id="viejo"]').click();
  await m.campo('Nombre para reconocerlo').fill(YO);
  await m.campo('Valor del préstamo').fill('100000000');
  await m.campo('Se debe hoy').fill('90000000');
  await m.campo('Interés mensual').fill('4');
  await foto(t, 'pc-nuevo');
  // un nombre escrito pero no elegido no se pierde en silencio
  await m.campo('¿Quién lo prestó?').fill('alguien');
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Elija en la lista quién prestó/);
  await m.campo('¿Quién lo prestó?').fill('');
  await m.guardar();
  // sin fecha funciona, y la pide sin estorbar
  assert.match(await m.tarjeta(YO).innerText(), /\$\s3\.600\.000[\s\S]+Falta la fecha[\s\S]+\$\s10\.000\.000\s+de \$\s100\.000\.000 \(10 %\)/);
  await m.abrir(YO, 'fecha');
  await m.campo('¿Desde qué fecha se cuentan los intereses?').fill(await p.evaluate(() => U.hoyISO()));
  await m.campo('Interés que quedó debiendo ese día').fill('500000');
  await m.guardar();
  assert.match(await m.tarjeta(YO).innerText(), /Intereses pendientes\s+\$\s500\.000/);

  // terminar en 9 meses: $10.000.000 cada mes; intereses 4 % de 90 + 80 + … + 10 = 450 millones → 18.000.000
  const mes = (await m.prestamo(YO)).mes;
  await p.locator('.plan-atajos [data-id="meses"]').click();
  await m.atajo('¿En cuántos meses?').fill('9');
  assert.match(await m.texto('.plan-pista'), /^Son \$ 10\.000\.000 de capital cada mes\. Terminaría en \S+ y pagaría \$ 18\.000\.000 de intereses\.$/);
  await m.tocar('aplicar');
  // Enter pasa al mes siguiente y ese campo siempre queda a la vista (no debajo de la barra de Guardar plan)
  await p.locator('.plan-meses input').first().focus();
  for (let i = 1; i < 9; i++) {
    await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(() => {
      const a = document.activeElement, c = a.getBoundingClientRect();
      return document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2) === a ? a.getAttribute('aria-label') : 'tapado';
    }), 'Abono a capital de ' + mesTxt(masMeses(mes, i)));
  }
  await m.tocar('guardar-plan'); await t.quieto();
  // $20.000.000 más en el tercer mes: 90, 80, 70, 40, 30, 20 y 10 = 340 millones → 13.600.000; dos meses y 4.400.000 menos
  await p.locator('.plan-atajos [data-id="extra"]').click();
  await m.atajo('Abono extra').fill('20000000');
  await m.atajo('¿En qué mes?').selectOption({ label: mesTxt(masMeses(mes, 2)) });
  await m.tocar('aplicar');
  assert.match(await m.texto('.plan-resultado'), /7 meses · \$ 13\.600\.000 de intereses Se ahorra 2 meses y \$ 4\.400\.000 de intereses frente al plan guardado\./);
  await foto(t, 'pc-extra');
  await m.tocar('guardar-plan'); await t.quieto();
  const guardado = await m.prestamo(YO);
  assert.deepEqual(guardado.plan.map((f) => f.abono_capital / 1e6), [10, 10, 30, 10, 10, 10, 10], 'lo guardado es lo que se veía');
  assert.equal(guardado.plan.reduce((s, f) => s + f.interes, 0), 13600000, 'el servidor calcula los mismos intereses que la pantalla');

  // más dinero, en USDT: 1.000 × 3.650 = 3.650.000
  await m.abrir(YO, 'mas');
  await m.campo('¿A qué cuenta entró?').selectOption({ label: 'Wallet USDT' });
  await m.campo('¿Cuánto entró?').fill('1000');
  await m.campo('Tasa del día').fill('3650');
  assert.match(await m.texto('dialog[open] .plan-total'), /La deuda queda en \$ 93\.650\.000 El interés pasa de \$ 3\.600\.000 a \$ 3\.746\.000 al mes\./);
  await m.guardar();
  assert.equal((await m.prestamo(YO)).saldo_capital, 93650000);
  assert.match(await m.texto('.plan-cierre'), new RegExp('al terminar ' + mesTxt(masMeses(mes, 6)) + ' todavía se deben \\$ 3\\.650\\.000'), 'el plan sigue siendo de 7 meses y dice lo que falta');
  // un abono mayor que la deuda no sale de la pantalla
  await m.abrir(YO, 'pagar');
  await m.campo('Abono a capital').fill('95000000');
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Elija de qué cuenta|no puede ser más de lo que se debe \(\$ 93\.650\.000\)/);
  await p.keyboard.press('Escape');

  // tasa nueva desde hoy: cambia el interés del mes, no lo que ya se debía (75.500.000 × 2,8 % = 2.114.000)
  const antes = await m.prestamo(DEMO);
  await m.abrir(DEMO, 'ajustar');
  await m.campo('Interés mensual').fill('2,8');
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Diga si ahora cobran otro interés o si estaba mal escrito/);
  await p.locator('dialog[open] [data-id="nueva"]').click();
  assert.equal(await m.campo('¿Desde qué día cobran el nuevo?').inputValue(), await p.evaluate(() => U.hoyISO()));
  await foto(t, 'pc-ajustar');
  await m.guardar();
  const despues = await m.prestamo(DEMO);
  assert.deepEqual([despues.interes_mes, despues.interes_pendiente], [2114000, antes.interes_pendiente]);
  assert.deepEqual([despues.acreedor, despues.fecha_inicio], ['PRESTAMISTA DEMO', antes.fecha_inicio], 'lo que no se tocó sigue igual');
  assert.match(await m.tarjeta(DEMO).innerText(), /2,8 % mensual \(3 % hasta el /);
  // el día del cambio también se corrige: dos meses antes es 0,2 % menos por dos meses, sobre una deuda que pasó de 80.000.000 a 75.500.000
  await m.abrir(DEMO, 'ajustar');
  const cambio = m.campo('¿Desde qué día cobran el 2,8 %?'), dosAntes = masMeses(mes, -2) + (await cambio.inputValue()).slice(7);
  await cambio.fill('');
  await m.enviar();
  assert.match(await m.texto('dialog[open] .mensajes'), /Elija desde qué día cobran el 2,8 %/);
  await cambio.fill(dosAntes);
  await foto(t, 'pc-ajustar-dia');
  await m.guardar();
  assert.deepEqual((await m.prestamo(DEMO)).tasas_antes, [{ tasa_mensual: 0.03, hasta: dosAntes }]);
  const menos = antes.interes_pendiente - (await m.prestamo(DEMO)).interes_pendiente;
  assert.ok(menos >= 302000 && menos <= 320000, 'bajó ' + menos);

  // el que prestó puede estar guardado como cliente o socio: al ajustar se ve quién es, y no el campo vacío
  const quien = (await t.api('listarTerceros', { tipo: 'cliente' }))[0];
  await t.api('guardarPrestamo', { id: (await m.prestamo(YO)).id, acreedor_id: quien.id });
  await t.ir('inicio/resumen'); await t.ir('finanzas/plan'); await m.abrir(YO, 'ajustar'); await t.quieto();
  assert.equal(await m.campo('¿Quién lo prestó?').inputValue(), quien.nombre);
  await p.keyboard.press('Escape');

  // Excel con las tres hojas
  const [archivo] = await Promise.all([p.waitForEvent('download'), p.click('[data-exportar="Prestamos"]')]);
  assert.match(archivo.suggestedFilename(), /^JOTA_Prestamos_.+\.xlsx$/);

  // archivar con deuda pide confirmación; se puede volver a activar
  await m.abrir(YO, 'ajustar');
  await m.tocar('archivar', p.locator('dialog[open]'));
  await m.enviar();
  await p.locator('[data-si]').click(); await t.quieto();
  assert.equal(await m.tarjeta(YO).count(), 0);
  await m.tocar('archivados');
  const fila = p.locator('tr', { hasText: YO });
  await foto(t, 'pc-archivados');
  await fila.locator('[data-accion="activar"]').click();
  await m.guardar();
  assert.equal(await m.tarjeta(YO).count(), 1);
  assert.equal(await t.desborda(), false);

  // la demostración vista dos meses después (el día 20, como cuando se arma): el plan de ejemplo se corre con las fechas y sigue empezando el mes pasado
  await p.clock.setFixedTime(new Date(masMeses(mes, 2) + '-20T10:00:00-05:00'));
  await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await t.entrar('admin');
  const corrido = await m.prestamo(DEMO);
  assert.deepEqual([corrido.plan.length, corrido.plan[0].periodo, corrido.plan[0].estado], [10, masMeses(corrido.mes, -1), 'cumplido']);
}

/** Asistente: no existe para él. Ni en el menú, ni con el enlace directo, ni pidiéndoselo al servidor. */
async function asistente({ abrir, assert, foto }, movil) {
  const t = await abrir({ rol: 'asistente', movil }), p = t.page;
  await t.ir('finanzas/plan');
  assert.doesNotMatch(await p.locator('#app').innerText(), /Préstamo|Plan de capital/i);
  await p.click('.btn-jota'); await p.waitForTimeout(150);
  assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /Finanzas|Plan de capital/i);
  await foto(t, (movil ? 'cel' : 'pc') + '-asistente');
  const pedidos = { getPrestamos: {}, guardarPrestamo: { nombre: 'X', capital: 1, tasa_mensual: 0 }, registrarPagoPrestamo: {}, anularPagoPrestamo: {}, guardarPlan: {} };
  for (const accion of Object.keys(pedidos)) {
    const r = await p.evaluate(([a, d]) => API.llamar(a, d).then(() => ({ code: 'pasó' }), (e) => ({ code: e.code, message: e.message })), [accion, pedidos[accion]]);
    assert.equal(r.code, 'FORBIDDEN', accion);
    assert.doesNotMatch(r.message, /\d/, 'el mensaje no cuenta nada');
  }
}

module.exports = async (h) => { await Promise.all([adminCelular(h), correcciones(h), adminComputador(h), asistente(h, true), asistente(h, false)]); };

/* Exportar y leer Excel (.xlsx) sin librerías. Exportar arma el libro (Office Open XML) y lo empaqueta en un ZIP
 * sin compresión; leer descomprime con lo que ya trae el navegador. Uso:
 *   XLSX_JOTA.descargar('archivo.xlsx', [{ nombre: 'Hoja', encabezados: ['A', 'B'], filas: [[1, 'x'], ...] }]);
 *   XLSX_JOTA.leer(archivo).then(function (hojas) { hojas[0].nombre; hojas[0].filas[3][0]; });   // filas[i] = fila i + 1
 * Números → celdas numéricas (se pueden sumar en Excel); todo lo demás → texto (los IMEI no se dañan). */
(function () {
  'use strict';

  // ---------- ZIP (método "store") ----------
  var TABLA_CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) { return new TextEncoder().encode(s); }
  function zip(archivos) { // [{nombre, datos: Uint8Array}]
    var partes = [], central = [], offset = 0;
    var d = new Date();
    var hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var fecha = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    archivos.forEach(function (a) {
      var nombre = utf8(a.nombre), datos = a.datos, crc = crc32(datos);
      var loc = new DataView(new ArrayBuffer(30));
      loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true);
      loc.setUint16(8, 0, true); loc.setUint16(10, hora, true); loc.setUint16(12, fecha, true);
      loc.setUint32(14, crc, true); loc.setUint32(18, datos.length, true); loc.setUint32(22, datos.length, true);
      loc.setUint16(26, nombre.length, true); loc.setUint16(28, 0, true);
      partes.push(new Uint8Array(loc.buffer), nombre, datos);
      var cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true); cen.setUint16(12, hora, true); cen.setUint16(14, fecha, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, datos.length, true); cen.setUint32(24, datos.length, true);
      cen.setUint16(28, nombre.length, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nombre);
      offset += 30 + nombre.length + datos.length;
    });
    var tamCentral = central.reduce(function (a, p) { return a + p.length; }, 0);
    var fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
    fin.setUint32(12, tamCentral, true); fin.setUint32(16, offset, true);
    return new Blob(partes.concat(central, [new Uint8Array(fin.buffer)]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // ---------- Libro ----------
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; })
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }
  function col(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function celda(ref, v, estilo) {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + (estilo ? ' s="' + estilo + '"' : '') + '><v>' + v + '</v></c>';
    if (typeof v === 'boolean') v = v ? 'Sí' : 'No';
    return '<c r="' + ref + '" t="inlineStr"' + (estilo ? ' s="' + estilo + '"' : '') + '><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
  }
  function hojaXml(h) {
    var enc = h.encabezados || [], filas = h.filas || [];
    var anchos = enc.map(function (e, i) {
      var m = String(e).length;
      filas.slice(0, 500).forEach(function (f) { var v = f[i]; if (v !== null && v !== undefined) m = Math.max(m, String(typeof v === 'number' ? Math.round(v).toLocaleString('es-CO') : v).length); });
      return Math.min(Math.max(m + 2, 8), 60);
    });
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + anchos.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>';
    x += '<row r="1">' + enc.map(function (e, i) { return celda(col(i) + '1', String(e), h.llenar && h.llenar[i] ? 3 : 1); }).join('') + '</row>';
    filas.forEach(function (f, r) {
      x += '<row r="' + (r + 2) + '">' + f.map(function (v, i) { return celda(col(i) + (r + 2), v, typeof v === 'number' && Number.isInteger(v) && Math.abs(v) >= 1000 ? 2 : 0); }).join('') + '</row>';
    });
    x += '</sheetData>' + (enc.length && filas.length ? '<autoFilter ref="A1:' + col(enc.length - 1) + (filas.length + 1) + '"/>' : '') + '</worksheet>';
    return x;
  }
  function nombreHoja(n, usados) {
    var s = String(n || 'Hoja').replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31).trim() || 'Hoja', base = s, k = 2;
    while (usados[s.toLowerCase()]) { s = base.slice(0, 28) + ' ' + k++; }
    usados[s.toLowerCase()] = 1;
    return s;
  }

  function libro(hojas) {
    var usados = {}, nombres = hojas.map(function (h) { return nombreHoja(h.nombre, usados); });
    var arch = [];
    function agregar(n, s) { arch.push({ nombre: n, datos: utf8(s) }); }
    agregar('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      hojas.map(function (h, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') +
      '</Types>');
    agregar('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    agregar('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      nombres.map(function (n, i) { return '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '"' + (hojas[i].oculta ? ' state="hidden"' : '') + ' r:id="rId' + (i + 1) + '"/>'; }).join('') +
      '</sheets></workbook>');
    agregar('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      hojas.map(function (h, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
      '<Relationship Id="rId' + (hojas.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    // Estilos: 0 normal · 1 encabezado en negrilla con fondo · 2 número con separador de miles · 3 encabezado amarillo: columna para llenar
    agregar('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFE3E6EB"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFFE699"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
      '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      '<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    hojas.forEach(function (h, i) { agregar('xl/worksheets/sheet' + (i + 1) + '.xml', hojaXml(h)); });
    return zip(arch);
  }

  function descargar(nombreArchivo, hojas) {
    var blob = libro(hojas);
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = nombreArchivo;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    return blob;
  }

  // ---------- Leer ----------
  function descomprimir(bytes) {
    if (!window.DecompressionStream) return Promise.reject(new Error('Este navegador no puede leer archivos de Excel. Ábralo en un computador con Chrome o Edge actualizado.'));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  /** Índice del ZIP: {nombre: función que entrega el texto}. */
  function abrirZip(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), fin = -1, idx = {};
    for (var i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i--) if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    if (fin < 0) throw new Error('El archivo no es un Excel .xlsx. Si es .xls o .csv, ábralo y elija Guardar como › Libro de Excel (.xlsx).');
    var n = dv.getUint16(fin + 10, true), p = dv.getUint32(fin + 16, true);
    for (var k = 0; k < n; k++) {
      (function (metodo, tam, largo, extra, coment, inicio) {
        var nombre = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + largo));
        idx[nombre] = function () {
          var d = inicio + 30 + dv.getUint16(inicio + 26, true) + dv.getUint16(inicio + 28, true), datos = bytes.subarray(d, d + tam);
          return (metodo === 0 ? Promise.resolve(datos) : descomprimir(datos)).then(function (b) { return new TextDecoder().decode(b); });
        };
        p += 46 + largo + extra + coment;
      })(dv.getUint16(p + 10, true), dv.getUint32(p + 20, true), dv.getUint16(p + 28, true), dv.getUint16(p + 30, true), dv.getUint16(p + 32, true), dv.getUint32(p + 42, true));
    }
    return idx;
  }
  function xml(t) { return new DOMParser().parseFromString(t, 'application/xml'); }
  function hijos(nodo, nombre) { return Array.prototype.slice.call(nodo.getElementsByTagNameNS('*', nombre)); }
  function textoDe(nodo) { return hijos(nodo, 't').filter(function (t) { return t.parentNode.localName !== 'rPh'; }).map(function (t) { return t.textContent; }).join(''); }
  function numeroColumna(ref) { var n = 0; ref.replace(/[0-9]+$/, '').split('').forEach(function (c) { n = n * 26 + c.charCodeAt(0) - 64; }); return n - 1; }
  function fechaExcel(n, base1904) {
    var d = new Date(Math.round((n + (base1904 ? 1462 : 0) - 25569) * 86400) * 1000), t = d.toISOString();
    return n % 1 ? t.slice(0, 10) + ' ' + t.slice(11, 16) : t.slice(0, 10);
  }
  /**
   * Lee un .xlsx (File o Blob). Promesa con [{nombre, oculta, filas:[[valor…]…]}]; una celda vacía es null.
   * Los números llegan como número, las fechas como 'aaaa-mm-dd' y los porcentajes como texto ('5%').
   */
  function leer(archivo) {
    return archivo.arrayBuffer().then(function (b) {
      var zip = abrirZip(new Uint8Array(b));
      function parte(n) { return zip[n] ? zip[n]().then(xml) : Promise.resolve(null); }
      if (!zip['xl/workbook.xml']) throw new Error('El archivo no es un Excel .xlsx.');
      return Promise.all([parte('xl/workbook.xml'), parte('xl/_rels/workbook.xml.rels'), parte('xl/sharedStrings.xml'), parte('xl/styles.xml')]).then(function (r) {
        var rutas = {}, textos = r[2] ? hijos(r[2], 'si').map(textoDe) : [], tipos = [], propios = {};
        hijos(r[1], 'Relationship').forEach(function (x) { var t = x.getAttribute('Target'); rutas[x.getAttribute('Id')] = t.charAt(0) === '/' ? t.slice(1) : 'xl/' + t; });
        if (r[3]) {
          hijos(r[3], 'numFmt').forEach(function (x) { propios[x.getAttribute('numFmtId')] = x.getAttribute('formatCode'); });
          var cx = hijos(r[3], 'cellXfs')[0];
          tipos = cx ? hijos(cx, 'xf').map(function (x) {
            var id = +x.getAttribute('numFmtId'), f = String(propios[id] || '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
            if (id === 9 || id === 10 || /%/.test(f)) return 'pct';
            return (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || /[dy]/i.test(f) ? 'fecha' : '';
          }) : [];
        }
        var pr = hijos(r[0], 'workbookPr')[0], base1904 = !!pr && /^(1|true)$/.test(pr.getAttribute('date1904') || '');
        return Promise.all(hijos(r[0], 'sheet').map(function (h) {
          var ruta = rutas[h.getAttribute('r:id') || h.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')];
          return parte(ruta).then(function (doc) {
            var filas = [];
            (doc ? hijos(doc, 'row') : []).forEach(function (fila, i) {
              var n = +fila.getAttribute('r') || i + 1, celdas = [];
              hijos(fila, 'c').forEach(function (c, j) {
                var ref = c.getAttribute('r'), t = c.getAttribute('t'), nv = hijos(c, 'v')[0], v = null;
                if (t === 'inlineStr') v = textoDe(c);
                else if (nv && t === 's') v = textos[+nv.textContent];
                else if (nv && t === 'str') v = nv.textContent;
                else if (nv && t === 'b') v = nv.textContent === '1';
                else if (nv && t === 'e') v = nv.textContent; // una fórmula con error (#REF!) se lee como texto: si se calla, parece una celda vacía
                else if (nv && nv.textContent !== '') {
                  var x = Number(nv.textContent), tipo = tipos[+c.getAttribute('s') || 0];
                  v = tipo === 'fecha' && x > 0 ? fechaExcel(x, base1904) : tipo === 'pct' ? String(Math.round(x * 1e6) / 1e4) + '%' : x;
                }
                if (typeof v === 'string' && v.trim() === '') v = null;
                celdas[ref ? numeroColumna(ref) : j] = v;
              });
              for (var k = 0; k < celdas.length; k++) if (celdas[k] === undefined) celdas[k] = null;
              filas[n - 1] = celdas;
            });
            for (var f = 0; f < filas.length; f++) if (!filas[f]) filas[f] = [];
            return { nombre: h.getAttribute('name'), oculta: /hidden/i.test(h.getAttribute('state') || ''), filas: filas };
          });
        }));
      });
    });
  }

  window.XLSX_JOTA = { libro: libro, descargar: descargar, leer: leer };
})();

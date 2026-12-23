/* Simulador de los servicios de Google Apps Script (Sheets, caché, bloqueo, correo, Drive…) en memoria.
 * Lo usan las pruebas (apps-script/test/harness.js, en Node) y el modo demostración (mock.js, en el navegador),
 * para que los dos ejecuten el MISMO código del servidor. */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.JotaSimulador = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// ---------- SpreadsheetApp ----------

function vacio(v) { return v === '' || v === null || v === undefined; }

/**
 * Imita lo que hace Google Sheets al escribir en una celda:
 * - celda con formato de texto ('@'): el texto queda igual;
 * - celda sin formato: "0001" se vuelve 1, "2026-12-01" se vuelve fecha, "=x" o "+x" se vuelve fórmula;
 * - un apóstrofo inicial fuerza texto y no se guarda.
 */
function comoSheets(v, esTexto) {
  if (typeof v !== 'string' || v === '') return v;
  if (esTexto) return v;
  if (v[0] === "'") return v.slice(1);
  if (/^[=+]/.test(v)) return '#ERROR!';
  if (/^-?\d+([.,]\d+)?$/.test(v)) return Number(v.replace(',', '.'));
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0) + 5, +(m[5] || 0))); // medianoche en Bogotá
  return v;
}

class Rango {
  constructor(hoja, fila, col, nf, nc) { Object.assign(this, { hoja, fila, col, nf, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nf; i++) {
      const r = this.hoja.datos[this.fila - 1 + i] || [];
      const fila = [];
      for (let j = 0; j < this.nc; j++) {
        const v = r[this.col - 1 + j];
        fila.push(v === undefined || v === null ? '' : v);
      }
      out.push(fila);
    }
    this.hoja.lecturas++;
    return out;
  }
  getValue() { return this.getValues()[0][0]; }
  setValues(vals) {
    if (vals.length !== this.nf || vals.some((r) => r.length !== this.nc)) {
      throw new Error(`setValues: dimensiones ${vals.length}x${vals[0] && vals[0].length} no coinciden con ${this.nf}x${this.nc}`);
    }
    for (let i = 0; i < this.nf; i++) {
      const idx = this.fila - 1 + i;
      while (this.hoja.datos.length <= idx) this.hoja.datos.push([]);
      for (let j = 0; j < this.nc; j++) {
        const v = vals[i][j];
        if (v === undefined || (v !== null && typeof v === 'object' && !(Object.prototype.toString.call(v) === '[object Date]'))) throw new Error('setValues: valor no válido en ' + this.hoja.nombre + ': ' + JSON.stringify(v));
        if (typeof v === 'string' && v.length > 50000) throw new Error('La celda supera 50.000 caracteres');
        this.hoja.datos[idx][this.col - 1 + j] = comoSheets(v, this.hoja.colTexto.has(this.col + j));
      }
    }
    this.hoja.escrituras++;
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  setNumberFormat(f) {
    for (let j = 0; j < this.nc; j++) { if (f === '@') this.hoja.colTexto.add(this.col + j); else this.hoja.colTexto.delete(this.col + j); }
    this.hoja.formatos.push({ col: this.col, f });
    return this;
  }
  setFontWeight() { return this; }
  setBackground() { return this; }
}

function numCol(letras) { return letras.split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0); }

class Hoja {
  constructor(nombre, datos) {
    this.nombre = nombre; this.datos = datos || []; this.formatos = []; this.colTexto = new Set();
    this.escrituras = 0; this.lecturas = 0; this.congeladas = 0; this.maxFilas = 1000; this.maxCols = 26;
  }
  getName() { return this.nombre; }
  getLastRow() {
    for (let i = this.datos.length - 1; i >= 0; i--) if ((this.datos[i] || []).some((v) => !vacio(v))) return i + 1;
    return 0;
  }
  getLastColumn() {
    let m = 0;
    this.datos.forEach((r) => (r || []).forEach((v, j) => { if (!vacio(v) && j + 1 > m) m = j + 1; }));
    return m;
  }
  getMaxRows() { return Math.max(this.maxFilas, this.datos.length); }
  getMaxColumns() { return Math.max(this.maxCols, this.getLastColumn()); }
  insertRowsAfter(f, n) { this.maxFilas = this.getMaxRows() + n; return this; }
  insertColumnsAfter(c, n) { this.maxCols = this.getMaxColumns() + n; return this; }
  getRange(f, c, nf, nc) {
    nf = nf || 1; nc = nc || 1;
    if (f + nf - 1 > this.getMaxRows() || c + nc - 1 > this.getMaxColumns()) throw new Error('Las coordenadas del rango están fuera de las dimensiones de la hoja ' + this.nombre + '.');
    return new Rango(this, f, c, nf, nc);
  }
  getRangeList(lista) {
    const rs = lista.map((a) => { const m = a.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/); return new Rango(this, +m[2], numCol(m[1]), +m[4] - +m[2] + 1, numCol(m[3]) - numCol(m[1]) + 1); });
    return { setNumberFormat(f) { rs.forEach((r) => r.setNumberFormat(f)); return this; } };
  }
  getDataRange() { return new Rango(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(fila) {
    const n = this.getLastRow();
    if (n + 1 > this.getMaxRows()) this.maxFilas = n + 1;
    this.getRange(n + 1, 1, 1, fila.length).setValues([fila]);
    return this;
  }
  setFrozenRows(n) { this.congeladas = n; }
}

class Libro {
  constructor() { this.hojas = []; this.id = 'SS-JOTA'; this.zona = 'America/Bogota'; }
  getId() { return this.id; }
  getName() { return 'JOTA_DB'; }
  getOwner() { return { getEmail: () => 'admin@ejemplo.com' }; }
  getSpreadsheetTimeZone() { return this.zona; }
  setSpreadsheetTimeZone(z) { this.zona = z; }
  getSheetByName(n) { return this.hojas.find((h) => h.nombre === n) || null; }
  getSheets() { return this.hojas.slice(); }
  insertSheet(n) {
    if (this.getSheetByName(n)) throw new Error('Ya existe la hoja ' + n);
    const h = new Hoja(n); this.hojas.push(h); return h;
  }
}

// ---------- Drive ----------

class Iterador {
  constructor(lista) { this.lista = lista.slice(); this.i = 0; }
  hasNext() { return this.i < this.lista.length; }
  next() { return this.lista[this.i++]; }
}
class Archivo {
  constructor(nombre, drive) { this.nombre = nombre; this.papelera = false; this.drive = drive; this.id = 'F' + (++drive.n); }
  getName() { return this.nombre; }
  getId() { return this.id; }
  isTrashed() { return this.papelera; }
  setTrashed(v) { this.papelera = v; return this; }
  makeCopy(nombre, carpeta) { const a = new Archivo(nombre, this.drive); carpeta.archivos.push(a); return a; }
}
class Carpeta {
  constructor(nombre) { this.nombre = nombre; this.archivos = []; }
  getName() { return this.nombre; }
  getFiles() { return new Iterador(this.archivos); }
  getFilesByName(n) { return new Iterador(this.archivos.filter((a) => a.nombre === n && !a.papelera)); }
}

// ---------- Utilities.formatDate (zona fija, Bogotá = UTC-5 sin horario de verano) ----------

function formatDate(d, tz, patron) {
  const off = /Bogota/.test(tz) ? -5 : 0;
  const x = new Date(d.getTime() + off * 3600000);
  const p2 = (n) => String(n).padStart(2, '0');
  return patron
    .replace('yyyy', x.getUTCFullYear())
    .replace('MM', p2(x.getUTCMonth() + 1))
    .replace('dd', p2(x.getUTCDate()))
    .replace('HH', p2(x.getUTCHours()))
    .replace('mm', p2(x.getUTCMinutes()))
    .replace('ss', p2(x.getUTCSeconds()));
}

// ---------- Servicios ----------

/**
 * Crea los servicios simulados.
 * opts: {uuid(): string, lector(url, opts) → {code, body} para lo que no esté en `web`}
 */
function crearServicios(opts) {
  opts = opts || {};
  const libro = new Libro();
  const cache = new Map();
  const correos = [];
  const activadores = [];
  const drive = { n: 0, carpetas: [] };
  const archivoDB = new Archivo('JOTA_DB', drive);
  const fetches = [];
  const web = {}; // prefijo de URL → {code, body} o función (url, opts) → {code, body}
  const props = new Map();
  let lockTomado = false;

  const servicios = {
    SpreadsheetApp: {
      getActive: () => libro, getActiveSpreadsheet: () => libro, openById: () => libro, flush: () => {}
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { if (String(v).length > 100000) throw new Error('Argumento demasiado grande: value'); cache.set(k, String(v)); },
        remove: (k) => { cache.delete(k); }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (lockTomado) return false; lockTomado = true; return true; },
        waitLock: () => { if (lockTomado) throw new Error('lock ocupado'); lockTomado = true; },
        releaseLock: () => { lockTomado = false; },
        hasLock: () => lockTomado
      })
    },
    UrlFetchApp: {
      fetch: (url, o) => {
        fetches.push(url);
        let x = null;
        for (const [pref, r] of Object.entries(web)) {
          if (String(url).indexOf(pref) === 0) { x = typeof r === 'function' ? r(url, o) : r; break; }
        }
        if (!x) x = opts.lector ? opts.lector(url, o) : { code: 404, body: '' };
        return { getResponseCode: () => x.code, getContentText: () => (typeof x.body === 'string' ? x.body : JSON.stringify(x.body)) };
      }
    },
    MailApp: { sendEmail: (o) => { correos.push(o); }, getRemainingDailyQuota: () => 100 },
    DriveApp: {
      getFileById: () => archivoDB,
      getFoldersByName: (n) => new Iterador(drive.carpetas.filter((c) => c.nombre === n)),
      createFolder: (n) => { const c = new Carpeta(n); drive.carpetas.push(c); return c; }
    },
    Utilities: { getUuid: opts.uuid, formatDate, sleep: () => {} },
    ScriptApp: {
      getProjectTriggers: () => activadores.slice(),
      deleteTrigger: (t) => { const i = activadores.indexOf(t); if (i >= 0) activadores.splice(i, 1); },
      newTrigger: (fn) => {
        const t = { fn, cfg: {}, getHandlerFunction: () => fn };
        const b = {
          timeBased: () => b, everyMinutes: (n) => { t.cfg.everyMinutes = n; return b; },
          atHour: (h) => { t.cfg.atHour = h; return b; }, everyDays: (n) => { t.cfg.everyDays = n; return b; },
          inTimezone: (z) => { t.cfg.tz = z; return b; }, create: () => { activadores.push(t); return t; }
        };
        return b;
      }
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => { props.set(k, v); } })
    },
    ContentService: {
      MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
      createTextOutput: (s) => {
        const o = { contenido: s, tipo: 'TEXT', setMimeType(m) { o.tipo = m; return o; }, getContent: () => o.contenido };
        return o;
      }
    },
    console: { log: () => {}, error: opts.alError || (() => {}), warn: () => {} }
  };
  return { servicios, libro, cache, correos, activadores, drive, archivoDB, fetches, web };
}

return { crearServicios, Hoja, Libro, comoSheets };
});

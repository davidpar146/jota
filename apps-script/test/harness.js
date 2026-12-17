'use strict';
/**
 * Arnés de pruebas: carga los .gs en un contexto node:vm con simulaciones en memoria
 * de los servicios de Apps Script. Sin dependencias externas.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const DIR = path.join(__dirname, '..');

// ---------- SpreadsheetApp ----------

function vacio(v) { return v === '' || v === null || v === undefined; }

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
      for (let j = 0; j < this.nc; j++) this.hoja.datos[idx][this.col - 1 + j] = vals[i][j];
    }
    this.hoja.escrituras++;
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  setNumberFormat(f) { this.hoja.formatos.push({ col: this.col, f }); return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
}

class Hoja {
  constructor(nombre, datos) { this.nombre = nombre; this.datos = datos || []; this.formatos = []; this.escrituras = 0; this.congeladas = 0; }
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
  getMaxRows() { return Math.max(1000, this.datos.length); }
  getRange(f, c, nf, nc) { return new Rango(this, f, c, nf || 1, nc || 1); }
  getDataRange() { return new Rango(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(fila) { const n = this.getLastRow(); this.getRange(n + 1, 1, 1, fila.length).setValues([fila]); return this; }
  setFrozenRows(n) { this.congeladas = n; }
}

class Libro {
  constructor() { this.hojas = []; this.id = 'SS-JOTA'; }
  getId() { return this.id; }
  getName() { return 'JOTA_DB'; }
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

// ---------- Contexto ----------

function crearEntorno() {
  const libro = new Libro();
  const cache = new Map();
  const correos = [];
  const activadores = [];
  const drive = { n: 0, carpetas: [] };
  const archivoDB = new Archivo('JOTA_DB', drive);
  const tokens = {}; // idToken → respuesta de tokeninfo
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
        put: (k, v) => { cache.set(k, String(v)); },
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
      fetch: (url, opts) => {
        fetches.push(url);
        for (const [pref, r] of Object.entries(web)) {
          if (String(url).indexOf(pref) === 0) {
            const x = typeof r === 'function' ? r(url, opts) : r;
            return { getResponseCode: () => x.code, getContentText: () => (typeof x.body === 'string' ? x.body : JSON.stringify(x.body)) };
          }
        }
        const tok = decodeURIComponent(String(url).split('id_token=')[1] || '');
        const r = tokens[tok];
        return {
          getResponseCode: () => (r ? 200 : 400),
          getContentText: () => (r ? JSON.stringify(r) : '{"error":"invalid_token"}')
        };
      }
    },
    MailApp: {
      sendEmail: (o) => { correos.push(o); },
      getRemainingDailyQuota: () => 100
    },
    DriveApp: {
      getFileById: () => archivoDB,
      getFoldersByName: (n) => new Iterador(drive.carpetas.filter((c) => c.nombre === n)),
      createFolder: (n) => { const c = new Carpeta(n); drive.carpetas.push(c); return c; }
    },
    Utilities: { getUuid: () => crypto.randomUUID(), formatDate },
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
    console: { log: () => {}, error: () => {}, warn: () => {} }
  };

  const ctx = vm.createContext(servicios);
  const archivos = fs.readdirSync(DIR).filter((f) => f.endsWith('.gs')).sort();
  for (const f of archivos) {
    vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: f });
  }

  const env = {
    ctx, libro, cache, correos, activadores, drive, tokens, fetches, archivoDB, web,
    /** Fija "ahora" (ISO con zona, p. ej. '2026-12-16T10:00:00-05:00'). */
    reloj(iso) { vm.runInContext(`RELOJ_ = ${JSON.stringify(iso)};`, ctx); },
    /** Llama la API como lo haría la app (doPost con texto JSON). */
    api(action, data, session) {
      const out = ctx.doPost({ postData: { contents: JSON.stringify({ action, session, data }) } });
      return JSON.parse(out.getContent());
    },
    hoja(n) { return libro.getSheetByName(n); },
    /** Filas de una pestaña como objetos. */
    filas(n) {
      const h = libro.getSheetByName(n);
      const [enc, ...resto] = h.datos;
      return resto.filter((r) => r && r.some((v) => !vacio(v))).map((r) => Object.fromEntries(enc.map((k, i) => [k, r[i] === undefined ? '' : r[i]])));
    },
    /** Agrega filas a una pestaña a partir de objetos. */
    sembrar(n, objs) {
      const h = libro.getSheetByName(n);
      const enc = h.datos[0];
      for (const o of objs) h.appendRow(enc.map((k) => (o[k] === undefined ? '' : o[k])));
    },
    fijarParametro(clave, valor) {
      const h = libro.getSheetByName('parametros');
      const fila = h.datos.findIndex((r) => r && r[0] === clave);
      if (fila >= 0) h.datos[fila][1] = valor; else h.appendRow([clave, valor, '']);
    },
    /** Registra un idToken válido para tokeninfo. */
    token(idToken, email, extra) {
      tokens[idToken] = Object.assign({
        aud: '123-clientetest.apps.googleusercontent.com', iss: 'https://accounts.google.com',
        exp: String(Math.floor(Date.now() / 1000) + 3600), email, email_verified: 'true'
      }, extra || {});
    },
    /** setup + client id + sesión iniciada para ambos usuarios. */
    preparar() {
      ctx.setup();
      env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
      env.token('tok-admin', 'imaxxcell880@gmail.com');
      env.token('tok-asis', 'cfcordoba15@gmail.com');
      const a = env.api('login', { idToken: 'tok-admin' });
      const s = env.api('login', { idToken: 'tok-asis' });
      if (!a.ok || !s.ok) throw new Error('login de prueba falló: ' + JSON.stringify([a, s]));
      env.admin = a.data.session;
      env.asis = s.data.session;
      return env;
    }
  };
  return env;
}

module.exports = { crearEntorno };

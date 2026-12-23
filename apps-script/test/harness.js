'use strict';
/**
 * Arnés de pruebas: carga los .gs en un contexto node:vm con simulaciones en memoria
 * de los servicios de Apps Script. Sin dependencias externas.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { crearServicios } = require('../../simulador.js');

const DIR = path.join(__dirname, '..');

function vacio(v) { return v === '' || v === null || v === undefined; }


function crearEntorno() {
  const tokens = {}; // idToken → respuesta de tokeninfo
  const sim = crearServicios({
    uuid: () => crypto.randomUUID(),
    lector: (url) => {
      const r = tokens[decodeURIComponent(String(url).split('id_token=')[1] || '')];
      return r ? { code: 200, body: r } : { code: 400, body: '{"error":"invalid_token"}' };
    }
  });
  const { servicios, libro, cache, correos, activadores, drive, archivoDB, fetches, web } = sim;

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
    api(action, data, session, op) {
      const out = ctx.doPost({ postData: { contents: JSON.stringify({ action, session, data, op }) } });
      return JSON.parse(out.getContent());
    },
    /** Igual que api(), pero si responde error la prueba falla con el mensaje; devuelve data. */
    ok(action, data, session) {
      const r = env.api(action, data, session === undefined ? env.admin : session);
      if (!r.ok) throw new Error(`${action}: ${r.code} ${r.error}`);
      return r.data;
    },
    /** Código de error que responde una acción ('' si salió bien). */
    falla(action, data, session) {
      const r = env.api(action, data, session === undefined ? env.admin : session);
      return r.ok ? '' : r.code;
    },
    hoja(n) { return libro.getSheetByName(n); },
    /** Filas de una pestaña como objetos. */
    filas(n) {
      const h = libro.getSheetByName(n);
      const [enc, ...resto] = h.datos;
      return resto.filter((r) => r && r.some((v) => !vacio(v))).map((r) => Object.fromEntries(enc.map((k, i) => [k, r[i] === undefined ? '' : r[i]])));
    },
    /** Una fila por id. */
    fila(n, id) { return env.filas(n).find((r) => r.id === id); },
    /** Agrega filas a una pestaña a partir de objetos. */
    sembrar(n, objs) {
      const h = libro.getSheetByName(n);
      const enc = h.datos[0];
      for (const o of objs) h.appendRow(enc.map((k) => (o[k] === undefined ? '' : o[k])));
    },
    fijarParametro(clave, valor) {
      const h = libro.getSheetByName('parametros');
      const fila = h.datos.findIndex((r) => r && r[0] === clave);
      if (fila >= 0) h.datos[fila][1] = valor; else { h.appendRow([clave, '', '']); h.datos[h.datos.length - 1][1] = valor; }
    },
    /** Registra un idToken válido para tokeninfo. */
    token(idToken, email, extra) {
      tokens[idToken] = Object.assign({
        aud: '123-clientetest.apps.googleusercontent.com', iss: 'https://accounts.google.com',
        exp: String(Math.floor(Date.now() / 1000) + 3600), email, email_verified: 'true'
      }, extra || {});
    },
    /** Agrega a la hoja las personas de prueba que falten: administrador, asistente y otro administrador. */
    usuarios() {
      const estan = env.filas('usuarios').map((u) => u.email);
      env.sembrar('usuarios', [['admin@ejemplo.com', 'Administrador', 'admin'], ['asistente@ejemplo.com', 'Asistente', 'asistente'], ['socio@ejemplo.com', 'Otro administrador', 'admin']]
        .filter((u) => !estan.includes(u[0])).map((u) => ({ email: u[0], nombre: u[1], rol: u[2], activo: true })));
      ctx.reiniciarCache_();
    },
    /** setup + client id + sesión iniciada para ambos usuarios. */
    preparar() {
      ctx.setup();
      env.usuarios();
      env.fijarParametro('oauth_client_id', '123-clientetest.apps.googleusercontent.com');
      env.token('tok-admin', 'admin@ejemplo.com');
      env.token('tok-asis', 'asistente@ejemplo.com');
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

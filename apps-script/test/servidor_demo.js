'use strict';
/**
 * Servidor local para probar la app en modo demostración con el código actual (sin publicar nada):
 *   node apps-script/test/servidor_demo.js 8801
 * Sirve la raíz del repositorio con API_URL vacío, une los .gs al vuelo y genera los datos de ejemplo en memoria:
 * no hace falta correr armar_unico.sh ni generar_demo.js para probar un cambio.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { exportar } = require('./generar_demo');

const RAIZ = path.join(__dirname, '..', '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };

function unir() {
  const dir = path.join(RAIZ, 'apps-script');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.gs')).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
}

function iniciar(puerto) {
  return new Promise((resolve) => {
    const datos = exportar();
    const s = http.createServer((req, res) => {
      const ruta = decodeURIComponent(req.url.split('?')[0]);
      const enviar = (codigo, tipo, cuerpo) => { res.writeHead(codigo, { 'Content-Type': tipo, 'Cache-Control': 'no-store' }); res.end(cuerpo); };
      if (ruta === '/config.js') return enviar(200, TIPOS['.js'], "window.JOTA_CONFIG = { API_URL: '', OAUTH_CLIENT_ID: '' };");
      if (ruta === '/demo-data.json') return enviar(200, TIPOS['.json'], datos);
      if (ruta === '/demo-data.local.json') return enviar(404, 'text/plain', '');
      if (ruta === '/sw.js') return enviar(404, 'text/plain', '');
      if (ruta === '/apps-script/dist/JOTA_servidor.gs') return enviar(200, 'text/plain; charset=utf-8', unir());
      const archivo = path.join(RAIZ, ruta === '/' ? 'index.html' : ruta);
      if (!archivo.startsWith(RAIZ) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) return enviar(404, 'text/plain', 'no existe');
      enviar(200, TIPOS[path.extname(archivo)] || 'application/octet-stream', fs.readFileSync(archivo));
    });
    s.listen(puerto || 0, '127.0.0.1', () => resolve({ url: 'http://127.0.0.1:' + s.address().port + '/', cerrar: () => s.close() }));
  });
}

if (require.main === module) iniciar(Number(process.argv[2]) || 8801).then((s) => console.log('Demostración en ' + s.url));

module.exports = { iniciar };

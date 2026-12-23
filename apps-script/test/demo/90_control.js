'use strict';
/** Control: alguien que ya no trabaja en el negocio, para ver cómo queda un usuario sin acceso. Datos ficticios. */
module.exports = (env) => {
  env.ok('guardarUsuario', { email: 'alguien@ejemplo.com', nombre: 'Vendedor de ejemplo', rol: 'asistente', activo: false, nuevo: true });
};

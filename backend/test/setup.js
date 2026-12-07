// Debe importarse ANTES que cualquier módulo que use la base (db.js lee las variables al cargarse).
// Apunta todo a la base de pruebas y se niega a correr contra la de producción.
import dotenv from 'dotenv';

dotenv.config();

const produccion = process.env.DB_NAME;
const prueba = process.env.DB_NAME_TEST;

if (!prueba) {
  throw new Error('Falta DB_NAME_TEST en .env: las pruebas necesitan una base de datos aparte (se borra en cada corrida).');
}
if (prueba === produccion || !/test/i.test(prueba)) {
  throw new Error(`DB_NAME_TEST="${prueba}" no parece una base de pruebas: debe ser distinta de DB_NAME y contener "test".`);
}

process.env.DB_NAME = prueba;
for (const v of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD']) {
  if (process.env[`${v}_TEST`]) process.env[v] = process.env[`${v}_TEST`];
}
process.env.NODE_ENV = 'test';
delete process.env.TURNSTILE_SECRET;
// Las pruebas nunca mandan correos de verdad (utils/correo/enviar.js no envía sin SMTP)
delete process.env.SMTP_HOST;
delete process.env.SMTP_PASS;

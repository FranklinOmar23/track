// Envío de correos (SMTP de Hostinger, cuenta info@sadojtours.com). Configuración en .env:
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, CORREO_REMITENTE, CORREO_AVISOS, SITIO_URL
// Un correo que falla nunca rompe la acción que lo disparó: se anota en el registro de errores y listo.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { registrarError } from '../log.js';

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../assets/correo/logo.png');

let transporte = null;
let ultimoError = null;
/** Motivo del último envío fallido (lo que respondió el servidor SMTP), para mostrarlo en el panel. */
export const ultimoErrorCorreo = () => ultimoError;
// Se lee el .env al primer envío (server.js carga dotenv después de los imports)
const obtenerTransporte = () => {
  if (transporte) return transporte;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;
  const puerto = Number(SMTP_PORT) || 465;
  transporte = nodemailer.createTransport({
    host: SMTP_HOST, port: puerto, secure: puerto === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    pool: true, maxConnections: 2,
  });
  return transporte;
};

/** ¿Hay SMTP configurado? Sin él ningún correo sale (en producción se configura en las variables del servidor). */
export const correoConfigurado = () => !!obtenerTransporte();

export const remitente = () => process.env.CORREO_REMITENTE || `SADOJ Tours & Travels <${process.env.SMTP_USER}>`;
export const correoAvisos = () => process.env.CORREO_AVISOS || process.env.SMTP_USER || '';
export const sitioUrl = () => (process.env.SITIO_URL || 'https://sadojtours.com').replace(/\/+$/, '');

/**
 * Envía un correo ya armado por plantillas.js: { para, asunto, html, texto, responderA? }.
 * Devuelve true si salió. Nunca lanza.
 */
export const enviarCorreo = async ({ para, asunto, html, texto, responderA }) => {
  if (!para) return false;
  const t = obtenerTransporte();
  if (!t) return false; // sin SMTP configurado (p. ej. pruebas): no se envía nada
  try {
    await t.sendMail({
      from: remitente(), to: para, subject: asunto, html, text: texto,
      replyTo: responderA || undefined,
      attachments: [{ filename: 'sadoj.png', path: LOGO, cid: 'logo@sadoj' }],
    });
    return true;
  } catch (error) {
    ultimoError = [error.code, error.responseCode, error.response || error.message].filter(Boolean).join(' · ').slice(0, 300);
    registrarError(error, { descripcion: `No se pudo enviar el correo "${asunto}" a ${para}` }).catch(() => {});
    return false;
  }
};

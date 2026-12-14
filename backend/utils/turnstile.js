// Verificación del captcha de Cloudflare Turnstile para los formularios públicos.
// La clave secreta va en TURNSTILE_SECRET. Sin ella:
// - en producción se rechaza todo (mejor no recibir reservas que recibir spam sin control);
// - en desarrollo y pruebas se omite la verificación para poder probar sin Cloudflare.
// - TURNSTILE_DESACTIVADO=1 permite recibirlos en producción sin captcha (temporal, mientras se configura Turnstile):
//   siguen activos el campo trampa y los límites por IP.
const URL_VERIFICAR = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export const verificarCaptcha = async (token, ip) => {
  const secreto = process.env.TURNSTILE_SECRET;
  if (!secreto) {
    if (process.env.NODE_ENV === 'production' && process.env.TURNSTILE_DESACTIVADO !== '1') {
      console.error('TURNSTILE_SECRET no está configurado: se rechazan los formularios públicos.');
      return { ok: false, error: 'El formulario no está disponible en este momento.' };
    }
    return { ok: true, omitido: true };
  }
  if (!token) return { ok: false, error: 'Confirma que no eres un robot.' };

  const cuerpo = new URLSearchParams({ secret: secreto, response: String(token).slice(0, 2048) });
  if (ip) cuerpo.append('remoteip', String(ip));
  try {
    const respuesta = await fetch(URL_VERIFICAR, { method: 'POST', body: cuerpo, signal: AbortSignal.timeout(8000) });
    const datos = await respuesta.json();
    return datos.success ? { ok: true } : { ok: false, error: 'No pudimos verificar que no eres un robot. Intenta de nuevo.' };
  } catch (error) {
    console.error('No se pudo verificar Turnstile:', error.message);
    return { ok: false, error: 'No pudimos verificar el captcha. Intenta de nuevo en un momento.' };
  }
};

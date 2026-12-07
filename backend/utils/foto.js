// Fotos subidas (panel, página del viaje, reseñas): se guardan como WebP para que pesen menos.
// Máximo 1920 px de ancho; nunca se agrandan. Si la conversión falla o no ahorra, se queda la original.
import sharp from 'sharp';

const ANCHO_MAX = 1920;

/** { buffer, mime, nombre } → la misma foto en WebP (o la original si no conviene). */
export const optimizarFoto = async ({ buffer, mime, nombre }) => {
  try {
    const webp = await sharp(buffer, { failOn: 'none' })
      .rotate() // respeta la orientación de las fotos de celular (EXIF)
      .resize({ width: ANCHO_MAX, withoutEnlargement: true })
      .webp({ quality: 80, effort: 5 })
      .toBuffer();
    if (mime === 'image/webp' && webp.length >= buffer.length) return { buffer, mime, nombre };
    if (webp.length >= buffer.length) return { buffer, mime, nombre };
    return { buffer: webp, mime: 'image/webp', nombre: String(nombre || 'foto').replace(/\.[a-z0-9]+$/i, '') + '.webp' };
  } catch {
    return { buffer, mime, nombre };
  }
};

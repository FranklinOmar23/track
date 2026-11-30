import { subirFotoSitio } from '../../utils/api';
import { prepararComprobante } from '../../utils/comprobantes';
import { avisarError } from '../../utils/avisos';

const MAX_FOTO = 10 * 1024 * 1024;

/** Sube fotos al sistema y devuelve sus urls. */
export const subirFotos = async (archivos, uso) => {
  const urls = [];
  for (const archivo of archivos) {
    try {
      if (!archivo.type.startsWith('image/')) throw new Error('no es una foto');
      if (archivo.size > MAX_FOTO) throw new Error('supera 10 MB');
      const p = await prepararComprobante(archivo);
      if (p.vista) URL.revokeObjectURL(p.vista);
      const { url } = await subirFotoSitio({ nombre: p.nombre, mime: p.mime === 'image/gif' ? 'image/jpeg' : p.mime, datos: p.datos, uso });
      urls.push(url);
    } catch (e) {
      avisarError(`No se pudo subir ${archivo.name} (${e.message})`);
    }
  }
  return urls;
};

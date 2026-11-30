import { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Loader2, Lock } from 'lucide-react';
import { fetchPaginaViaje, guardarPaginaViaje } from '../../utils/api';
import { useAuthContext } from '../../Context/AuthContext';
import { avisarError, avisarExito } from '../../utils/avisos';
import { confirmar } from '../../utils/confirmar';
import { SECCIONES, aFormulario, aGuardar } from './secciones';
import {
  SeccionContenido, SeccionFotos, SeccionItinerario, SeccionIncluye, SeccionTarifas, SeccionCupos, SeccionSeo,
} from './FormulariosSecciones';

const COMPONENTES = {
  contenido: SeccionContenido,
  fotos: SeccionFotos,
  itinerario: SeccionItinerario,
  incluye: SeccionIncluye,
  tarifas: SeccionTarifas,
  cupos: SeccionCupos,
  seo: SeccionSeo,
};

/** "hace 2 h" */
const hace = (fecha) => {
  if (!fecha) return '';
  const min = Math.round((Date.now() - new Date(fecha).getTime()) / 60000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} d`;
};

const Interruptor = ({ activo, onCambiar, disabled, etiqueta }) => (
  <button type="button" role="switch" aria-checked={activo} aria-label={etiqueta} disabled={disabled} onClick={() => onCambiar(!activo)}
    className={`relative h-7 w-12 rounded-full transition-colors shrink-0 disabled:opacity-60 ${activo ? 'bg-teal-700' : 'bg-slate-300'}`}>
    <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${activo ? 'left-[22px]' : 'left-0.5'}`} />
  </button>
);

/** Pestaña "Página web" del viaje: todo lo que muestra sadojtours.com de este viaje. */
const PaginaWebViaje = ({ viaje }) => {
  const { puede } = useAuthContext();
  const [datos, setDatos] = useState(null);
  const [form, setForm] = useState(null);
  const [seccion, setSeccion] = useState(0);
  const [guardando, setGuardando] = useState(false);
  const divisa = viaje.divisa || 'USD';

  useEffect(() => {
    let cancelado = false;
    fetchPaginaViaje(viaje.id)
      .then((d) => { if (!cancelado) { setDatos(d); setForm(aFormulario(d)); } })
      .catch((e) => avisarError(`No se pudo cargar la página web: ${e.message}`));
    return () => { cancelado = true; };
  }, [viaje.id]);

  const original = useMemo(() => (datos ? JSON.stringify(aFormulario(datos)) : ''), [datos]);
  const hayCambios = !!form && JSON.stringify(form) !== original;

  // Avisar antes de cerrar la pestaña del navegador con cambios sin guardar
  useEffect(() => {
    if (!hayCambios) return undefined;
    const alSalir = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', alSalir);
    return () => window.removeEventListener('beforeunload', alSalir);
  }, [hayCambios]);

  if (!form) {
    return <div className="tarjeta py-16 flex justify-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  }

  const lectura = !puede('crear_viajes') || datos.viajeCerrado;
  const cambiar = (clave, valor) => setForm((f) => ({ ...f, [clave]: valor }));
  const libres = datos.disponibilidad?.libres;
  const listas = SECCIONES.filter((s) => s.lista(form)).length;
  const actual = SECCIONES[seccion];
  const Componente = COMPONENTES[actual.id];

  const guardar = async () => {
    const envio = aGuardar(form);
    if (datos.publicado && !envio.publicado && datos.pendientes > 0 && !(await confirmar({
      titulo: `Este viaje tiene ${datos.pendientes} reserva${datos.pendientes > 1 ? 's' : ''} pendiente${datos.pendientes > 1 ? 's' : ''}`,
      mensaje: 'Si lo quitas de la web, las reservas siguen en la bandeja con su cupo apartado hasta que venzan. Nadie más podrá reservar.',
      textoConfirmar: 'Quitar de la web',
      textoCancelar: 'Mantener publicado',
      tono: 'aviso',
    }))) return;
    if (!datos.publicado && envio.publicado) {
      const activas = envio.tarifas.filter((t) => t.activa && t.precioAdulto > 0).length;
      const lineas = [
        `${envio.fotos.portada ? '✓' : '✗'} Portada y ${envio.fotos.galeria.length} foto${envio.fotos.galeria.length === 1 ? '' : 's'}`,
        `${activas ? '✓' : '✗'} ${activas} tarifa${activas === 1 ? '' : 's'} activa${activas === 1 ? '' : 's'}`,
        `${envio.cupo > 0 ? '✓' : '✗'} ${envio.cupo || 0} cupos para la web`,
        envio.seo.titulo && envio.seo.descripcion ? '✓ Texto SEO' : '! Falta el texto SEO (se usará el resumen)',
      ];
      if (!(await confirmar({
        titulo: `¿Publicar “${viaje.nombre}”?`,
        mensaje: `El viaje aparecerá en sadojtours.com y se podrán hacer reservas${envio.reservasHasta ? ` hasta el ${envio.reservasHasta}` : ''}.`,
        detalle: lineas.join('\n'),
        textoConfirmar: 'Publicar',
      }))) return;
    }

    setGuardando(true);
    try {
      const d = await guardarPaginaViaje(viaje.id, envio);
      setDatos(d);
      setForm(aFormulario(d));
      avisarExito(d.publicado ? 'Cambios guardados y publicados' : 'Cambios guardados');
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  const descartar = async () => {
    if (!(await confirmar({ titulo: '¿Descartar los cambios?', mensaje: 'Se pierde lo que no guardaste.', textoConfirmar: 'Descartar', tono: 'peligro' }))) return;
    setForm(aFormulario(datos));
  };

  return (
    <div className="space-y-4 aparecer">
      {/* Barra de guardar (fija arriba mientras hay cambios) */}
      {!lectura && (
        <div className={`flex flex-wrap items-center justify-end gap-2 ${hayCambios ? 'sticky top-2 z-20 rounded-xl bg-white/95 backdrop-blur border border-amber-200 px-3 py-2 shadow-sm' : ''}`}>
          {hayCambios && <span className="mr-auto text-sm text-amber-800 font-medium">Tienes cambios sin guardar</span>}
          <button type="button" className="btn btn-borde" onClick={descartar} disabled={!hayCambios || guardando}>Descartar cambios</button>
          <button type="button" onClick={guardar} disabled={!hayCambios || guardando}
            className="h-10 px-4 rounded-lg inline-flex items-center gap-2 text-sm font-semibold text-white disabled:opacity-50 hover:brightness-110"
            style={{ background: 'linear-gradient(180deg, #13887d, #0f766e)' }}>
            {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Guardar cambios
          </button>
        </div>
      )}
      {lectura && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm text-slate-700 bg-slate-50 border border-slate-200">
          <Lock className="h-4 w-4 shrink-0" />
          {datos.viajeCerrado ? 'Viaje cerrado: la página web solo se puede consultar.' : 'Tu usuario puede ver la página web pero no editarla.'}
        </div>
      )}

      {/* Publicación */}
      <div className="tarjeta px-5 py-4 flex flex-wrap items-center gap-x-8 gap-y-3">
        <div className="flex items-center gap-3">
          <Interruptor activo={form.publicado} onCambiar={(v) => cambiar('publicado', v)} disabled={lectura} etiqueta="Publicado en la web" />
          <div>
            <p className="text-[15px] font-semibold text-slate-900">Publicado en la web</p>
            <p className={`text-xs ${form.publicado ? 'text-teal-700' : 'text-slate-500'}`}>
              {form.publicado ? 'Visible en sadojtours.com' : 'No aparece en la página'}
              {datos.actualizadoAt ? ` · actualizado ${hace(datos.actualizadoAt)}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Interruptor activo={form.destacado} onCambiar={(v) => cambiar('destacado', v)} disabled={lectura} etiqueta="Destacado en el inicio" />
          <div>
            <p className="text-sm font-semibold text-slate-900">Destacado en el inicio</p>
            <p className="text-xs text-slate-500">Aparece en el carrusel principal</p>
          </div>
        </div>
        {datos.publicado && (
          <a href={datos.urlPublica} target="_blank" rel="noopener noreferrer" className="btn btn-borde ml-auto">
            <ExternalLink className="h-4 w-4" /> Ver en la página
          </a>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] gap-4 items-start">
        {/* Índice de secciones */}
        <nav className="tarjeta p-2" aria-label="Secciones de la página web">
          <p className="px-2.5 pt-1.5 pb-2 text-xs text-slate-500">{listas} de {SECCIONES.length} secciones listas</p>
          <ul className="space-y-0.5">
            {SECCIONES.map((s, i) => {
              const ok = s.lista(form);
              return (
                <li key={s.id}>
                  <button type="button" onClick={() => setSeccion(i)} aria-current={i === seccion ? 'step' : undefined}
                    className={`w-full flex items-start gap-2.5 text-left rounded-lg px-2.5 py-2 transition-colors ${i === seccion ? 'bg-teal-50/80' : 'hover:bg-slate-50'}`}>
                    <span className={`mt-0.5 h-5 w-5 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold ${
                      ok ? 'bg-teal-100 text-teal-800' : 'bg-slate-100 text-slate-400'}`}>
                      {ok ? <Check className="h-3 w-3" /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-sm ${i === seccion ? 'font-semibold text-teal-800' : 'text-slate-900'}`}>{s.titulo}</span>
                      <span className="block text-xs text-slate-500 truncate">{s.resumen(form, libres)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Sección actual */}
        <div className="space-y-3 min-w-0">
          <div className="tarjeta p-5">
            <h2 className="text-base font-semibold text-slate-900">{actual.titulo}</h2>
            <p className="text-xs text-slate-500 mb-4">{actual.ayuda}</p>
            <Componente form={form} cambiar={cambiar} lectura={lectura} divisa={divisa} viajeId={viaje.id}
              disponibilidad={datos.disponibilidad} pendientes={datos.pendientes} publicado={datos.publicado}
              nombreViaje={viaje.nombre} urlPublica={datos.urlPublica} />
          </div>
          <div className="flex items-center justify-between">
            <button type="button" className="btn btn-borde" disabled={seccion === 0} onClick={() => setSeccion(seccion - 1)}>← Anterior</button>
            <span className="text-sm text-slate-500">{seccion + 1} de {SECCIONES.length}</span>
            <button type="button" className="btn btn-borde" disabled={seccion === SECCIONES.length - 1} onClick={() => setSeccion(seccion + 1)}>
              {seccion < SECCIONES.length - 1 ? `${SECCIONES[seccion + 1].titulo} →` : 'Fin'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PaginaWebViaje;

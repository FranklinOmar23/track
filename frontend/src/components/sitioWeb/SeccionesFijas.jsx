import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  fetchSitioGeneral, guardarSitioGeneral, fetchSitioNosotros, guardarSitioNosotros, deshacerAccion,
} from '../../utils/api';
import { avisarError, avisarExito } from '../../utils/avisos';
import { EsqueletoFilas } from '../common/Esqueleto';
import { Campo, Interruptor, FotoUnica, BarraGuardar } from './campos';

/** Carga, edición, guardado y deshacer de una sección de una sola ficha. */
const useFicha = (cargar, guardar) => {
  const [original, setOriginal] = useState(null);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [logId, setLogId] = useState(null);

  const leer = useCallback(() => cargar().then((d) => { setOriginal(d); setForm(d); }).catch((e) => avisarError(e.message)), [cargar]);
  useEffect(() => { leer(); }, [leer]);

  const onGuardar = async () => {
    setGuardando(true);
    try {
      const r = await guardar(form);
      setOriginal(r); setForm(r); setLogId(r.logId || null);
      avisarExito(r.logId ? 'Guardado · ya se ve en la página' : 'Sin cambios');
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };
  const onDeshacer = async () => {
    setGuardando(true);
    try {
      await deshacerAccion(logId);
      setLogId(null);
      await leer();
      avisarExito('Cambio deshecho');
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };
  const cambiado = JSON.stringify(form) !== JSON.stringify(original);
  return { form, setForm, guardando, logId, onGuardar, onDeshacer, cambiado };
};

// ── Datos generales ──

const REDES = [
  ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['x', 'X (Twitter)'],
];

export const SeccionGeneral = () => {
  const f = useFicha(fetchSitioGeneral, guardarSitioGeneral);
  if (!f.form) return <div className="tarjeta p-5"><EsqueletoFilas filas={6} columnas={2} /></div>;
  const g = f.form;
  const set = (campo, valor) => f.setForm({ ...g, [campo]: valor });
  const setEn = (grupo, campo, valor) => f.setForm({ ...g, [grupo]: { ...g[grupo], [campo]: valor } });
  const input = (campo, label, props = {}) => (
    <Campo label={label} htmlFor={`g-${campo}`}>
      <input id={`g-${campo}`} className="input-dark" value={g[campo] || ''} onChange={(e) => set(campo, e.target.value)} {...props} />
    </Campo>
  );

  return (
    <div className="space-y-5">
      <div className="tarjeta p-5 space-y-4">
        <h2 className="font-semibold text-slate-900">Contacto</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {input('nombre', 'Nombre de la agencia', { maxLength: 120, placeholder: 'Sadoj Tours' })}
          {input('eslogan', 'Eslogan', { maxLength: 200 })}
          {input('whatsapp', 'WhatsApp', { maxLength: 40, placeholder: '809-000-0000' })}
          {input('telefono', 'Teléfono', { maxLength: 40 })}
          {input('correo', 'Correo', { maxLength: 150, type: 'email' })}
          {input('horario', 'Horario', { maxLength: 200, placeholder: 'Lun a Vie 9:00 a 6:00 · Sáb 9:00 a 1:00' })}
        </div>
        {input('direccion', 'Dirección', { maxLength: 300 })}
        {input('mapaUrl', 'Enlace del mapa (Google Maps)', { maxLength: 500, placeholder: 'https://maps.google.com/…' })}
      </div>

      <div className="tarjeta p-5 space-y-4">
        <h2 className="font-semibold text-slate-900">Redes sociales</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {REDES.map(([id, label]) => (
            <Campo key={id} label={label} htmlFor={`r-${id}`}>
              <input id={`r-${id}`} className="input-dark" value={g.redes?.[id] || ''} placeholder="https://…"
                onChange={(e) => setEn('redes', id, e.target.value)} />
            </Campo>
          ))}
        </div>
      </div>

      <div className="tarjeta p-5 space-y-4">
        <h2 className="font-semibold text-slate-900">Portada del inicio</h2>
        <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-4">
          <div className="space-y-4">
            <Campo label="Título" htmlFor="i-titulo" contador={[g.inicio.titulo.length, 150]}>
              <input id="i-titulo" className="input-dark" value={g.inicio.titulo} maxLength={150} onChange={(e) => setEn('inicio', 'titulo', e.target.value)} />
            </Campo>
            <Campo label="Subtítulo" htmlFor="i-sub" contador={[g.inicio.subtitulo.length, 300]}>
              <textarea id="i-sub" rows={2} className="input-dark !h-auto py-2.5" value={g.inicio.subtitulo} maxLength={300}
                onChange={(e) => setEn('inicio', 'subtitulo', e.target.value)} />
            </Campo>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Campo label="Texto del botón" htmlFor="i-btn">
                <input id="i-btn" className="input-dark" value={g.inicio.botonTexto} maxLength={40} placeholder="Ver viajes"
                  onChange={(e) => setEn('inicio', 'botonTexto', e.target.value)} />
              </Campo>
              <Campo label="El botón lleva a" htmlFor="i-enl">
                <input id="i-enl" className="input-dark" value={g.inicio.botonEnlace} maxLength={300} placeholder="/viajes"
                  onChange={(e) => setEn('inicio', 'botonEnlace', e.target.value)} />
              </Campo>
            </div>
          </div>
          <Campo label="Foto de portada">
            <FotoUnica url={g.inicio.imagen} onChange={(u) => setEn('inicio', 'imagen', u)} alto="h-44" />
          </Campo>
        </div>
      </div>

      <div className="tarjeta p-5 space-y-4">
        <h2 className="font-semibold text-slate-900">Aviso en la página</h2>
        <Interruptor valor={g.aviso.activo} onChange={(v) => setEn('aviso', 'activo', v)}
          label="Mostrar aviso" ayuda="Una franja arriba de la página. Ej: «Oficina cerrada el 24 y 25 de diciembre»." />
        <Campo label="Texto del aviso" htmlFor="a-texto" contador={[g.aviso.texto.length, 300]}>
          <input id="a-texto" className="input-dark" value={g.aviso.texto} maxLength={300} onChange={(e) => setEn('aviso', 'texto', e.target.value)} />
        </Campo>
        <BarraGuardar {...f} nota="Los cambios salen en la página al guardar." />
      </div>
    </div>
  );
};

// ── Nosotros ──

export const SeccionNosotros = () => {
  const f = useFicha(fetchSitioNosotros, guardarSitioNosotros);
  if (!f.form) return <div className="tarjeta p-5"><EsqueletoFilas filas={6} columnas={2} /></div>;
  const n = f.form;
  const set = (campo, valor) => f.setForm({ ...n, [campo]: valor });
  const setItem = (lista, i, campo, valor) => set(lista, n[lista].map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));
  const quitar = (lista, i) => set(lista, n[lista].filter((_, j) => j !== i));

  return (
    <div className="space-y-5">
      <div className="tarjeta p-5 space-y-4">
        <h2 className="font-semibold text-slate-900">Nuestra historia</h2>
        <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-4">
          <div className="space-y-4">
            <Campo label="Título" htmlFor="n-titulo">
              <input id="n-titulo" className="input-dark" value={n.historiaTitulo} maxLength={255} onChange={(e) => set('historiaTitulo', e.target.value)} />
            </Campo>
            <Campo label="Primer párrafo" htmlFor="n-p1">
              <textarea id="n-p1" rows={4} className="input-dark !h-auto py-2.5 leading-relaxed" value={n.historiaParrafo1} maxLength={5000}
                onChange={(e) => set('historiaParrafo1', e.target.value)} />
            </Campo>
            <Campo label="Segundo párrafo" htmlFor="n-p2">
              <textarea id="n-p2" rows={4} className="input-dark !h-auto py-2.5 leading-relaxed" value={n.historiaParrafo2} maxLength={5000}
                onChange={(e) => set('historiaParrafo2', e.target.value)} />
            </Campo>
          </div>
          <Campo label="Foto">
            <FotoUnica url={n.foto} onChange={(u) => set('foto', u)} alto="h-56" />
          </Campo>
        </div>
      </div>

      <div className="tarjeta p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Cifras <span className="text-xs font-normal text-slate-500">(hasta 8)</span></h2>
          <button type="button" className="btn btn-borde btn-sm" disabled={n.stats.length >= 8}
            onClick={() => set('stats', [...n.stats, { valor: '', etiqueta: '' }])}><Plus className="h-4 w-4" /> Agregar</button>
        </div>
        {n.stats.length === 0 && <p className="text-sm text-slate-500">Ej: «+5,000» viajeros felices, «10» años de experiencia.</p>}
        {n.stats.map((s, i) => (
          <div key={i} className="grid grid-cols-[120px_1fr_auto] gap-2">
            <input className="input-dark" value={s.valor} maxLength={20} placeholder="+5,000" aria-label="Valor" onChange={(e) => setItem('stats', i, 'valor', e.target.value)} />
            <input className="input-dark" value={s.etiqueta} maxLength={60} placeholder="viajeros felices" aria-label="Etiqueta" onChange={(e) => setItem('stats', i, 'etiqueta', e.target.value)} />
            <button type="button" className="btn btn-borde btn-sm !text-red-700" onClick={() => quitar('stats', i)} aria-label="Quitar"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>

      <div className="tarjeta p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Equipo</h2>
          <button type="button" className="btn btn-borde btn-sm" disabled={n.equipo.length >= 30}
            onClick={() => set('equipo', [...n.equipo, { nombre: '', cargo: '', bio: '', foto: null }])}><Plus className="h-4 w-4" /> Agregar persona</button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {n.equipo.map((p, i) => (
            <div key={i} className="rounded-xl border border-slate-200 p-3 grid grid-cols-[96px_1fr] gap-3">
              <FotoUnica url={p.foto} onChange={(u) => setItem('equipo', i, 'foto', u)} alto="h-24" texto="Foto" />
              <div className="space-y-2">
                <input className="input-dark !h-9" value={p.nombre} maxLength={100} placeholder="Nombre" aria-label="Nombre" onChange={(e) => setItem('equipo', i, 'nombre', e.target.value)} />
                <input className="input-dark !h-9" value={p.cargo} maxLength={100} placeholder="Cargo" aria-label="Cargo" onChange={(e) => setItem('equipo', i, 'cargo', e.target.value)} />
                <textarea className="input-dark !h-auto py-2 text-sm" rows={2} value={p.bio} maxLength={500} placeholder="Una línea sobre la persona" aria-label="Bio"
                  onChange={(e) => setItem('equipo', i, 'bio', e.target.value)} />
                <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => quitar('equipo', i)}>Quitar</button>
              </div>
            </div>
          ))}
        </div>
        <BarraGuardar {...f} nota="Los cambios salen en la página al guardar." />
      </div>
    </div>
  );
};

import { useRef, useState } from 'react';
import {
  ImagePlus, Trash2, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Plus, X, Star, Loader2, CircleAlert,
} from 'lucide-react';
import InputMonto from '../common/InputMonto';
import { formatCurrency } from '../../utils/formatters';
import { subirFotoViaje } from '../../utils/api';
import { prepararComprobante } from '../../utils/comprobantes';
import { avisarError } from '../../utils/avisos';

const MAX_FOTO = 10 * 1024 * 1024;
const CATEGORIAS = ['Nacional', 'Internacional'];
const ETIQUETAS = ['Todo incluido', 'Últimos cupos', 'Nuevo', 'Más vendido', 'Oferta'];

const Campo = ({ label, htmlFor, contador, children, ayuda }) => (
  <div>
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <label className="text-xs font-semibold text-slate-700" htmlFor={htmlFor}>{label}</label>
      {contador && <span className={`text-xs tabular-nums ${contador[0] > contador[1] ? 'text-red-600' : 'text-slate-400'}`}>{contador[0]} / {contador[1]}</span>}
    </div>
    {children}
    {ayuda && <p className="text-xs text-slate-500 mt-1">{ayuda}</p>}
  </div>
);

// ── Contenido ──
export const SeccionContenido = ({ form, cambiar, lectura }) => {
  const c = form.contenido;
  const set = (campo, valor) => cambiar('contenido', { ...c, [campo]: valor });
  const categorias = c.categoria && !CATEGORIAS.includes(c.categoria) ? [...CATEGORIAS, c.categoria] : CATEGORIAS;
  return (
    <div className="space-y-4">
      <Campo label="Resumen corto" htmlFor="pw-resumen" contador={[c.resumenCorto.length, 140]}>
        <input id="pw-resumen" className="input-dark" value={c.resumenCorto} maxLength={140} disabled={lectura}
          onChange={(e) => set('resumenCorto', e.target.value)} placeholder="Ej: 4 días y 3 noches todo incluido frente a la playa" />
      </Campo>
      <Campo label="Descripción larga" htmlFor="pw-desc">
        <textarea id="pw-desc" className="input-dark !h-auto min-h-[110px] py-2.5 leading-relaxed" rows={5} value={c.descripcionLarga}
          maxLength={5000} disabled={lectura} onChange={(e) => set('descripcionLarga', e.target.value)} />
      </Campo>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Campo label="Destino" htmlFor="pw-destino">
          <input id="pw-destino" className="input-dark" value={c.destino} maxLength={255} disabled={lectura}
            onChange={(e) => set('destino', e.target.value)} placeholder="Ej: Bayahíbe, La Romana" />
        </Campo>
        <Campo label="Categoría" htmlFor="pw-cat">
          <select id="pw-cat" className="input-dark" value={c.categoria} disabled={lectura} onChange={(e) => set('categoria', e.target.value)}>
            <option value="">Elige…</option>
            {categorias.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </Campo>
        <Campo label="Etiqueta" htmlFor="pw-etq">
          <input id="pw-etq" className="input-dark" list="pw-etiquetas" value={c.etiqueta} maxLength={255} disabled={lectura}
            onChange={(e) => set('etiqueta', e.target.value)} placeholder="Ej: Últimos cupos" />
          <datalist id="pw-etiquetas">{ETIQUETAS.map((x) => <option key={x} value={x} />)}</datalist>
        </Campo>
      </div>
    </div>
  );
};

// ── Fotos ──
const leerArchivosArrastrados = (e) => [...(e.dataTransfer?.files || [])];

export const SeccionFotos = ({ form, cambiar, lectura, viajeId }) => {
  const entrada = useRef(null);
  const [subiendo, setSubiendo] = useState(0);
  const [encima, setEncima] = useState(false);
  const { portada, galeria } = form.fotos;
  const setFotos = (f) => cambiar('fotos', f);

  const subir = async (archivos) => {
    const imagenes = archivos.filter((a) => a.type.startsWith('image/'));
    if (imagenes.length < archivos.length) avisarError('Solo se aceptan fotos (JPG, PNG o WEBP).');
    setSubiendo((n) => n + imagenes.length);
    let actual = { portada, galeria: [...galeria] };
    for (const archivo of imagenes) {
      try {
        if (archivo.size > MAX_FOTO) throw new Error('supera 10 MB');
        const p = await prepararComprobante(archivo);
        if (p.vista) URL.revokeObjectURL(p.vista);
        const { url } = await subirFotoViaje(viajeId, { nombre: p.nombre, mime: p.mime === 'image/gif' ? 'image/jpeg' : p.mime, datos: p.datos });
        // La primera foto sin portada pasa a ser la portada
        actual = actual.portada ? { ...actual, galeria: [...actual.galeria, url] } : { ...actual, portada: url };
        setFotos(actual);
      } catch (e) {
        avisarError(`No se pudo subir ${archivo.name} (${e.message})`);
      } finally {
        setSubiendo((n) => n - 1);
      }
    }
  };

  const mover = (i, delta) => {
    const g = [...galeria];
    const j = i + delta;
    if (j < 0 || j >= g.length) return;
    [g[i], g[j]] = [g[j], g[i]];
    setFotos({ portada, galeria: g });
  };
  const hacerPortada = (i) => {
    const g = [...galeria];
    const [nueva] = g.splice(i, 1);
    setFotos({ portada: nueva, galeria: portada ? [portada, ...g] : g });
  };
  const quitarPortada = () => {
    const [siguiente, ...resto] = galeria;
    setFotos({ portada: siguiente || null, galeria: resto });
  };

  return (
    <div className="space-y-5">
      {!lectura && (
        <div
          onDragOver={(e) => { e.preventDefault(); setEncima(true); }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => { e.preventDefault(); setEncima(false); subir(leerArchivosArrastrados(e)); }}
          className={`rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${encima ? 'border-teal-600 bg-teal-50/50' : 'border-slate-300 bg-slate-50/60'}`}>
          <ImagePlus className="h-6 w-6 mx-auto text-slate-500" />
          <p className="mt-2 font-semibold text-slate-900">Arrastra aquí las fotos del viaje</p>
          <p className="text-xs text-slate-500 mt-1">JPG o PNG, hasta 10 MB cada una. Puedes subir varias a la vez.</p>
          <button type="button" onClick={() => entrada.current?.click()} disabled={subiendo > 0}
            className="btn-modal-primary mt-3 mx-auto">
            {subiendo > 0 ? <><Loader2 className="h-4 w-4 animate-spin" /> Subiendo {subiendo}…</> : 'Elegir fotos'}
          </button>
          <input ref={entrada} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden"
            onChange={(e) => { subir([...e.target.files]); e.target.value = ''; }} />
        </div>
      )}

      <div>
        <p className="text-xs font-semibold text-slate-700 mb-2">Portada</p>
        {portada ? (
          <div className="relative w-full max-w-md aspect-[16/9] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
            <img src={portada} alt="Portada del viaje" className="w-full h-full object-cover" />
            {!lectura && (
              <button type="button" onClick={quitarPortada} aria-label="Quitar portada"
                className="absolute top-2 right-2 h-8 w-8 rounded-lg bg-white/90 text-red-700 flex items-center justify-center hover:bg-white">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <p className="text-sm text-orange-700">Sin portada, el viaje no se puede publicar.</p>
        )}
      </div>

      <div>
        <p className="text-xs font-semibold text-slate-700 mb-2">Galería <span className="font-normal text-slate-400">({galeria.length})</span></p>
        {galeria.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no hay fotos en la galería.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {galeria.map((url, i) => (
              <div key={url} className="group relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                <img src={url} alt={`Foto ${i + 1}`} className="w-full h-full object-cover" loading="lazy" />
                {!lectura && (
                  <div className="absolute inset-x-0 bottom-0 flex justify-between gap-1 p-1.5 bg-gradient-to-t from-black/60 to-transparent opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="flex gap-1">
                      <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Mover a la izquierda"
                        className="h-7 w-7 rounded-md bg-white/90 flex items-center justify-center disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                      <button type="button" onClick={() => mover(i, 1)} disabled={i === galeria.length - 1} aria-label="Mover a la derecha"
                        className="h-7 w-7 rounded-md bg-white/90 flex items-center justify-center disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
                    </span>
                    <span className="flex gap-1">
                      <button type="button" onClick={() => hacerPortada(i)} aria-label="Usar como portada" title="Usar como portada"
                        className="h-7 w-7 rounded-md bg-white/90 text-amber-600 flex items-center justify-center"><Star className="h-4 w-4" /></button>
                      <button type="button" onClick={() => setFotos({ portada, galeria: galeria.filter((_, j) => j !== i) })} aria-label="Quitar foto"
                        className="h-7 w-7 rounded-md bg-white/90 text-red-700 flex items-center justify-center"><Trash2 className="h-4 w-4" /></button>
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ── Itinerario ──
export const SeccionItinerario = ({ form, cambiar, lectura }) => {
  const dias = form.itinerario;
  const set = (lista) => cambiar('itinerario', lista);
  const mover = (i, delta) => {
    const l = [...dias];
    [l[i], l[i + delta]] = [l[i + delta], l[i]];
    set(l);
  };
  return (
    <div className="space-y-3">
      {dias.length === 0 && <p className="text-sm text-slate-500">Agrega lo que se hace cada día.</p>}
      {dias.map((d, i) => (
        <div key={i} className="rounded-xl border border-slate-200 p-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-teal-800 bg-teal-50 rounded-md px-2 py-1 shrink-0">Día {i + 1}</span>
            <input className="input-dark !h-9 flex-1" value={d.titulo} maxLength={150} disabled={lectura} aria-label={`Título del día ${i + 1}`}
              onChange={(e) => set(dias.map((x, j) => (j === i ? { ...x, titulo: e.target.value } : x)))} placeholder="Ej: Salida y llegada al hotel" />
            {!lectura && (
              <span className="flex shrink-0">
                <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronUp className="h-4 w-4" /></button>
                <button type="button" onClick={() => mover(i, 1)} disabled={i === dias.length - 1} aria-label="Bajar"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronDown className="h-4 w-4" /></button>
                <button type="button" onClick={() => set(dias.filter((_, j) => j !== i))} aria-label="Quitar día"
                  className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
              </span>
            )}
          </div>
          <textarea className="input-dark !h-auto mt-2 py-2" rows={2} value={d.descripcion} maxLength={2000} disabled={lectura}
            aria-label={`Descripción del día ${i + 1}`} placeholder="Qué incluye ese día"
            onChange={(e) => set(dias.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))} />
        </div>
      ))}
      {!lectura && (
        <button type="button" className="btn btn-borde" onClick={() => set([...dias, { titulo: '', descripcion: '' }])}>
          <Plus className="h-4 w-4" /> Agregar día
        </button>
      )}
    </div>
  );
};

// ── Incluye y amenidades ──
const ListaEditable = ({ titulo, items, onCambiar, lectura, placeholder }) => {
  const [nuevo, setNuevo] = useState('');
  const agregar = () => {
    const t = nuevo.trim();
    if (!t) return;
    if (!items.some((x) => x.toLowerCase() === t.toLowerCase())) onCambiar([...items, t]);
    setNuevo('');
  };
  return (
    <div>
      <p className="text-xs font-semibold text-slate-700 mb-2">{titulo} <span className="font-normal text-slate-400">({items.length})</span></p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((x, i) => (
          <span key={x} className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-800 text-sm pl-3 pr-1.5 py-1">
            {x}
            {!lectura && (
              <button type="button" onClick={() => onCambiar(items.filter((_, j) => j !== i))} aria-label={`Quitar ${x}`}
                className="p-0.5 rounded-full text-slate-400 hover:text-red-600 hover:bg-white"><X className="h-3.5 w-3.5" /></button>
            )}
          </span>
        ))}
        {items.length === 0 && <span className="text-sm text-slate-400">Nada todavía.</span>}
      </div>
      {!lectura && (
        <div className="flex gap-2 mt-2">
          <input className="input-dark !h-9 flex-1" value={nuevo} maxLength={150} placeholder={placeholder} aria-label={`Agregar a ${titulo}`}
            onChange={(e) => setNuevo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } }} />
          <button type="button" className="btn btn-borde btn-sm" onClick={agregar} disabled={!nuevo.trim()}><Plus className="h-4 w-4" /> Agregar</button>
        </div>
      )}
    </div>
  );
};

export const SeccionIncluye = ({ form, cambiar, lectura }) => (
  <div className="space-y-6">
    <ListaEditable titulo="Incluye" items={form.incluye} onCambiar={(l) => cambiar('incluye', l)} lectura={lectura}
      placeholder="Ej: Transporte en autobús desde Santo Domingo" />
    <ListaEditable titulo="No incluye" items={form.noIncluye} onCambiar={(l) => cambiar('noIncluye', l)} lectura={lectura}
      placeholder="Ej: Propinas" />
    <ListaEditable titulo="Amenidades" items={form.amenidades} onCambiar={(l) => cambiar('amenidades', l)} lectura={lectura}
      placeholder="Ej: Piscina, wifi, gimnasio" />
  </div>
);

// ── Tarifas ──
export const SeccionTarifas = ({ form, cambiar, lectura, divisa }) => {
  const set = (i, campo, valor) => cambiar('tarifas', form.tarifas.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));
  return (
    <div className="space-y-2">
      {form.tarifas.map((t, i) => (
        <div key={t.tipoHabitacion} className={`rounded-xl border px-3 py-3 ${t.activa ? 'border-slate-200' : 'border-slate-100 bg-slate-50/60'}`}>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 cursor-pointer">
            <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={t.activa} disabled={lectura} onChange={(e) => set(i, 'activa', e.target.checked)} />
            {t.tipoHabitacion}
            {t.activa && Number(t.precioAdulto) > 0 && (
              <span className="ml-auto text-xs font-normal text-slate-500">
                {t.maxAdultos} adulto{t.maxAdultos === '1' ? '' : 's'}: {formatCurrency(Number(t.precioAdulto) * Number(t.maxAdultos || 1), divisa)}
              </span>
            )}
          </label>
          {t.activa && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Por adulto</label>
                <InputMonto divisa={divisa} value={t.precioAdulto} disabled={lectura} onChange={(v) => set(i, 'precioAdulto', v)} aria-label={`Precio adulto ${t.tipoHabitacion}`} />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Por niño</label>
                <InputMonto divisa={divisa} value={t.precioNino} disabled={lectura} onChange={(v) => set(i, 'precioNino', v)} aria-label={`Precio niño ${t.tipoHabitacion}`} />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Máx. adultos</label>
                <input type="number" min="1" max="6" className="input-dark !h-9" value={t.maxAdultos} disabled={lectura}
                  onChange={(e) => set(i, 'maxAdultos', e.target.value)} aria-label={`Máximo de adultos ${t.tipoHabitacion}`} />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Máx. niños</label>
                <input type="number" min="0" max="6" className="input-dark !h-9" value={t.maxNinos} disabled={lectura}
                  onChange={(e) => set(i, 'maxNinos', e.target.value)} aria-label={`Máximo de niños ${t.tipoHabitacion}`} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

// ── Cupos y plan de pago ──
export const SeccionCupos = ({ form, cambiar, lectura, divisa, disponibilidad, pendientes, publicado }) => {
  const p = form.planPago;
  const usados = disponibilidad?.usados || 0;
  const cupo = Number(form.cupo) || 0;
  const pctVendidos = cupo > 0 ? Math.min(100, (usados / cupo) * 100) : 0;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Campo label="Cupos para la web" htmlFor="pw-cupo" ayuda="Personas que se pueden reservar por la página.">
          <input id="pw-cupo" type="number" min="0" className="input-dark" value={form.cupo} disabled={lectura}
            onChange={(e) => cambiar('cupo', e.target.value)} placeholder="Ej: 15" />
        </Campo>
        <Campo label="Reservas hasta (opcional)" htmlFor="pw-hasta" ayuda="Último día en que la página acepta reservas.">
          <input id="pw-hasta" type="date" className="input-dark" value={form.reservasHasta} disabled={lectura}
            onChange={(e) => cambiar('reservasHasta', e.target.value)} />
        </Campo>
      </div>

      {cupo > 0 && (
        <div>
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <span className="block h-full bg-teal-700" style={{ width: `${pctVendidos}%` }} />
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            {usados} de {cupo} cupos vendidos o apartados · {Math.max(0, cupo - usados)} libres
            {pendientes > 0 ? ` · ${pendientes} reserva${pendientes > 1 ? 's' : ''} pendiente${pendientes > 1 ? 's' : ''}` : ''}
          </p>
          {usados >= cupo && publicado && (
            <p className="mt-2 flex items-start gap-2 text-sm text-orange-900 bg-orange-50 border border-orange-200 rounded-xl px-3 py-2">
              <CircleAlert className="h-4 w-4 mt-0.5 shrink-0" />
              <span><strong>Sin cupos web.</strong> Los {cupo} cupos están vendidos o apartados. La página muestra “Agotado”. Sube el cupo para seguir recibiendo reservas.</span>
            </p>
          )}
        </div>
      )}

      <div className="pt-1">
        <p className="text-sm font-semibold text-slate-900 mb-2">Plan de pago</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Campo label="Inicial para reservar" htmlFor="pw-inicial">
            <InputMonto id="pw-inicial" divisa={divisa} value={p.inicial} disabled={lectura}
              onChange={(v) => cambiar('planPago', { ...p, inicial: v })} />
          </Campo>
          <Campo label="Fecha límite para saldar" htmlFor="pw-limite">
            <input id="pw-limite" type="date" className="input-dark" value={p.fechaLimite} disabled={lectura}
              onChange={(e) => cambiar('planPago', { ...p, fechaLimite: e.target.value })} />
          </Campo>
        </div>
        <div className="mt-3">
          <Campo label="Cómo se paga" htmlFor="pw-plan" ayuda="Ej: cuotas mensuales por transferencia, se avisa por WhatsApp de cada pago.">
            <textarea id="pw-plan" className="input-dark !h-auto py-2" rows={3} value={p.descripcion} maxLength={1000} disabled={lectura}
              onChange={(e) => cambiar('planPago', { ...p, descripcion: e.target.value })} />
          </Campo>
        </div>
      </div>
    </div>
  );
};

// ── SEO ──
export const SeccionSeo = ({ form, cambiar, lectura, nombreViaje, urlPublica }) => {
  const s = form.seo;
  const titulo = s.titulo || nombreViaje;
  const descripcion = s.descripcion || form.contenido.resumenCorto;
  return (
    <div className="space-y-4">
      <Campo label="Título" htmlFor="pw-seo-t" contador={[s.titulo.length, 70]}>
        <input id="pw-seo-t" className="input-dark" value={s.titulo} maxLength={70} disabled={lectura} placeholder={nombreViaje}
          onChange={(e) => cambiar('seo', { ...s, titulo: e.target.value })} />
      </Campo>
      <Campo label="Descripción" htmlFor="pw-seo-d" contador={[s.descripcion.length, 170]}>
        <textarea id="pw-seo-d" className="input-dark !h-auto py-2" rows={3} value={s.descripcion} maxLength={170} disabled={lectura}
          placeholder={form.contenido.resumenCorto || 'Se usará el resumen corto'}
          onChange={(e) => cambiar('seo', { ...s, descripcion: e.target.value })} />
      </Campo>
      <div className="rounded-xl border border-slate-200 p-4">
        <p className="text-[11px] font-semibold tracking-wide text-slate-400 mb-2">ASÍ SE VERÁ EN GOOGLE</p>
        <p className="text-xs text-emerald-800 truncate">{urlPublica}</p>
        <p className="text-[17px] text-blue-800 truncate">{titulo}</p>
        <p className="text-sm text-slate-600 line-clamp-2">{descripcion || 'Sin descripción.'}</p>
      </div>
    </div>
  );
};

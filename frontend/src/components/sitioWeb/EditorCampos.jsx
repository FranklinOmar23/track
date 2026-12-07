import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, X } from 'lucide-react';
import { useHabitacionesContext } from '../../Context/HabitacionesContext';
import { Campo, Interruptor } from './campos';
import { subirFotos } from './subirFotos';

const TIPO_ORDEN = 'application/x-sadoj-foto'; // arrastre interno para reordenar (no es un archivo)
const sonImagenes = (lista) => [...(lista || [])].filter((f) => f.type?.startsWith('image/'));
const escribiendo = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['file', 'checkbox', 'radio', 'button'].includes(el.type)) || el.isContentEditable);

/**
 * Varias fotos: subir (botón, arrastrar y soltar, o pegar con Ctrl+V), describir, ordenar (flechas o arrastrando) y quitar.
 * La primera es la portada.
 */
const CampoFotos = ({ valor = [], onChange, uso = 'galeria' }) => {
  const entrada = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const [encima, setEncima] = useState(false);
  const [arrastrando, setArrastrando] = useState(null);
  const [aviso, setAviso] = useState('');
  // Lista vigente para las subidas que terminan después de otro cambio (ej. pegar dos veces seguidas)
  const actual = useRef(valor);
  useEffect(() => { actual.current = valor; }, [valor]);

  const subir = async (archivos) => {
    const fotos = sonImagenes(archivos);
    if (!fotos.length) { setAviso('Solo se aceptan imágenes (JPG, PNG o WEBP).'); return; }
    setAviso('');
    setSubiendo(true);
    const urls = await subirFotos(fotos, uso);
    setSubiendo(false);
    onChange([...actual.current, ...urls.map((url) => ({ url, descripcion: '' }))]);
  };

  const agregar = (e) => {
    const archivos = [...(e.target.files || [])];
    e.target.value = '';
    if (archivos.length) subir(archivos);
  };

  // Pegar con Ctrl+V mientras el editor está abierto (si no se está escribiendo en un campo de texto)
  useEffect(() => {
    const pegar = (e) => {
      const fotos = sonImagenes(e.clipboardData?.files);
      if (!fotos.length || escribiendo(document.activeElement)) return;
      e.preventDefault();
      subir(fotos);
    };
    document.addEventListener('paste', pegar);
    return () => document.removeEventListener('paste', pegar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uso]);

  const mover = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= valor.length) return;
    const n = [...valor];
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };

  const reordenar = (desde, hasta) => {
    if (desde === hasta || desde === null) return;
    const n = [...valor];
    const [f] = n.splice(desde, 1);
    n.splice(hasta, 0, f);
    onChange(n);
  };

  const esArchivo = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const soltar = (e) => {
    e.preventDefault();
    setEncima(false);
    if (esArchivo(e)) { subir(e.dataTransfer.files); return; }
    // Imagen arrastrada desde otra página: el navegador no deja leerla, hay que descargarla primero
    if ([...(e.dataTransfer?.types || [])].some((t) => t === 'text/uri-list' || t === 'text/html')) {
      setAviso('Esa imagen viene de otra página: descárgala o cópiala (clic derecho → Copiar imagen) y pégala aquí con Ctrl+V.');
    }
  };

  return (
    <div
      className={`space-y-2 rounded-xl p-2 -m-2 transition-colors ${encima ? 'bg-teal-50 ring-2 ring-teal-500 ring-dashed' : ''}`}
      onDragOver={(e) => { if (!arrastrando) { e.preventDefault(); setEncima(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEncima(false); }}
      onDrop={(e) => { if (!arrastrando) soltar(e); }}
    >
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {valor.map((f, i) => (
          <div key={f.url}
            onDragOver={(e) => { if (arrastrando !== null) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
            onDrop={(e) => { if (arrastrando !== null) { e.preventDefault(); e.stopPropagation(); reordenar(arrastrando, i); setArrastrando(null); } }}
            className={`rounded-lg border border-slate-200 overflow-hidden transition-opacity ${arrastrando === i ? 'opacity-40' : ''}`}>
            <div className="relative h-24 bg-slate-100 cursor-grab active:cursor-grabbing" title="Arrastra para cambiar el orden"
              draggable
              onDragStart={(e) => { setArrastrando(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(TIPO_ORDEN, String(i)); }}
              onDragEnd={() => setArrastrando(null)}>
              <img src={f.url} alt="" className="w-full h-full object-cover" loading="lazy" />
              {i === 0 && <span className="absolute top-1 left-1 text-[10px] font-semibold bg-black/60 text-white rounded px-1.5 py-0.5">Portada</span>}
              <button type="button" onClick={() => onChange(valor.filter((_, j) => j !== i))} aria-label="Quitar foto"
                className="absolute top-1 right-1 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center"><X className="h-3.5 w-3.5" /></button>
              <div className="absolute bottom-1 left-1 flex gap-1">
                <button type="button" onClick={() => mover(i, -1)} aria-label="Mover antes" className="h-6 w-6 rounded bg-black/50 text-white flex items-center justify-center"><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => mover(i, 1)} aria-label="Mover después" className="h-6 w-6 rounded bg-black/50 text-white flex items-center justify-center"><ChevronRight className="h-3.5 w-3.5" /></button>
              </div>
            </div>
            <input className="w-full px-2 py-1.5 text-xs border-0 border-t border-slate-200 bg-transparent" value={f.descripcion} maxLength={200}
              placeholder="Descripción" aria-label="Descripción de la foto"
              onChange={(e) => onChange(valor.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))} />
          </div>
        ))}
        <button type="button" onClick={() => entrada.current?.click()} disabled={subiendo}
          className={`h-[124px] rounded-lg border border-dashed flex flex-col items-center justify-center gap-1 px-2 text-center text-sm hover:text-slate-800 ${
            encima ? 'border-teal-500 bg-white text-teal-700' : 'border-slate-300 bg-slate-50 text-slate-500'}`}>
          {subiendo ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
          <span>{subiendo ? 'Subiendo…' : encima ? 'Suelta las fotos aquí' : 'Agregar fotos'}</span>
          {!subiendo && !encima && <span className="text-[11px] leading-tight text-slate-400">o arrástralas aquí · Ctrl+V para pegar</span>}
        </button>
      </div>
      {aviso && <p className="text-xs text-amber-700">{aviso}</p>}
      <input ref={entrada} type="file" accept="image/*" multiple className="hidden" onChange={agregar} />
    </div>
  );
};

/**
 * Un campo del editor según su tipo:
 * text (por defecto) | textarea | markdown | numero | fecha | viaje | bool | fotos | select (opciones [[valor, label]]) | lineas (lista, una por línea)
 */
const CampoEditor = ({ c, valor, set }) => {
  const { state } = useHabitacionesContext();
  const id = `ed-${c.id}`;
  if (c.tipo === 'bool') return <Interruptor valor={valor} onChange={set} label={c.label} ayuda={c.ayuda} />;
  if (c.tipo === 'fotos') return <Campo label={c.label} ayuda={c.ayuda}><CampoFotos valor={valor} onChange={set} uso={c.uso} /></Campo>;
  let control;
  if (c.tipo === 'select') {
    control = (
      <select id={id} className="input-dark" value={valor ?? ''} onChange={(e) => set(e.target.value)}>
        {!valor && <option value="">Elige…</option>}
        {c.opciones.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
    );
  } else if (c.tipo === 'lineas') {
    // Se guardan todas las líneas mientras se escribe; el backend descarta las vacías
    control = (
      <textarea id={id} rows={5} placeholder={c.placeholder} className="input-dark !h-auto py-2.5 leading-relaxed"
        value={(valor || []).join('\n')} onChange={(e) => set(e.target.value.split('\n'))} />
    );
  } else if (c.tipo === 'textarea' || c.tipo === 'markdown') {
    control = (
      <textarea id={id} rows={c.tipo === 'markdown' ? 14 : 5} maxLength={c.max} placeholder={c.placeholder}
        className={`input-dark !h-auto py-2.5 leading-relaxed ${c.tipo === 'markdown' ? 'font-mono text-[13px]' : ''}`}
        value={valor ?? ''} onChange={(e) => set(e.target.value)} />
    );
  } else if (c.tipo === 'viaje') {
    control = (
      <select id={id} className="input-dark" value={valor ?? ''} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Ninguno</option>
        {state.viajes.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
      </select>
    );
  } else {
    control = (
      <input id={id} className="input-dark" maxLength={c.max} placeholder={c.placeholder}
        type={c.tipo === 'numero' ? 'number' : c.tipo === 'fecha' ? 'date' : 'text'}
        step={c.tipo === 'numero' ? 'any' : undefined}
        value={valor ?? ''} onChange={(e) => set(c.tipo === 'numero' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
    );
  }
  return (
    <Campo label={c.label} htmlFor={id} ayuda={c.ayuda} contador={c.max && c.contador ? [String(valor ?? '').length, c.max] : null}>
      {control}
    </Campo>
  );
};

export default CampoEditor;

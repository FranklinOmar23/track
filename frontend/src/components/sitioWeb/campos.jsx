import { useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { subirFotos } from './subirFotos';

export const Campo = ({ label, htmlFor, children, ayuda, contador }) => (
  <div>
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <label className="text-xs font-semibold text-slate-700" htmlFor={htmlFor}>{label}</label>
      {contador && <span className={`text-xs tabular-nums ${contador[0] > contador[1] ? 'text-red-600' : 'text-slate-400'}`}>{contador[0]} / {contador[1]}</span>}
    </div>
    {children}
    {ayuda && <p className="text-xs text-slate-500 mt-1">{ayuda}</p>}
  </div>
);

export const Interruptor = ({ valor, onChange, label, ayuda }) => (
  <label className="flex items-start gap-3 cursor-pointer select-none">
    <button type="button" role="switch" aria-checked={!!valor} onClick={() => onChange(!valor)}
      className={`mt-0.5 h-6 w-11 rounded-full relative transition-colors shrink-0 ${valor ? '' : 'bg-slate-300'}`}
      style={valor ? { background: 'var(--marca)' } : undefined}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${valor ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
    <span>
      <span className="block text-sm font-medium text-slate-900">{label}</span>
      {ayuda && <span className="block text-xs text-slate-500">{ayuda}</span>}
    </span>
  </label>
);

/** Una sola foto: vista previa, cambiar y quitar. */
export const FotoUnica = ({ url, onChange, uso = 'sitio', alto = 'h-40', texto = 'Subir foto' }) => {
  const entrada = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const elegir = async (e) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;
    setSubiendo(true);
    const [nueva] = await subirFotos([archivo], uso);
    setSubiendo(false);
    if (nueva) onChange(nueva);
  };
  return (
    <div className={`relative ${alto} rounded-xl border border-dashed border-slate-300 bg-slate-50 overflow-hidden`}>
      {url ? (
        <>
          <img src={url} alt="" className="w-full h-full object-cover" />
          <button type="button" onClick={() => onChange(null)} aria-label="Quitar foto"
            className="absolute top-2 right-2 h-7 w-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80">
            <X className="h-4 w-4" />
          </button>
        </>
      ) : (
        <button type="button" onClick={() => entrada.current?.click()} disabled={subiendo}
          className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
          {subiendo ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
          {subiendo ? 'Subiendo…' : texto}
        </button>
      )}
      <input ref={entrada} type="file" accept="image/*" className="hidden" onChange={elegir} />
    </div>
  );
};

/** Barra de guardar al pie de cada sección. */
export const BarraGuardar = ({ cambiado, guardando, onGuardar, onDeshacer, logId, nota }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
    <span className="text-xs text-slate-500">{nota}</span>
    <div className="flex gap-2">
      {logId && onDeshacer && (
        <button type="button" className="btn btn-borde" onClick={onDeshacer} disabled={guardando}>Deshacer</button>
      )}
      <button type="button" className="btn-modal-primary" onClick={onGuardar} disabled={!cambiado || guardando}>
        {guardando ? 'Guardando…' : 'Guardar cambios'}
      </button>
    </div>
  </div>
);

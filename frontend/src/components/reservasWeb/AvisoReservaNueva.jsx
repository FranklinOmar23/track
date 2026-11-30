import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { escucharReservasNuevas } from '../../utils/enVivo';
import Portal from '../common/Portal';

const DURACION_MS = 15000;

/** Aviso arriba a la derecha cuando entra una reserva desde la página. */
const AvisoReservaNueva = () => {
  const navigate = useNavigate();
  const [reservas, setReservas] = useState([]);

  useEffect(() => escucharReservasNuevas((nuevas) => {
    setReservas((r) => [...r, ...nuevas].slice(-10));
  }), []);

  useEffect(() => {
    if (!reservas.length) return undefined;
    const t = setTimeout(() => setReservas([]), DURACION_MS);
    return () => clearTimeout(t);
  }, [reservas]);

  if (!reservas.length) return null;
  const ultima = reservas[reservas.length - 1];
  const varias = reservas.length > 1;
  const ver = () => {
    setReservas([]);
    navigate(varias ? '/reservas-web' : `/reservas-web?id=${ultima.id}`);
  };

  return (
    <Portal>
      <div role="status" aria-live="polite"
        className="fixed top-4 right-4 z-[95] w-[min(92vw,340px)] rounded-2xl bg-slate-900 text-white p-4 shadow-2xl aviso-entrada">
        <div className="flex gap-3">
          <span className="h-9 w-9 rounded-lg bg-orange-600 flex items-center justify-center shrink-0"><Bell className="h-4 w-4" /></span>
          <div className="min-w-0">
            <p className="text-sm font-semibold">{varias ? `${reservas.length} reservas web nuevas` : 'Nueva reserva web'}</p>
            <p className="text-xs text-white/70 mt-0.5">
              {varias ? reservas.map((r) => r.codigo).join(', ') : `${ultima.codigo} · ${ultima.titular}${ultima.viaje ? ` · ${ultima.viaje}` : ''}`}
            </p>
            <div className="flex gap-2 mt-3">
              <button type="button" onClick={ver} className="h-8 px-3 rounded-lg bg-white text-slate-900 text-xs font-semibold hover:bg-slate-100">
                {varias ? 'Ver bandeja' : 'Ver reserva'}
              </button>
              <button type="button" onClick={() => setReservas([])} className="h-8 px-3 rounded-lg text-xs font-semibold text-white/75 hover:text-white">
                Cerrar
              </button>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
};

export default AvisoReservaNueva;

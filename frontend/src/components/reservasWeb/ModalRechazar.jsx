import { useState } from 'react';
import { X } from 'lucide-react';
import { cambiarEstadoReserva } from '../../utils/api';
import { avisarError, avisarExito } from '../../utils/avisos';
import { enlaceWhatsapp } from '../clientes/util';
import { MOTIVOS_RECHAZO } from './estados';

/** Rechazar una reserva: libera el cupo, queda en Actividad y se puede deshacer. */
const ModalRechazar = ({ reserva, onListo, onClose }) => {
  const [motivo, setMotivo] = useState(MOTIVOS_RECHAZO[0]);
  const [otro, setOtro] = useState('');
  const [avisar, setAvisar] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const motivoFinal = motivo === 'Otro motivo' ? otro.trim() : motivo;

  const rechazar = async () => {
    setGuardando(true);
    try {
      await cambiarEstadoReserva(reserva.id, { estado: 'rechazada', motivo: motivoFinal });
      avisarExito(`Reserva ${reserva.codigo} rechazada`);
      if (avisar) {
        const nombre = reserva.titularNombre.trim().split(/\s+/)[0];
        const texto = `Hola ${nombre}, te escribimos de Sadoj Tours sobre tu reserva ${reserva.codigo}`
          + `${reserva.viaje ? ` (${reserva.viaje.nombre})` : ''}. Lamentablemente no podemos confirmarla`
          + `${motivoFinal ? `: ${motivoFinal.charAt(0).toLowerCase()}${motivoFinal.slice(1)}` : ''}. Quedamos a tu orden para otro viaje.`;
        const enlace = enlaceWhatsapp(reserva.telefono, texto);
        if (enlace) window.open(enlace, '_blank', 'noopener');
      }
      onListo();
    } catch (e) {
      avisarError(`No se pudo rechazar: ${e.message}`);
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay-dark" onClick={onClose}>
      <div className="modal-card-dark w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Rechazar {reserva.codigo}</h2>
            <p className="text-sm text-slate-500 mt-1">Se libera el cupo apartado. Esta acción queda en Actividad y se puede deshacer.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar"
            className="p-1.5 -mr-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="px-6 pb-2 space-y-3">
          <div>
            <label className="modal-section-label" htmlFor="rz-motivo">Motivo</label>
            <select id="rz-motivo" className="input-dark" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
              {MOTIVOS_RECHAZO.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          {motivo === 'Otro motivo' && (
            <input className="input-dark" value={otro} maxLength={255} autoFocus
              onChange={(e) => setOtro(e.target.value)} placeholder="Escribe el motivo" aria-label="Otro motivo" />
          )}
          <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer select-none">
            <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} />
            Avisar al cliente por WhatsApp
          </label>
        </div>
        <div className="flex justify-end gap-2 px-6 py-4">
          <button type="button" className="btn-modal-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button type="button" className="btn-modal-danger" onClick={rechazar} disabled={guardando || (motivo === 'Otro motivo' && !otro.trim())}>
            {guardando ? 'Rechazando…' : 'Rechazar reserva'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModalRechazar;

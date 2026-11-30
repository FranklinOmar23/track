import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, MessageCircle, ArrowRight, X, BedDouble, Loader2 } from 'lucide-react';
import { cambiarEstadoReserva } from '../../utils/api';
import { avisarError, avisarExito } from '../../utils/avisos';
import { confirmar } from '../../utils/confirmar';
import { formatCurrency } from '../../utils/formatters';
import { rutaViaje } from '../../utils/rutas';
import { useAuthContext } from '../../Context/AuthContext';
import { enlaceWhatsapp } from '../clientes/util';
import Comprobantes from '../common/Comprobantes';
import { ESTADO, textoHabitacion, textoVence } from './estados';
import ModalRechazar from './ModalRechazar';
import ModalConvertir from './ModalConvertir';

const Dato = ({ titulo, children }) => (
  <div className="min-w-0">
    <p className="text-xs text-slate-500">{titulo}</p>
    <p className="text-sm font-semibold text-slate-900 truncate">{children || '—'}</p>
  </div>
);

export const PildoraEstado = ({ estado }) => {
  const e = ESTADO[estado] || ESTADO.pendiente;
  return <span className={`inline-flex items-center text-xs font-semibold rounded-full border px-2.5 py-0.5 ${e.pildora}`}>{e.label}</span>;
};

/** Panel derecho de la bandeja: datos, pasajeros, comprobante y acciones de una reserva. */
const DetalleReserva = ({ reserva, cargando, onCambio, onCerrar }) => {
  const { puede } = useAuthContext();
  const [rechazando, setRechazando] = useState(false);
  const [convirtiendo, setConvirtiendo] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  if (cargando || !reserva) {
    return (
      <div className="tarjeta p-6 flex items-center justify-center min-h-[320px] text-slate-400">
        {cargando ? <Loader2 className="h-5 w-5 animate-spin" /> : <p className="text-sm">Elige una reserva para ver el detalle.</p>}
      </div>
    );
  }

  const r = reserva;
  const activa = ['pendiente', 'contactado'].includes(r.estado);
  const convertible = activa || r.estado === 'expirada';
  const viajeCerrado = r.viaje?.estado === 'cerrado';
  const puedeConvertir = convertible && !viajeCerrado && puede('editar');
  const nombre = r.titularNombre.trim().split(/\s+/)[0];
  const whatsapp = enlaceWhatsapp(r.telefono,
    `Hola ${nombre}, te escribimos de Sadoj Tours por tu reserva ${r.codigo}${r.viaje ? ` para ${r.viaje.nombre}` : ''}.`);

  const marcar = async (estado) => {
    if (estado === 'cancelada' && !(await confirmar({
      titulo: `¿Cancelar ${r.codigo}?`,
      mensaje: 'Se libera el cupo apartado. Queda en Actividad y se puede deshacer.',
      textoConfirmar: 'Cancelar reserva',
      tono: 'peligro',
    }))) return;
    setOcupado(true);
    try {
      await cambiarEstadoReserva(r.id, { estado });
      avisarExito(estado === 'contactado' ? 'Marcada como contactada' : 'Reserva cancelada');
      onCambio();
    } catch (e) {
      avisarError(e.message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="tarjeta overflow-hidden aparecer">
      <div className="p-5 border-b border-slate-100">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold tracking-wide text-slate-500 tabular-nums">{r.codigo}</p>
          <div className="flex items-center gap-1">
            <PildoraEstado estado={r.estado} />
            {onCerrar && (
              <button type="button" onClick={onCerrar} aria-label="Cerrar detalle" className="xl:hidden p-1 rounded-lg text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <h2 className="text-xl font-bold text-slate-900 mt-1">{r.titularNombre}</h2>
        <p className="text-sm text-slate-500 mt-0.5">{r.viaje?.nombre || 'Sin viaje'} · {textoHabitacion(r)}</p>
        {activa && r.minutosRestantes !== null && (
          <p className="mt-3 flex items-center gap-2 text-sm text-orange-800 bg-orange-50 rounded-lg px-3 py-2">
            <Clock className="h-4 w-4" /> Cupo apartado · {textoVence(r.minutosRestantes)}
          </p>
        )}
        {r.estado === 'rechazada' && r.motivoRechazo && (
          <p className="mt-3 text-sm text-red-800 bg-red-50 rounded-lg px-3 py-2">Motivo: {r.motivoRechazo}</p>
        )}
        {r.estado === 'confirmada' && r.habitacionId && (
          <p className="mt-3 flex items-center gap-2 text-sm text-emerald-800 bg-emerald-50 rounded-lg px-3 py-2">
            <BedDouble className="h-4 w-4" /> Convertida en la Hab. {r.habitacionNumero}
            {r.convertidaPor ? ` por ${r.convertidaPor}` : ''}
            {r.viaje?.slug && <Link to={rutaViaje(r.viaje)} className="ml-auto font-semibold underline">Ver viaje</Link>}
          </p>
        )}
      </div>

      <div className="p-5 space-y-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Dato titulo="Teléfono">{r.telefono}</Dato>
          <Dato titulo="Documento">{r.documento}</Dato>
          <Dato titulo="Correo">{r.correo}</Dato>
          <Dato titulo="Total estimado">{formatCurrency(r.totalEstimado, r.divisa)}</Dato>
        </div>

        <div>
          <p className="label-mayus mb-2">Pasajeros</p>
          <ul className="space-y-1.5">
            {r.pasajeros.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-lg bg-slate-50 px-3 py-2">
                <span className="h-7 w-7 rounded-full bg-slate-200 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">
                  {p.nombre.charAt(0).toUpperCase()}
                </span>
                <span className="flex-1 text-sm text-slate-900 truncate">{p.nombre}</span>
                {p.edad !== null && <span className="text-xs text-slate-500">{p.edad} años</span>}
                {p.esNino && <span className="text-[11px] font-semibold rounded-full bg-amber-100 text-amber-800 px-2 py-0.5">niño</span>}
              </li>
            ))}
          </ul>
        </div>

        {r.viajeId && (
          <Comprobantes key={r.id} entidad="reserva_web" entidadId={r.id} editable={false} titulo="Comprobante" />
        )}

        {r.notaCliente && (
          <div>
            <p className="label-mayus mb-2">Nota del cliente</p>
            <p className="text-sm text-slate-700 bg-slate-50 rounded-lg px-3 py-2.5 whitespace-pre-line">{r.notaCliente}</p>
          </div>
        )}
      </div>

      <div className="p-5 border-t border-slate-100 space-y-2">
        {whatsapp && (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer"
            className="h-11 w-full rounded-lg flex items-center justify-center gap-2 text-sm font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-100 transition-colors">
            <MessageCircle className="h-4 w-4" /> Abrir WhatsApp
          </a>
        )}
        {activa && (
          <div className="grid grid-cols-2 gap-2">
            {r.estado === 'pendiente' ? (
              <button type="button" className="btn btn-borde justify-center" onClick={() => marcar('contactado')} disabled={ocupado}>Marcar contactado</button>
            ) : (
              <button type="button" className="btn btn-borde justify-center" onClick={() => marcar('cancelada')} disabled={ocupado}>Cancelar</button>
            )}
            <button type="button" className="btn btn-borde justify-center !text-red-700 !border-red-200 hover:!bg-red-50"
              onClick={() => setRechazando(true)} disabled={ocupado}>Rechazar</button>
          </div>
        )}
        {convertible && (
          <button type="button" onClick={() => setConvirtiendo(true)} disabled={!puedeConvertir}
            title={viajeCerrado ? 'El viaje está cerrado' : !puede('editar') ? 'Tu usuario no puede crear habitaciones' : undefined}
            className="h-11 w-full rounded-lg flex items-center justify-center gap-2 text-sm font-semibold text-white transition-colors hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(180deg, #13887d, #0f766e)' }}>
            <ArrowRight className="h-4 w-4" /> Convertir en habitación
          </button>
        )}
        {r.estado === 'expirada' && (
          <p className="text-xs text-slate-500 text-center">Venció sin confirmarse. Aún se puede convertir si queda cupo web.</p>
        )}
      </div>

      {rechazando && <ModalRechazar reserva={r} onClose={() => setRechazando(false)} onListo={() => { setRechazando(false); onCambio(); }} />}
      {convirtiendo && <ModalConvertir reserva={r} onClose={() => setConvirtiendo(false)} onListo={() => { setConvirtiendo(false); onCambio(); }} />}
    </div>
  );
};

export default DetalleReserva;

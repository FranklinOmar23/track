import { useEffect, useMemo, useState } from 'react';
import { X, Search, Check, ArrowRight, Loader2, UserPlus, BedDouble, CircleAlert } from 'lucide-react';
import {
  fetchCoincidenciasReserva, fetchClientes, fetchHabitaciones, convertirReservaWeb,
} from '../../utils/api';
import { useAuthContext } from '../../Context/AuthContext';
import { avisarError, avisarExito } from '../../utils/avisos';
import { formatCurrency, MESES } from '../../utils/formatters';
import InputMonto from '../common/InputMonto';
import { textoHabitacion } from './estados';

const PASOS = ['Cliente', 'Habitación', 'Personas', 'Abono'];

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Siguiente número libre: el mayor número de habitación + 1 (si son numéricos). */
const siguienteNumero = (habitaciones) => {
  const nums = habitaciones.map((h) => Number(h.num)).filter((n) => Number.isInteger(n));
  return String(nums.length ? Math.max(...nums) + 1 : habitaciones.length + 1);
};

const Opcion = ({ activa, onClick, titulo, detalle, insignia, children }) => (
  <button type="button" role="radio" aria-checked={activa} onClick={onClick}
    className={`w-full flex items-start gap-3 text-left px-4 py-3.5 rounded-xl border transition-colors ${
      activa ? 'border-teal-700 bg-teal-50/60 ring-1 ring-teal-700' : 'border-slate-200 hover:border-slate-300'
    }`}>
    <span className={`mt-0.5 h-5 w-5 rounded-full border-2 shrink-0 flex items-center justify-center ${activa ? 'border-teal-700' : 'border-slate-300'}`}>
      {activa && <span className="h-2.5 w-2.5 rounded-full bg-teal-700" />}
    </span>
    <span className="flex-1 min-w-0">
      <span className="flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-slate-900">{titulo}</span>
        {insignia && <span className="text-xs font-semibold text-teal-800 bg-teal-100/70 rounded-full px-2.5 py-0.5 shrink-0">{insignia}</span>}
      </span>
      {detalle && <span className="block text-sm text-slate-500 mt-0.5">{detalle}</span>}
      {children}
    </span>
  </button>
);

/** Convierte una reserva web en habitación: cliente → habitación → personas → abono. Todo se guarda de una vez. */
const ModalConvertir = ({ reserva, onListo, onClose }) => {
  const { puede } = useAuthContext();
  const divisa = reserva.divisa;
  const fmt = (n) => formatCurrency(n, divisa);
  const edadAdulto = reserva.edadAdulto || 12;
  const [paso, setPaso] = useState(0);
  const [enviando, setEnviando] = useState(false);

  // ── Paso 1: cliente ──
  const verClientes = puede('clientes');
  const crearClientes = puede('clientes_editar');
  const [busqueda, setBusqueda] = useState(reserva.documento || reserva.telefono || '');
  const [coincidencias, setCoincidencias] = useState(verClientes ? null : []);
  const [resultados, setResultados] = useState([]);
  // { modo: 'existente', id, nombre } | { modo: 'nuevo' } | { modo: 'ninguno' }
  const [cliente, setCliente] = useState(verClientes ? null : { modo: 'ninguno' });

  useEffect(() => {
    if (!verClientes) return;
    fetchCoincidenciasReserva(reserva.id)
      .then((lista) => {
        setCoincidencias(lista);
        const exacto = lista.find((c) => c.coincide === 'ambos') || (lista.length === 1 ? lista[0] : null);
        setCliente(exacto ? { modo: 'existente', id: exacto.id, nombre: exacto.nombre }
          : crearClientes ? { modo: 'nuevo' } : { modo: 'ninguno' });
      })
      .catch(() => { setCoincidencias([]); setCliente(crearClientes ? { modo: 'nuevo' } : { modo: 'ninguno' }); });
  }, [reserva.id, verClientes, crearClientes]);

  // Buscar otros clientes por nombre, documento o teléfono
  const consulta = busqueda.trim();
  const buscarOtros = verClientes && consulta.length >= 3 && consulta !== reserva.documento && consulta !== reserva.telefono;
  useEffect(() => {
    if (!buscarOtros) return undefined;
    const q = consulta;
    const t = setTimeout(() => {
      fetchClientes({ q, limit: 5 })
        .then((r) => setResultados(r.data.data.filter((c) => !coincidencias?.some((x) => x.id === c.id))))
        .catch(() => setResultados([]));
    }, 300);
    return () => clearTimeout(t);
  }, [buscarOtros, consulta, coincidencias]);

  // ── Paso 2: habitación ──
  const [habitaciones, setHabitaciones] = useState(null);
  const [modoHab, setModoHab] = useState('nueva');
  const [habExistente, setHabExistente] = useState(null);
  const adultosReserva = reserva.pasajeros.filter((p) => !p.esNino).length;
  const [numero, setNumero] = useState('');
  const [total, setTotal] = useState(String((reserva.tarifa?.precioAdulto || 0) * adultosReserva));
  const [precioNino, setPrecioNino] = useState(String(reserva.tarifa?.precioNino || 0));
  const [etiqueta, setEtiqueta] = useState('');

  useEffect(() => {
    if (!reserva.viajeId) return;
    fetchHabitaciones(reserva.viajeId)
      .then((lista) => { setHabitaciones(lista); setNumero((n) => n || siguienteNumero(lista)); })
      .catch(() => setHabitaciones([]));
  }, [reserva.viajeId]);

  // ── Paso 3: personas ──
  const [personas, setPersonas] = useState(() => reserva.pasajeros.map((p) => ({ nombre: p.nombre, edad: p.edad ?? '', esNino: p.esNino })));
  const [titularIndex, setTitularIndex] = useState(0);
  const esNino = (p) => (p.edad === '' || p.edad === null ? p.esNino : Number(p.edad) < edadAdulto);
  const adultos = personas.filter((p) => !esNino(p)).length;
  const cambiarPersona = (i, campo, valor) => setPersonas((lista) => lista.map((p, j) => (j === i ? { ...p, [campo]: valor } : p)));

  // ── Paso 4: abono ──
  const puedePagos = puede('pagos');
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(hoyISO());
  const [personaAbono, setPersonaAbono] = useState(0);
  const [pasarComprobante, setPasarComprobante] = useState(reserva.comprobantes > 0);

  const errorPaso = useMemo(() => {
    if (paso === 0 && !cliente) return 'Elige un cliente.';
    if (paso === 1) {
      if (modoHab === 'nueva' && !numero.trim()) return 'Escribe el número de la habitación.';
      if (modoHab === 'existente' && !habExistente) return 'Elige la habitación.';
    }
    if (paso === 2) {
      if (personas.some((p) => p.nombre.trim().length < 2)) return 'Todas las personas necesitan nombre.';
      if (!adultos) return 'La habitación necesita al menos un adulto.';
    }
    return null;
  }, [paso, cliente, modoHab, numero, habExistente, personas, adultos]);

  const convertir = async () => {
    setEnviando(true);
    try {
      const r = await convertirReservaWeb(reserva.id, {
        cliente: cliente.modo === 'existente' ? { modo: 'existente', id: cliente.id } : { modo: cliente.modo },
        habitacion: modoHab === 'nueva'
          ? { modo: 'nueva', numero: numero.trim(), total, precioNino, etiqueta }
          : { modo: 'existente', id: habExistente },
        personas: personas.map((p) => ({ nombre: p.nombre, edad: p.edad === '' ? null : Number(p.edad), esNino: esNino(p) })),
        titularIndex,
        abono: puedePagos && Number(monto) > 0
          ? { monto: Number(monto), fechaRecibido: fecha, mes: MESES[Number(fecha.slice(5, 7)) - 1], anio: Number(fecha.slice(0, 4)), personaIndex: personaAbono, pasarComprobante }
          : null,
      });
      avisarExito(`Reserva convertida en la Hab. ${r.numero}`);
      onListo(r);
    } catch (e) {
      avisarError(`No se pudo convertir: ${e.message}`);
      setEnviando(false);
    }
  };

  const habElegida = habitaciones?.find((h) => h.id === habExistente);

  return (
    <div className="modal-overlay-dark" onClick={onClose}>
      <div className="modal-card-dark w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-col" style={{ maxHeight: 'calc(100vh - 2rem)' }}>
          {/* Encabezado + pasos */}
          <div className="px-6 pt-5 pb-4 border-b border-slate-100">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xl font-bold text-slate-900">Convertir reserva</h2>
                <p className="text-sm text-slate-500 mt-0.5 truncate">
                  {reserva.codigo} · {reserva.titularNombre} · {reserva.viaje?.nombre} · {textoHabitacion(reserva)}
                </p>
              </div>
              <button type="button" onClick={onClose} aria-label="Cerrar"
                className="p-1.5 -mr-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            <ol className="grid grid-cols-4 gap-2 mt-4">
              {PASOS.map((p, i) => (
                <li key={p}>
                  <span className={`block h-1 rounded-full ${i <= paso ? 'bg-teal-700' : 'bg-slate-200'}`} />
                  <span className="flex items-center gap-2 mt-2 text-sm">
                    <span className={`h-6 w-6 rounded-full text-xs font-bold flex items-center justify-center ${
                      i < paso ? 'bg-teal-700 text-white' : i === paso ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'}`}>
                      {i < paso ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className={i === paso ? 'font-semibold text-slate-900' : 'text-slate-500'}>{p}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3">
            {paso === 0 && (
              <>
                <h3 className="text-base font-semibold text-slate-900">¿A qué cliente pertenece?</h3>
                {!verClientes ? (
                  <p className="text-sm text-slate-500">Tu usuario no puede ver clientes: la habitación se crea sin enlazar a una ficha.</p>
                ) : coincidencias === null ? (
                  <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Buscando clientes…</p>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input className="input-dark !pl-10" value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
                        placeholder="Buscar por nombre, documento o teléfono" aria-label="Buscar cliente" />
                    </div>
                    {coincidencias.length > 0 && (
                      <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                        <Check className="h-4 w-4" /> Encontramos {coincidencias.length} cliente{coincidencias.length > 1 ? 's' : ''} con este documento o teléfono.
                      </p>
                    )}
                    <div className="space-y-2" role="radiogroup" aria-label="Cliente">
                      {[...coincidencias, ...(buscarOtros ? resultados : [])].map((c) => (
                        <Opcion key={c.id} activa={cliente?.modo === 'existente' && cliente.id === c.id}
                          onClick={() => setCliente({ modo: 'existente', id: c.id, nombre: c.nombre })}
                          titulo={c.nombre}
                          insignia={c.coincide === 'ambos' ? 'Coincide' : c.coincide === 'documento' ? 'Mismo documento' : c.coincide === 'telefono' ? 'Mismo teléfono' : null}
                          detalle={[c.documento, c.telefono || c.whatsapp,
                            c.viajesAnteriores?.length ? `${c.viajesAnteriores.length} viaje${c.viajesAnteriores.length > 1 ? 's' : ''} anterior${c.viajesAnteriores.length > 1 ? 'es' : ''} (${c.viajesAnteriores.join(', ')})` : null,
                          ].filter(Boolean).join(' · ')} />
                      ))}
                      {crearClientes && (
                        <Opcion activa={cliente?.modo === 'nuevo'} onClick={() => setCliente({ modo: 'nuevo' })}
                          titulo="Crear cliente nuevo" detalle="Con los datos que llenó en la web" />
                      )}
                      <Opcion activa={cliente?.modo === 'ninguno'} onClick={() => setCliente({ modo: 'ninguno' })}
                        titulo="No enlazar a un cliente" detalle="Se puede enlazar después desde Clientes" />
                    </div>
                  </>
                )}
              </>
            )}

            {paso === 1 && (
              <>
                <h3 className="text-base font-semibold text-slate-900">¿En qué habitación?</h3>
                <div className="space-y-2" role="radiogroup" aria-label="Habitación">
                  <Opcion activa={modoHab === 'nueva'} onClick={() => setModoHab('nueva')} titulo={`Habitación nueva · ${reserva.tipoHabitacion}`}
                    detalle={reserva.tarifa ? `Tarifa: ${fmt(reserva.tarifa.precioAdulto)} por adulto · ${fmt(reserva.tarifa.precioNino)} por niño` : 'El viaje no tiene tarifa para este tipo'} />
                  {modoHab === 'nueva' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pl-2 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="cv-num">Número</label>
                        <input id="cv-num" className="input-dark !h-9" value={numero} maxLength={10} onChange={(e) => setNumero(e.target.value)} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="cv-total">Total adultos</label>
                        <InputMonto id="cv-total" divisa={divisa} value={total} onChange={setTotal} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="cv-nino">Precio niño</label>
                        <InputMonto id="cv-nino" divisa={divisa} value={precioNino} onChange={setPrecioNino} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="cv-etq">Etiqueta</label>
                        <input id="cv-etq" className="input-dark !h-9" value={etiqueta} maxLength={100} onChange={(e) => setEtiqueta(e.target.value)} placeholder="Opcional" />
                      </div>
                    </div>
                  )}
                  <Opcion activa={modoHab === 'existente'} onClick={() => setModoHab('existente')}
                    titulo="Agregar a una habitación existente" detalle="Por ejemplo, si viaja con un grupo que ya está cargado" />
                  {modoHab === 'existente' && (
                    habitaciones === null ? (
                      <p className="flex items-center gap-2 text-sm text-slate-500 pl-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando habitaciones…</p>
                    ) : (
                      <select className="input-dark" value={habExistente || ''} onChange={(e) => setHabExistente(Number(e.target.value) || null)} aria-label="Habitación existente">
                        <option value="">Elige una habitación…</option>
                        {habitaciones.map((h) => {
                          const ocupadas = h.personas.filter((p) => p.n).length;
                          return <option key={h.id} value={h.id}>Hab. {h.num} · {h.tipo} · {ocupadas} persona{ocupadas === 1 ? '' : 's'}{h.etiqueta ? ` · ${h.etiqueta}` : ''}</option>;
                        })}
                      </select>
                    )
                  )}
                </div>
              </>
            )}

            {paso === 2 && (
              <>
                <h3 className="text-base font-semibold text-slate-900">Personas</h3>
                <p className="text-sm text-slate-500">Revisa los nombres. Menores de {edadAdulto} años entran como niños. El titular se enlaza al cliente.</p>
                <div className="space-y-2">
                  {personas.map((p, i) => (
                    <div key={i} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
                      <input type="radio" name="titular" className="h-4 w-4 accent-teal-700" checked={titularIndex === i}
                        onChange={() => setTitularIndex(i)} aria-label={`Titular: ${p.nombre}`} title="Titular" />
                      <input className="input-dark !h-9 flex-1" value={p.nombre} maxLength={150}
                        onChange={(e) => cambiarPersona(i, 'nombre', e.target.value)} aria-label={`Nombre de la persona ${i + 1}`} />
                      <input className="input-dark !h-9 !w-20 text-center" type="number" min="0" max="120" value={p.edad}
                        onChange={(e) => cambiarPersona(i, 'edad', e.target.value)} aria-label={`Edad de ${p.nombre}`} placeholder="Edad" />
                      <span className={`text-xs font-semibold rounded-full px-2 py-0.5 w-14 text-center ${esNino(p) ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                        {esNino(p) ? 'niño' : 'adulto'}
                      </span>
                    </div>
                  ))}
                </div>
                {modoHab === 'existente' && habElegida && (
                  <p className="text-xs text-slate-500">Se agregan a la Hab. {habElegida.num}; el tipo se ajusta según la cantidad de adultos.</p>
                )}
              </>
            )}

            {paso === 3 && (
              <>
                <h3 className="text-base font-semibold text-slate-900">Abono inicial <span className="font-normal text-slate-400">(opcional)</span></h3>
                {!puedePagos ? (
                  <p className="text-sm text-slate-500">Tu usuario no puede registrar pagos: el abono se registra después.</p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="cv-monto">Monto</label>
                        <InputMonto id="cv-monto" divisa={divisa} value={monto} onChange={setMonto} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="cv-fecha">Recibido el</label>
                        <input id="cv-fecha" type="date" className="input-dark" value={fecha} onChange={(e) => setFecha(e.target.value || hoyISO())} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="cv-quien">A nombre de</label>
                        <select id="cv-quien" className="input-dark" value={personaAbono} onChange={(e) => setPersonaAbono(Number(e.target.value))}>
                          {personas.map((p, i) => <option key={i} value={i}>{p.nombre}</option>)}
                        </select>
                      </div>
                    </div>
                    {reserva.comprobantes > 0 && Number(monto) > 0 && (
                      <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer select-none">
                        <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={pasarComprobante} onChange={(e) => setPasarComprobante(e.target.checked)} />
                        Adjuntar al pago el comprobante que subió el cliente
                      </label>
                    )}
                    {reserva.notaCliente && (
                      <p className="text-sm text-slate-600 bg-slate-50 rounded-xl px-4 py-3">“{reserva.notaCliente}”</p>
                    )}
                  </>
                )}
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-sm mt-2">
                  <p className="flex justify-between px-4 py-2.5"><span className="text-slate-500">Cliente</span>
                    <span className="font-medium text-slate-900">{cliente?.modo === 'existente' ? cliente.nombre : cliente?.modo === 'nuevo' ? `Nuevo: ${reserva.titularNombre}` : 'Sin enlazar'}</span></p>
                  <p className="flex justify-between px-4 py-2.5"><span className="text-slate-500">Habitación</span>
                    <span className="font-medium text-slate-900 flex items-center gap-1.5"><BedDouble className="h-4 w-4 text-slate-400" />
                      {modoHab === 'nueva' ? `Nueva Hab. ${numero} · ${fmt(Number(total) || 0)}` : `Hab. ${habElegida?.num ?? '—'}`}</span></p>
                  <p className="flex justify-between px-4 py-2.5"><span className="text-slate-500">Personas</span>
                    <span className="font-medium text-slate-900">{adultos} adulto{adultos === 1 ? '' : 's'}{personas.length - adultos ? ` · ${personas.length - adultos} niño${personas.length - adultos === 1 ? '' : 's'}` : ''}</span></p>
                </div>
                <p className="flex items-start gap-2 text-xs text-slate-500"><CircleAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  Queda registrado en Actividad y se puede deshacer mientras nadie registre pagos de estas personas.</p>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-6 py-4 border-t border-slate-100">
            <button type="button" className="btn-modal-secondary" onClick={paso === 0 ? onClose : () => setPaso(paso - 1)} disabled={enviando}>
              {paso === 0 ? 'Cancelar' : '← Anterior'}
            </button>
            <span className="text-sm text-slate-500 hidden sm:block">{errorPaso || `Paso ${paso + 1} de ${PASOS.length}`}</span>
            {paso < PASOS.length - 1 ? (
              <button type="button" className="btn-modal-primary" onClick={() => setPaso(paso + 1)} disabled={!!errorPaso}>
                Siguiente
              </button>
            ) : (
              <button type="button" className="btn-modal-primary" onClick={convertir} disabled={enviando}>
                {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : cliente?.modo === 'nuevo' ? <UserPlus className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
                {enviando ? 'Convirtiendo…' : 'Convertir en habitación'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModalConvertir;

import { useEffect, useState } from 'react';
import { Mail, Copy, Trash2, Loader2, BellRing, Users } from 'lucide-react';
import { fetchInteresados, eliminarInteresado, avisarInteresados } from '../../utils/api';
import { avisarError, avisarExito, avisarInfo } from '../../utils/avisos';
import { confirmar } from '../../utils/confirmar';
import { enlaceWhatsapp } from '../clientes/util';

const fecha = (f) => (f ? new Date(f).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Debajo del editor de un próximo viaje: quienes pidieron aviso y el botón para avisarles que ya tiene fecha. */
const Interesados = ({ item }) => {
  const [lista, setLista] = useState(null);
  const [avisando, setAvisando] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelado = false;
    fetchInteresados(item.id)
      .then((r) => { if (!cancelado) setLista(r.data); })
      .catch((e) => { if (!cancelado) { avisarError(e.message); setLista([]); } });
    return () => { cancelado = true; };
  }, [item.id, version]);

  const pendientes = (lista || []).filter((i) => !i.avisadoAt).length;
  const conFecha = !!item.fechaInicio || item.conFecha;

  const avisar = async () => {
    const ok = await confirmar({
      titulo: `¿Avisar a ${pendientes} interesado${pendientes === 1 ? '' : 's'}?`,
      mensaje: `Les llega un correo diciendo que "${item.nombre}" ya tiene fecha, con el botón para reservar.`,
      detalle: 'Guarda primero la fecha (o el viaje enlazado). Cada persona recibe el aviso una sola vez.',
      textoConfirmar: 'Enviar correos',
    });
    if (!ok) return;
    setAvisando(true);
    try {
      const r = await avisarInteresados(item.id);
      if (r.enviados) avisarExito(`${r.enviados} correo${r.enviados === 1 ? '' : 's'} enviado${r.enviados === 1 ? '' : 's'}`);
      else avisarInfo(r.fallidos ? 'No se pudo enviar ningún correo' : 'No había interesados pendientes');
      setVersion((v) => v + 1);
    } catch (e) {
      avisarError(e.message);
    } finally {
      setAvisando(false);
    }
  };

  const copiarCorreos = async () => {
    try {
      await navigator.clipboard.writeText((lista || []).map((i) => i.correo).join(', '));
      avisarExito('Correos copiados');
    } catch {
      avisarError('No se pudieron copiar');
    }
  };

  const quitar = async (i) => {
    if (!(await confirmar({ titulo: `¿Quitar a ${i.nombre || i.correo}?`, mensaje: 'Ya no recibirá el aviso de este viaje.', textoConfirmar: 'Quitar', tono: 'peligro' }))) return;
    try {
      await eliminarInteresado(item.id, i.id);
      setVersion((v) => v + 1);
    } catch (e) {
      avisarError(e.message);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 bg-slate-50/70 border-b border-slate-100">
        <Users className="h-4 w-4 text-slate-500" />
        <p className="font-semibold text-slate-900 flex-1 min-w-[160px]">
          Interesados {lista && <span className="text-slate-500 font-normal">· {lista.length}{pendientes && lista.length !== pendientes ? ` (${pendientes} sin avisar)` : ''}</span>}
        </p>
        {lista?.length > 0 && (
          <button type="button" onClick={copiarCorreos} className="btn btn-borde btn-sm"><Copy className="h-3.5 w-3.5" /> Copiar correos</button>
        )}
        <button type="button" onClick={avisar} disabled={avisando || !pendientes || !conFecha}
          title={!conFecha ? 'Ponle fecha (o enlázalo a un viaje con fecha) y guarda' : !pendientes ? 'Todos ya fueron avisados' : undefined}
          className="btn btn-primario btn-sm disabled:opacity-50">
          {avisando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />} Avisar que ya tiene fecha
        </button>
      </div>
      {!conFecha && (
        <p className="px-4 py-2.5 text-xs text-slate-500 border-b border-slate-100">
          Cuando le pongas fecha (o lo enlaces a un viaje del sistema con fecha) y guardes, el aviso sale solo a los interesados.
        </p>
      )}
      {lista === null ? (
        <p className="px-4 py-4 text-sm text-slate-500">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="px-4 py-4 text-sm text-slate-500">Todavía nadie marcó «Me interesa» en este viaje.</p>
      ) : (
        <ul className="divide-y divide-slate-100 max-h-72 overflow-y-auto scroll-fino">
          {lista.map((i) => {
            const wa = enlaceWhatsapp(i.telefono, `Hola${i.nombre ? ` ${i.nombre.split(' ')[0]}` : ''}, te escribimos de Sadoj Tours por el viaje ${item.nombre}.`);
            return (
              <li key={i.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900 truncate">{i.nombre || i.correo}</p>
                  <p className="text-xs text-slate-500 truncate">{[i.nombre && i.correo, i.telefono, `desde ${fecha(i.createdAt)}`].filter(Boolean).join(' · ')}</p>
                </div>
                <span className={`text-xs font-semibold rounded-full px-2 py-0.5 shrink-0 ${i.avisadoAt ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                  {i.avisadoAt ? `Avisado ${fecha(i.avisadoAt)}` : 'Esperando fecha'}
                </span>
                <a href={`mailto:${i.correo}`} className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-50 hover:text-slate-900" aria-label={`Escribir a ${i.correo}`}><Mail className="h-4 w-4" /></a>
                {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-emerald-700 hover:underline shrink-0">WhatsApp</a>}
                <button type="button" onClick={() => quitar(i)} className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-700" aria-label="Quitar"><Trash2 className="h-4 w-4" /></button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default Interesados;

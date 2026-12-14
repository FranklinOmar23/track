import { useEffect, useState } from 'react';
import { Star, Link2, Copy, MessageCircle, Loader2, Lock, Mail, Users, Share2, RefreshCw } from 'lucide-react';
import {
  fetchResenasViaje, generarInvitacionesResena, marcarInvitacionResena, enviarCorreosResena, enviarCorreoResena, regenerarEnlaceGrupoResena,
} from '../../utils/api';
import { confirmar } from '../../utils/confirmar';
import { useAlCambiarResenas } from '../../utils/enVivo';
import { avisarError, avisarExito } from '../../utils/avisos';
import { enlaceWhatsapp } from '../clientes/util';
import { EsqueletoFilas } from '../common/Esqueleto';
import Estrellas from './Estrellas';
import { haceTiempo } from './fechas';

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0];
const sinProtocolo = (url) => String(url || '').replace(/^https?:\/\//, '');

const MENSAJES = {
  enviada: (p, viaje) => `Hola ${primerNombre(p.nombre)}, gracias por viajar con Sadoj Tours a ${viaje}. ¿Nos cuentas cómo te fue? Tu opinión ayuda a otros viajeros: ${p.invitacion.url}`,
  recordada: (p, viaje) => `Hola ${primerNombre(p.nombre)}, te recordamos que puedes dejar tu reseña de ${viaje} aquí: ${p.invitacion.url} ¡Nos ayuda muchísimo!`,
  agradecida: (p, viaje) => `¡Gracias por tu reseña, ${primerNombre(p.nombre)}! Nos alegra mucho que hayas disfrutado ${viaje}. Te esperamos en el próximo viaje.`,
};

/** Mensaje para pegar en el grupo de WhatsApp del viaje. */
const mensajeGrupo = (viaje, url) =>
  `¡Hola a todos! 🌴 Gracias por viajar con Sadoj Tours a ${viaje}. ¿Nos cuentan cómo les fue? `
  + `Dejen su opinión aquí, toma un minuto y pueden subir una foto del viaje: ${url}`;

/** Estado de un pasajero: píldora + detalle + qué acción toca. */
const estadoPasajero = (p) => {
  if (p.resena) return { label: 'Respondió', clase: 'bg-emerald-50 text-emerald-800', accion: 'agradecida', textoAccion: 'Agradecer' };
  if (!p.invitacion) return { label: 'Sin enlace', clase: 'bg-slate-100 text-slate-600', detalle: 'Genera los enlaces faltantes' };
  if (p.invitacion.vencida) return { label: 'Vencido', clase: 'bg-red-50 text-red-700', detalle: 'Genera uno nuevo' };
  if (p.invitacion.enviadaAt) {
    const ultimo = p.invitacion.recordadaAt || p.invitacion.enviadaAt;
    return {
      label: 'Invitada', clase: 'bg-blue-50 text-blue-800',
      detalle: `${p.invitacion.recordadaAt ? 'Recordado' : 'Enviado'} ${haceTiempo(ultimo, true)}`,
      accion: 'recordada', textoAccion: 'Recordar',
    };
  }
  return { label: 'Sin enviar', clase: 'bg-slate-100 text-slate-700', detalle: 'Enlace listo', accion: 'enviada', textoAccion: 'WhatsApp' };
};

const Cifra = ({ titulo, valor, color = 'text-slate-900', children }) => (
  <div className="tarjeta px-4 py-3.5">
    <p className="text-xs text-slate-500">{titulo}</p>
    <p className={`mt-1 text-2xl font-bold tabular-nums flex items-center gap-1.5 ${color}`}>{valor}{children}</p>
  </div>
);

/** Pestaña "Reseñas" del viaje: pedir a cada pasajero adulto su reseña con un enlace de un solo uso. */
const ResenasViaje = ({ viaje }) => {
  const [datos, setDatos] = useState(null);
  const [generando, setGenerando] = useState(false);
  const [version, setVersion] = useState(0);
  const cerrado = viaje.estado === 'cerrado';

  useEffect(() => {
    let cancelado = false;
    fetchResenasViaje(viaje.id)
      .then((d) => { if (!cancelado) setDatos(d); })
      .catch((e) => { if (!cancelado) { avisarError(e.message); setDatos({ error: true }); } });
    return () => { cancelado = true; };
  }, [viaje.id, version]);

  useAlCambiarResenas(() => setVersion((v) => v + 1));

  const [cambiandoGrupo, setCambiandoGrupo] = useState(false);
  const cambiarEnlaceGrupo = async () => {
    const ok = await confirmar({
      titulo: '¿Cambiar el enlace del grupo?',
      mensaje: 'El enlace actual deja de servir: úsalo si se compartió fuera del grupo. Las opiniones que ya llegaron se conservan. Tendrás que pegar el enlace nuevo en el grupo.',
      textoConfirmar: 'Cambiar enlace',
      tono: 'peligro',
    });
    if (!ok) return;
    setCambiandoGrupo(true);
    try {
      setDatos(await regenerarEnlaceGrupoResena(viaje.id));
      avisarExito('Enlace del grupo cambiado');
    } catch (e) {
      avisarError(e.message);
    } finally {
      setCambiandoGrupo(false);
    }
  };

  const generar = async () => {
    setGenerando(true);
    try {
      const d = await generarInvitacionesResena(viaje.id);
      setDatos(d);
      avisarExito(d.creadas || d.renovadas
        ? `${d.creadas} enlace${d.creadas === 1 ? '' : 's'} nuevo${d.creadas === 1 ? '' : 's'}${d.renovadas ? ` · ${d.renovadas} renovado${d.renovadas === 1 ? '' : 's'}` : ''}`
        : 'Todos los pasajeros ya tienen su enlace');
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGenerando(false);
    }
  };

  const enviar = async (p, accion) => {
    const enlace = enlaceWhatsapp(p.telefono, MENSAJES[accion](p, viaje.nombre));
    if (!enlace) return;
    window.open(enlace, '_blank', 'noopener');
    try {
      await marcarInvitacionResena(p.invitacion.id, accion);
      setVersion((v) => v + 1);
    } catch (e) {
      avisarError(e.message);
    }
  };

  const [enviandoCorreos, setEnviandoCorreos] = useState(false);
  const [correoFila, setCorreoFila] = useState(null);

  const correosATodos = async () => {
    setEnviandoCorreos(true);
    try {
      const d = await enviarCorreosResena(viaje.id);
      setDatos(d);
      if (d.enviados) avisarExito(`${d.enviados} correo${d.enviados === 1 ? '' : 's'} enviado${d.enviados === 1 ? '' : 's'}`);
      else avisarError(d.fallidos ? 'No se pudo enviar ningún correo' : 'No hay pasajeros con correo pendientes de invitar');
    } catch (e) {
      avisarError(e.message);
    } finally {
      setEnviandoCorreos(false);
    }
  };

  // Si la ficha no tiene correo, se pide uno a mano (no se guarda en el cliente)
  const correoA = async (p) => {
    let correo = null;
    if (!p.correo) {
      correo = window.prompt(`Correo de ${p.nombre} para enviarle su enlace:`)?.trim();
      if (!correo) return;
    }
    setCorreoFila(p.invitacion.id);
    try {
      const d = await enviarCorreoResena(viaje.id, p.invitacion.id, correo);
      setDatos(d);
      avisarExito(`Enlace enviado a ${correo || p.correo}`);
    } catch (e) {
      avisarError(e.message);
    } finally {
      setCorreoFila(null);
    }
  };

  const copiar = async (url, aviso = 'Enlace copiado') => {
    try {
      await navigator.clipboard.writeText(url);
      avisarExito(aviso);
    } catch {
      avisarError('No se pudo copiar el enlace');
    }
  };

  if (!cerrado) {
    return (
      <div className="tarjeta px-6 py-10 text-center aparecer">
        <span className="mx-auto h-12 w-12 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center"><Lock className="h-6 w-6" /></span>
        <p className="mt-4 font-semibold text-slate-900">Las reseñas se piden cuando el viaje termina</p>
        <p className="text-sm text-slate-500 mt-1">Cierra el viaje desde Historial y aquí podrás enviar a cada pasajero su enlace personal.</p>
      </div>
    );
  }
  if (!datos) return <div className="tarjeta p-4"><EsqueletoFilas filas={5} columnas={4} avatar /></div>;
  if (datos.error) return null;

  const { resumen, pasajeros, grupo } = datos;
  return (
    <div className="space-y-4 aparecer">
      {grupo && (
        <div className="tarjeta px-5 py-4 flex flex-wrap items-center gap-4">
          <span className="h-10 w-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0"><Users className="h-5 w-5" /></span>
          <div className="flex-1 min-w-[240px]">
            <p className="font-semibold text-slate-900">Enlace para el grupo de WhatsApp</p>
            <p className="text-xs text-slate-500">Un solo enlace para todo el viaje: cada quien escribe su nombre y deja su opinión. Llegan pendientes de aprobar.
              {grupo.resenas > 0 && <b className="text-slate-700"> {grupo.resenas} opinión{grupo.resenas === 1 ? '' : 'es'} por este enlace.</b>}</p>
            <code className="mt-2 inline-block text-xs rounded-md bg-slate-100 px-2.5 py-1.5 text-slate-700 max-w-full truncate">{sinProtocolo(grupo.url)}</code>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => copiar(grupo.url)} className="btn btn-borde h-10">
              <Copy className="h-4 w-4" /> Copiar enlace
            </button>
            <button type="button" onClick={() => copiar(mensajeGrupo(viaje.nombre, grupo.url), 'Mensaje copiado: pégalo en el grupo')} className="btn btn-borde h-10">
              <MessageCircle className="h-4 w-4" /> Copiar mensaje
            </button>
            <a href={`https://wa.me/?text=${encodeURIComponent(mensajeGrupo(viaje.nombre, grupo.url))}`} target="_blank" rel="noopener noreferrer"
              className="btn btn-primario h-10"><Share2 className="h-4 w-4" /> Compartir en WhatsApp</a>
            <button type="button" onClick={cambiarEnlaceGrupo} disabled={cambiandoGrupo} className="btn btn-borde h-10"
              title="Crea un enlace nuevo y el actual deja de servir">
              {cambiandoGrupo ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Cambiar enlace
            </button>
          </div>
        </div>
      )}

      <div className="tarjeta px-5 py-4 flex flex-wrap items-center gap-4">
        <span className="h-10 w-10 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><Star className="h-5 w-5 fill-amber-600" /></span>
        <div className="flex-1 min-w-[220px]">
          <p className="font-semibold text-slate-900">Pedir reseñas a los pasajeros</p>
          <p className="text-xs text-slate-500">Cada pasajero recibe un enlace personal de un solo uso (por WhatsApp o correo). Su reseña sale como “Viajero verificado”. Los enlaces se crean solos al cerrar el viaje.</p>
        </div>
        <button type="button" onClick={generar} disabled={generando}
          className="h-10 px-4 rounded-lg inline-flex items-center gap-2 text-sm font-semibold text-white disabled:opacity-60 hover:brightness-110"
          style={{ background: 'linear-gradient(180deg, #13887d, #0f766e)' }}>
          {generando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Generar enlaces faltantes
        </button>
        <button type="button" onClick={correosATodos} disabled={enviandoCorreos || !resumen.porCorreo}
          title={resumen.porCorreo ? 'Manda el enlace por correo a quienes no se ha invitado todavía' : 'Ningún pasajero tiene correo en su ficha de cliente'}
          className="btn btn-borde h-10 disabled:opacity-50">
          {enviandoCorreos ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Enviar por correo ({resumen.porCorreo})
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Cifra titulo="Pasajeros" valor={resumen.pasajeros} />
        <Cifra titulo="Invitados" valor={resumen.invitados} color="text-blue-700" />
        <Cifra titulo="Respondieron" valor={resumen.respondieron} color="text-emerald-700" />
        <Cifra titulo="Promedio" valor={resumen.promedio ?? '—'}>
          {resumen.promedio !== null && <Star className="h-5 w-5 fill-amber-600 text-amber-600" />}
        </Cifra>
      </div>

      <div className="tarjeta overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5">
          <p className="font-semibold text-slate-900">Pasajeros del viaje</p>
          <p className="text-xs text-slate-500">Los enlaces vencen a los {datos.diasVigencia} días</p>
        </div>
        {pasajeros.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-slate-500">Este viaje no tiene pasajeros adultos con nombre.</p>
        ) : (
          <div className="overflow-x-auto scroll-fino">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-slate-100 bg-slate-50/60">
                  {['Pasajero', 'Hab.', 'Enlace', 'Estado', 'Enviar'].map((t, i) => (
                    <th key={t} className={`tabla-th px-5 py-2.5 ${i === 4 ? 'text-right' : 'text-left'}`}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pasajeros.map((p) => {
                  const e = estadoPasajero(p);
                  const sinTelefono = !enlaceWhatsapp(p.telefono);
                  return (
                    <tr key={`${p.personaId}-${p.invitacion?.id || 0}`} className="border-b border-slate-100 last:border-0">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span className="h-8 w-8 rounded-full bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">
                            {p.nombre.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{p.nombre}</p>
                            <p className="text-xs text-slate-500 tabular-nums truncate">{[p.telefono || 'Sin teléfono', p.correo].filter(Boolean).join(' · ')}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-slate-600 whitespace-nowrap">{p.habitacion ? `Hab. ${p.habitacion}` : '—'}</td>
                      <td className="px-5 py-3">
                        {p.invitacion ? (
                          <div className="flex items-center gap-2">
                            <code className={`text-xs rounded-md bg-slate-100 px-2.5 py-1.5 truncate max-w-[220px] ${p.invitacion.vencida ? 'line-through text-slate-400' : 'text-slate-700'}`}>
                              {sinProtocolo(p.invitacion.url)}
                            </code>
                            <button type="button" onClick={() => copiar(p.invitacion.url)} aria-label={`Copiar enlace de ${p.nombre}`}
                              className="h-8 w-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 shrink-0">
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : <span className="text-xs text-slate-400">—</span>}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className={`inline-block text-xs font-semibold rounded-full px-2.5 py-0.5 ${e.clase}`}>{e.label}</span>
                        <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                          {p.resena ? <><Estrellas valor={p.resena.calificacion} tamano="h-3 w-3" /> · {haceTiempo(p.resena.createdAt, true)}</> : e.detalle}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {p.invitacion && !p.resena && !p.invitacion.vencida && (
                          <button type="button" onClick={() => correoA(p)} disabled={correoFila === p.invitacion.id}
                            title={p.correo ? `Enviar el enlace a ${p.correo}` : 'Escribir un correo y enviarle el enlace'}
                            aria-label={`Enviar por correo a ${p.nombre}`}
                            className="h-9 w-9 mr-1 rounded-lg inline-flex items-center justify-center text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 align-middle">
                            {correoFila === p.invitacion.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                          </button>
                        )}
                        {e.accion && (
                          <button type="button" onClick={() => enviar(p, e.accion)} disabled={sinTelefono}
                            title={sinTelefono ? 'Sin teléfono: copia el enlace y envíalo por otro medio' : undefined}
                            className={`h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed ${
                              e.accion === 'enviada' ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : e.accion === 'agradecida' ? 'bg-slate-50 text-slate-600 hover:bg-slate-100' : 'text-slate-900 hover:bg-slate-50'}`}>
                            <MessageCircle className="h-4 w-4" /> {e.textoAccion}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default ResenasViaje;

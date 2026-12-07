import { useSearchParams } from 'react-router-dom';
import { Building2, Info, HelpCircle, FileText, Images, Plane } from 'lucide-react';
import { SeccionGeneral, SeccionNosotros } from './SeccionesFijas';
import ListaContenido from './ListaContenido';

const fecha = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const FAQ = {
  recurso: 'faq',
  nombre: 'Pregunta',
  nuevo: 'Nueva pregunta',
  ayudaVacio: 'Agrega las preguntas que más hacen los clientes: formas de pago, qué llevar, niños, cancelaciones…',
  vacio: () => ({ pregunta: '', respuesta: '', categoria: '', orden: 0, publicado: true }),
  resumen: (f) => ({ titulo: f.pregunta || 'Sin pregunta', sub: f.categoria || '' }),
  publicado: (f) => f.publicado,
  campos: [
    { id: 'pregunta', label: 'Pregunta', max: 300, contador: true, placeholder: '¿Cómo puedo pagar mi viaje?' },
    { id: 'respuesta', label: 'Respuesta', tipo: 'textarea', max: 5000 },
    { id: 'categoria', label: 'Categoría', max: 60, ancho: 'medio', placeholder: 'Pagos' },
    { id: 'orden', label: 'Orden', tipo: 'numero', ancho: 'medio', ayuda: 'Las de número más bajo salen primero.' },
    { id: 'publicado', label: 'Visible en la página', tipo: 'bool' },
  ],
};

const PAGINAS = {
  recurso: 'paginas',
  nombre: 'Página',
  nuevo: 'Nueva página',
  ayudaVacio: 'No hay páginas.',
  vacio: () => ({ titulo: '', slug: '', contenido: '', orden: 0, publicado: false }),
  resumen: (p) => ({ titulo: p.titulo || 'Sin título', sub: `/${p.slug || ''}` }),
  publicado: (p) => p.publicado,
  campos: [
    { id: 'titulo', label: 'Título', max: 150, ancho: 'medio', placeholder: 'Política de cancelación' },
    { id: 'slug', label: 'Dirección (slug)', max: 80, ancho: 'medio', placeholder: 'politica-cancelacion', ayuda: 'Solo minúsculas, números y guiones.' },
    {
      id: 'contenido', label: 'Contenido', tipo: 'markdown', max: 100000,
      ayuda: 'Formato: # Título, ## Subtítulo, **negrita**, - lista. Deja una línea en blanco entre párrafos.',
    },
    { id: 'orden', label: 'Orden', tipo: 'numero', ancho: 'medio' },
    { id: 'publicado', label: 'Publicada', tipo: 'bool', ayuda: 'Para publicar tiene que tener contenido.' },
  ],
};

const GALERIA = {
  recurso: 'galeria',
  nombre: 'Álbum',
  nuevo: 'Nuevo álbum',
  ayudaVacio: 'Crea un álbum por viaje o evento y sube sus fotos.',
  vacio: () => ({ nombre: '', descripcion: '', fecha: '', viajeId: null, orden: 0, publicado: false, fotos: [] }),
  resumen: (a) => ({ titulo: a.nombre || 'Sin nombre', sub: [fecha(a.fecha), `${a.fotos?.length || 0} fotos`].filter(Boolean).join(' · '), foto: a.fotos?.[0]?.url }),
  publicado: (a) => a.publicado,
  campos: [
    { id: 'nombre', label: 'Nombre del álbum', max: 255, placeholder: 'Samaná · Marzo 2026' },
    { id: 'fecha', label: 'Fecha', tipo: 'fecha', ancho: 'medio' },
    { id: 'viajeId', label: 'Viaje (opcional)', tipo: 'viaje', ancho: 'medio' },
    { id: 'descripcion', label: 'Descripción', tipo: 'textarea', max: 2000 },
    { id: 'fotos', label: 'Fotos', tipo: 'fotos', ayuda: 'Puedes elegir varias a la vez. Usa las flechas para ordenarlas.' },
    { id: 'orden', label: 'Orden', tipo: 'numero', ancho: 'medio' },
    { id: 'publicado', label: 'Visible en la página', tipo: 'bool', ayuda: 'Para publicar tiene que tener al menos una foto.' },
  ],
};

const RUTAS = {
  recurso: 'vuelos/rutas',
  nombre: 'Ruta',
  nuevo: 'Nueva ruta',
  ayudaVacio: 'Agrega rutas con precio de referencia: la página las muestra como «desde US$ X» y el cliente pide la cotización.',
  vacio: () => ({ origen: '', destino: '', precioUsd: '', orden: 0, activo: true }),
  resumen: (r) => ({ titulo: `${r.origen} → ${r.destino}`, sub: r.precioUsd ? `Desde US$${Number(r.precioUsd).toLocaleString('en-US')}` : '' }),
  publicado: (r) => r.activo,
  campos: [
    { id: 'origen', label: 'Origen', max: 64, ancho: 'medio', placeholder: 'Santo Domingo (SDQ)' },
    { id: 'destino', label: 'Destino', max: 64, ancho: 'medio', placeholder: 'Miami (MIA)' },
    { id: 'precioUsd', label: 'Precio desde (US$)', tipo: 'numero', ancho: 'medio', placeholder: '289' },
    { id: 'orden', label: 'Orden', tipo: 'numero', ancho: 'medio' },
    { id: 'activo', label: 'Visible en la página', tipo: 'bool' },
  ],
};

// Los lugares turísticos tienen su propia pantalla (/lugares, components/lugares)
const PESTANAS = [
  { id: 'general', label: 'Datos generales', icono: Building2, render: () => <SeccionGeneral /> },
  { id: 'nosotros', label: 'Nosotros', icono: Info, render: () => <SeccionNosotros /> },
  { id: 'galeria', label: 'Galería', icono: Images, render: () => <ListaContenido config={GALERIA} /> },
  { id: 'rutas', label: 'Rutas de vuelo', icono: Plane, render: () => <ListaContenido config={RUTAS} /> },
  { id: 'faq', label: 'Preguntas frecuentes', icono: HelpCircle, render: () => <ListaContenido config={FAQ} /> },
  { id: 'paginas', label: 'Políticas y páginas', icono: FileText, render: () => <ListaContenido config={PAGINAS} /> },
];

/** Todo lo que se publica en sadojtours.com (salvo viajes y reseñas, que tienen su propia pantalla). */
const SitioWebView = () => {
  const [params, setParams] = useSearchParams();
  const actual = PESTANAS.find((p) => p.id === params.get('seccion')) || PESTANAS[0];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="titulo-pagina">Contenido del sitio</h1>
        <p className="subtitulo-pagina">Lo que se ve en sadojtours.com. Los viajes se publican desde cada viaje, en su pestaña «Página web».</p>
      </div>

      <div className="flex gap-1 overflow-x-auto scroll-fino border-b border-slate-200" role="tablist">
        {PESTANAS.map((p) => {
          const activa = p.id === actual.id;
          const Icono = p.icono;
          return (
            <button key={p.id} type="button" role="tab" aria-selected={activa}
              onClick={() => setParams({ seccion: p.id }, { replace: true })}
              className={`relative inline-flex items-center gap-2 h-11 px-3 text-sm whitespace-nowrap ${activa ? 'text-slate-900 font-semibold' : 'text-slate-500 hover:text-slate-900'}`}>
              <Icono className="h-4 w-4" /> {p.label}
              {activa && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full" style={{ background: 'var(--marca)' }} />}
            </button>
          );
        })}
      </div>

      <div key={actual.id}>{actual.render()}</div>
    </div>
  );
};

export default SitioWebView;

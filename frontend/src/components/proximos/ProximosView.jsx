import ListaContenido from '../sitioWeb/ListaContenido';
import { PROXIMOS } from './configProximos';

/** Próximos viajes sin fecha: salen en la página (sadojtours.com/proximos) con el botón «Me interesa». */
const ProximosView = () => (
  <div className="space-y-5">
    <div>
      <h1 className="titulo-pagina">Próximos viajes</h1>
      <p className="subtitulo-pagina">
        Viajes que vienen pero todavía no tienen fecha. En la página la gente marca «Me interesa» con su correo y teléfono;
        cuando le pongas fecha, les llega un correo para reservar.
      </p>
    </div>
    <ListaContenido config={PROXIMOS} />
  </div>
);

export default ProximosView;

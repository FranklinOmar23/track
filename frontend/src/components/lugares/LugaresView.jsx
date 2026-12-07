import ListaContenido from '../sitioWeb/ListaContenido';
import { LUGARES } from './configLugares';

/** Lugares turísticos que salen en la página (sadojtours.com/destinos), con o sin salida programada. */
const LugaresView = () => (
  <div className="space-y-5">
    <div>
      <h1 className="titulo-pagina">Lugares turísticos</h1>
      <p className="subtitulo-pagina">
        Playas, montañas, ríos, resorts y ciudades que visitan. Salen en la página aunque no haya un viaje programado,
        y el cliente puede pedir que le armen el viaje (llega a Solicitudes).
      </p>
    </div>
    <ListaContenido config={LUGARES} />
  </div>
);

export default LugaresView;

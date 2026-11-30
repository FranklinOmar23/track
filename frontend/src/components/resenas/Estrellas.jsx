import { Star } from 'lucide-react';

/** ★★★★☆ */
const Estrellas = ({ valor, tamano = 'h-3.5 w-3.5' }) => (
  <span className="inline-flex gap-0.5" aria-label={`${valor} de 5 estrellas`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star key={n} className={`${tamano} ${n <= valor ? 'fill-amber-600 text-amber-600' : 'fill-slate-200 text-slate-200'}`} />
    ))}
  </span>
);

export default Estrellas;

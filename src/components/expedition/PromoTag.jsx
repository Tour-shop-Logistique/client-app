import { Tag } from 'lucide-react';

// Badge d'une promotion de tarif : titre et montant remisé (déjà déduit du prix).
export default function PromoTag({ promo, format, className = '' }) {
  if (!promo) return null;
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-caption font-semibold text-emerald-700 ${className}`}>
      <Tag size={12} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{promo.titre}</span>
      <span className="shrink-0">−{format(promo.remise)}</span>
    </span>
  );
}

// Promotion de tarif (api-promotions-tarifs.md). Le montant renvoyé par l'API est
// DÉJÀ réduit : on ne soustrait jamais la remise, on l'ajoute pour retrouver le
// prix barré. Vaut pour un devis (objet `promotion` avec `titre`) comme pour une
// expédition enregistrée (`montant_remise_promotion` seul).
export const getPromo = (source, price = source?.montant_expedition) => {
  const remise = Number(source?.montant_remise_promotion) || 0;
  if (remise <= 0 || price == null) return null;
  return { remise, avant: Number(price) + remise, titre: source.promotion?.titre || 'Promotion' };
};

// Cumul des promotions de plusieurs lignes d'un devis : `[{ source, price }]`.
export const sumPromos = (lines) => {
  const promos = lines.map(({ source, price }) => getPromo(source, price)).filter(Boolean);
  if (!promos.length) return null;
  return {
    remise: promos.reduce((s, p) => s + p.remise, 0),
    titre: [...new Set(promos.map((p) => p.titre))].join(' · '),
  };
};

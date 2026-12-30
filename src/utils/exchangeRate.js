import api from '../services/api';

// Parité fixe officielle du franc CFA : 1 EUR = 655,957 XOF / XAF.
const CFA_PER_EUR = 655.957;

// Taux de conversion vers l'euro : GET /api/exchange-rate?from=XOF&to=EUR
// (compte connecté requis, contrairement à ce qu'annonce la doc). Sans réponse
// utilisable : parité fixe pour le franc CFA, sinon null (conversion masquée).
export async function getEuroRate(from) {
  const code = String(from || '').toUpperCase();
  if (!code) return null;
  if (code === 'EUR') return 1;
  try {
    const { data } = await api.get('/exchange-rate', { params: { from: code, to: 'EUR' }, timeout: 6000 });
    const rate = Number(data?.rate ?? data?.data?.rate);
    if (rate > 0) return rate;
  } catch { /* repli ci-dessous */ }
  return code === 'XOF' || code === 'XAF' ? 1 / CFA_PER_EUR : null;
}

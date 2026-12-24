import api from './api';
import { multipart } from './marketplaceService';

// Interville: shipping between two communes of the same country (cahier 4.2)
// Extrapays: international shipping between countries (cahier 4.3), priced
// via the devis client API — see api-devis-client.md.
// Missions, offres, preuves, evaluation et factures : contrat dans
// REPONSE_AUDIT_CAHIER_DES_CHARGES_CLIENT.md.

// GET /api/communes?code_pays= — public list of a country's active communes,
// { id, nom } only, sorted by name. First call of the interville flow: gives the
// `destinataire_commune_id` needed by simulate-interville / store.
// See docs/api-simulation-et-formats-client.md.
const listCommunes = async (codePays) => {
  const { data } = await api.get('/communes', { params: { code_pays: codePays } });
  return data;
};

// GET /api/expedition/client/formats-colis — colis formats (Petit/Moyen/Grand…)
// of the backoffice. Public route: always pass `code_pays` (422 without it, the
// token isn't read there). Sorted by `ordre`; exactly one `is_default: true`;
// a null max = unlimited.
const getColisFormats = async (codePays) => {
  const { data } = await api.get('/expedition/client/formats-colis', {
    params: codePays ? { code_pays: codePays } : undefined,
  });
  return data;
};

// GET /api/grille-tarifs-enlevement?commune_id= — tranches
// actives { type_vehicule, km_min, km_max (null = illimitée), montant_standard,
// taux_express (null = express indisponible), montant_express } dans `data`,
// partagées enlèvement / livraison à domicile. `montant` a été renommé
// `montant_standard` (changement cassant). `data: []` possible si aucune grille
// n'est configurée (pas une erreur). Lecture : utils/pickup.js.
const getPickupTariffGrid = async (communeId) => {
  const { data } = await api.get('/grille-tarifs-enlevement', {
    params: { commune_id: communeId },
    timeout: 12000, // jamais de chargement infini : l'ecran propose de reessayer
  });
  return data;
};

// POST /expedition/client/simulate-interville — simulation du tarif interville.
// Succès : `data.data.{ success, tarif, colis }` ; échec : { success:false, message }
// (422) — afficher `message` tel quel.
const simulateInterville = async (payload) => {
  const { data } = await api.post('/expedition/client/simulate-interville', payload);
  return data;
};

// GET /api/expedition/client/pays-disponibles?code_pays=<DEPART> — public.
// Call BEFORE the devis: returns only destination countries that actually have
// at least one active tariff from the departure backoffice, each with a boolean
// per type (ld / groupage_ca / groupage_dhd_aerien /
// groupage_dhd_maritime). A country with a zone but no active tariff is absent.
// See api-devis-client.md.
const listAvailableDestinations = async (codePaysDepart) => {
  const { data } = await api.get('/expedition/client/pays-disponibles', {
    params: { code_pays: codePaysDepart },
  });
  return data;
};

const getDevis = async (payload) => {
  const { data } = await api.post('/expedition/client/devis', payload);
  return data;
};

const toNestedFormData = (value, fd = new FormData(), prefix = '') => {
  if (value === undefined || value === null || value === '') return fd;
  if (value instanceof File || value instanceof Blob) {
    fd.append(prefix, value);
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => toNestedFormData(item, fd, `${prefix}[${i}]`));
  } else if (typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => toNestedFormData(item, fd, prefix ? `${prefix}[${key}]` : key));
  } else {
    fd.append(prefix, typeof value === 'boolean' ? (value ? '1' : '0') : value);
  }
  return fd;
};

// Registers a shipment after the devis step — see
// api-enregistrement-expedition-client.md for the payload/response per mode.
// A colis may carry a `photo` (File: jpeg/png/jpg/webp, 5 Mo max) in all
// modes (groupage: on colis[0], not documented by the API): the body is then
// sent as multipart.
const storeExpedition = async (payload) => {
  const hasPhoto = (payload.colis ?? []).some((c) => c.photo instanceof File);
  const { data } = hasPhoto
    ? await api.post('/expedition/client/store', toNestedFormData(payload), multipart)
    : await api.post('/expedition/client/store', payload);
  return data;
};

// --- API client documentée (api-enregistrement-expedition-client.md) ---------

// GET /expedition/client/list — expéditions du client (filtres : statut,
// type_expedition, date_debut, date_fin). Toutes les pages sont lues (20 max) ;
// lecture défensive du tableau et de la pagination Laravel.
const listRows = (b) => {
  const c = [b?.data, b?.data?.data, b?.expeditions, b?.expeditions?.data];
  return c.find(Array.isArray) ?? null;
};
const listLastPage = (b) => Number(b?.meta?.last_page ?? b?.data?.last_page ?? b?.expeditions?.last_page ?? b?.last_page ?? 1) || 1;

const clientList = async (params = {}) => {
  const { data } = await api.get('/expedition/client/list', { params });
  const rows = listRows(data);
  if (!rows) return data;
  const last = Math.min(listLastPage(data), 20);
  const all = [...rows];
  for (let page = 2; page <= last; page += 1) {
    const { data: next } = await api.get('/expedition/client/list', { params: { ...params, page } });
    all.push(...(listRows(next) ?? []));
  }
  return { ...data, data: all };
};

// POST /api/expedition/suivi [public, sans compte] { code } — vue reduite (pas de
// montants), `id` toujours null. 404 si le code est inconnu, 429 au-dela de
// 20 requetes/min par IP (10/min par code).
const trackPublic = async (code) => {
  const { data } = await api.post('/expedition/suivi', { code: String(code).trim() });
  return data?.expedition ?? null;
};

// GET /api/expedition/client/show/{id} — détail d'une expédition du client, avec
// les dates de chaque jalon (`date_*`) et `code_validation_reception`.
const clientShow = async (id) => {
  const { data } = await api.get(`/expedition/client/show/${id}`);
  return data;
};

// POST /api/expedition/client/{id}/demande-annulation { motif } — annulation
// immédiate (`en_attente`, `accepted`) ou demande à valider par l'agence / le
// backoffice (`demande_annulation_statut: en_attente`). 409 si déjà demandée.
// api-modification-annulation-expedition-client.md §2.
const requestCancellation = async (id, motif) => {
  const { data } = await api.post(`/expedition/client/${id}/demande-annulation`, { motif });
  return data;
};

// PUT /api/expedition/client/{id}/modifier-contact — blocs `expediteur` /
// `destinataire` avec les seuls champs modifiés, jusqu'au départ du pays.
const updateContact = async (id, blocks) => {
  const { data } = await api.put(`/expedition/client/${id}/modifier-contact`, blocks);
  return data;
};

// GET /api/expedition/client/statistics — compteurs agrégés (tous statuts).
const clientStatistics = async () => {
  const { data } = await api.get('/expedition/client/statistics');
  return data;
};

// --- Missions du dernier kilomètre (enlèvement, livraison à domicile) --------

// GET /api/expedition/client/{id}/missions -> { success, data: [{ id, type, mode,
// statut, montant, livreur (si assignee), preuve: { photo, signature, latitude,
// longitude } | null }] } — api-enlevement-livraison-client.md.
const clientMissions = async (id) => {
  const { data } = await api.get(`/expedition/client/${id}/missions`);
  return data;
};

// POST /expedition/client/{id}/demander-enlevement | demander-livraison — corps
// { mode: groupage|express, distance_km?, type_vehicule?, latitude?, longitude?,
// instructions? } (utils/pickup.js missionRequestPayload). 201 { message, mission } ;
// 422 si une demande est déjà en cours ou hors grille ; 404 si l'expédition
// n'est pas au client.
const requestPickup = async (id, payload) => {
  const { data } = await api.post(`/expedition/client/${id}/demander-enlevement`, payload);
  return data;
};

const requestHomeDelivery = async (id, payload) => {
  const { data } = await api.post(`/expedition/client/${id}/demander-livraison`, payload);
  return data;
};

// Offres livreurs (GET .../missions/{missionId}/offres, POST .../offres/{offreId}/accepter) :
// DÉPRÉCIÉES — en express le prix est imposé et le premier livreur qui accepte
// prend la course (user-parcour/CHANGEMENTS_APPS_CLIENT_LIVREUR.md §2). Ne plus appeler.

// POST .../missions/{missionId}/annuler — possible tant que la mission est
// `en_attente` (aucun livreur assigné).
const cancelMission = async (missionId) => {
  const { data } = await api.post(`/expedition/client/missions/${missionId}/annuler`);
  return data;
};

// --- Évaluation ---------------------------------------------------------------

// GET /api/expedition/client/{id}/evaluation -> { data: null | { id, note, commentaire, created_at } }
const getEvaluation = async (id) => {
  const { data } = await api.get(`/expedition/client/${id}/evaluation`);
  return data;
};

// POST /api/expedition/client/{id}/evaluation — note 1..5 (requise), commentaire
// optionnel (1000 max). 422 si l'expédition n'est pas `termined` ou déjà évaluée.
const rate = async (id, { note, commentaire }) => {
  const { data } = await api.post(`/expedition/client/${id}/evaluation`, {
    note,
    commentaire: commentaire || undefined,
  });
  return data;
};

// --- Factures -----------------------------------------------------------------

// GET /api/expedition/client/factures — toutes les factures du client, avec
// l'expédition associée en aperçu (reference, pays_depart, pays_destination).
const listInvoices = async () => {
  const { data } = await api.get('/expedition/client/factures');
  return data;
};

// GET /api/expedition/client/factures/{id}/download — PDF binaire.
const downloadInvoice = async (id) => {
  const { data } = await api.get(`/expedition/client/factures/${id}/download`, { responseType: 'blob' });
  return data;
};

const expeditionService = {
  listCommunes,
  getColisFormats,
  getPickupTariffGrid,
  simulateInterville,
  listAvailableDestinations,
  getDevis,
  storeExpedition,
  clientList,
  trackPublic,
  clientShow,
  requestCancellation,
  updateContact,
  clientStatistics,
  clientMissions,
  requestPickup,
  requestHomeDelivery,
  cancelMission,
  getEvaluation,
  rate,
  listInvoices,
  downloadInvoice,
};

export default expeditionService;

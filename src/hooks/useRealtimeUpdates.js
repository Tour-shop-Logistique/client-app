import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useWebSocket } from './useWebSocket';
import { ROUTES, orderPath, salePath, expeditionDetailPath } from '../routes';
import { pushActivity, fetchServerNotifications } from '../store/slices/notificationsSlice';
import { objectLabel } from '../services/paymentService';
import { getStatutMeta } from '../utils/expeditionStatus';
import { formatPrice } from '../utils/format';
import { playNotificationSound } from '../utils/notificationSound';

// Couche pratique au-dessus de useWebSocket (meme idee que dans
// l'app agence-partenaire) : branche l'ID du client connecte depuis le
// store Redux et expose des hooks prets a l'emploi pour rafraichir les
// donnees a chaque evenement temps reel.
//
// Types d'evenements emis :
//   expedition.* | colis.status_changed | delivery_offer.received | mission.published
//   mission.step (enlevement_demarre, colis_recupere, colis_depose_agence_livreur,
//   livraison_demarree, colis_livre) — canal client.{id}, REPONSE_DEMANDE_BACKEND_APP_CLIENT_COMPLETE.md C1
//   marketplace.<Model>.<action> (ex. marketplace.CommandeMarketplace.payee) —
//   `meta.model` / `meta.action` portent le detail (WEBSOCKETS.md).

/**
 * Ecoute tous les evenements temps reel du client et declenche `onUpdate`
 * a chaque changement.
 *
 * @param {Function} onUpdate - Appele avec (data, meta, eventType).
 * @param {Object} options
 * @param {Array<string>} options.only - Restreindre a certains types ('expeditions', 'colis', 'offres', 'missions', 'marketplace').
 * @param {boolean} options.enabled - Activer/desactiver (defaut: true).
 */
export function useRealtimeUpdates(onUpdate, options = {}) {
  const { only = null, enabled = true } = options;
  const user = useSelector((state) => state.auth.user);
  const isAuthenticated = useSelector((state) => state.auth.isAuthenticated);

  const shouldListen = useCallback(
    (type) => !only || only.length === 0 || only.includes(type),
    [only]
  );

  const emit = useCallback(
    (data, meta, eventType) => {
      if (import.meta.env.DEV) console.log(`🔄 [RealtimeUpdates] ${eventType}`, meta);
      if (typeof onUpdate === 'function') onUpdate(data, meta, eventType);
    },
    [onUpdate]
  );

  const handlers = {
    onExpeditionCreated: shouldListen('expeditions')
      ? (d, m) => emit(d, m, 'expedition.created')
      : undefined,
    onExpeditionStatusChanged: shouldListen('expeditions')
      ? (d, m) => emit(d, m, 'expedition.status_changed')
      : undefined,
    onExpeditionPaymentConfirmed: shouldListen('expeditions')
      ? (d, m) => emit(d, m, 'expedition.payment_confirmed')
      : undefined,
    onExpeditionDelivered: shouldListen('expeditions')
      ? (d, m) => emit(d, m, 'expedition.delivered')
      : undefined,
    onExpeditionTariffRecalculated: shouldListen('expeditions')
      ? (d, m) => emit(d, m, 'expedition.tarif_recalculated')
      : undefined,
    onExpeditionFraisUpdated: shouldListen('expeditions')
      ? (d, m) => emit(d, m, 'expedition.frais_annexes_updated')
      : undefined,
    onPaymentProofDecision: shouldListen('expeditions')
      ? (action, d, m) => emit(d, m, `payment_proof.${action}`)
      : undefined,
    onColisStatusChanged: shouldListen('colis')
      ? (d, m) => emit(d, m, 'colis.status_changed')
      : undefined,
    onDeliveryOfferReceived: shouldListen('offres')
      ? (d, m) => emit(d, m, 'delivery_offer.received')
      : undefined,
    onMissionPublished: shouldListen('offres')
      ? (d, m) => emit(d, m, 'mission.published')
      : undefined,
    onMissionStep: shouldListen('missions')
      ? (d, m) => emit(d, m, 'mission.step')
      : undefined,
    onAnnouncement: shouldListen('annonces')
      ? (d, m) => emit(d, m, 'announcement.created')
      : undefined,
    onMarketplaceEvent: shouldListen('marketplace')
      ? (model, action, d, m) => emit(d, m, `marketplace.${model}.${action}`)
      : undefined,
  };

  useWebSocket(user?.id, handlers, enabled && isAuthenticated && !!user?.id);
}

// Expedition(s) concernee(s) par un evenement : `ids` pour les evenements
// Expedition, `data[].expedition_id` pour Mission/etape et les colis.
export const expeditionIdsOf = (data, meta) => {
  const fromData = (data || []).map((d) => d?.expedition_id).filter(Boolean);
  const own = meta?.model === 'Expedition' ? [...(meta.ids || []), ...(data || []).map((d) => d?.id)] : [];
  return [...fromData, ...own].filter(Boolean).map(String);
};

const EXPEDITION_TYPES = ['expeditions', 'colis', 'offres', 'missions'];

/**
 * Suivi temps reel d'une seule expedition (page de detail / suivi).
 * Ne declenche `onUpdate` que si l'evenement concerne `expeditionId` — ou s'il
 * ne permet pas de le savoir (offres : mieux vaut un rechargement de trop).
 */
export function useRealtimeExpedition(expeditionId, onUpdate, enabled = true) {
  const handle = useCallback(
    (data, meta, eventType) => {
      const ids = expeditionIdsOf(data, meta);
      const refs = meta?.references || [];
      if (!expeditionId || ids.length === 0 || ids.includes(String(expeditionId)) || refs.includes(expeditionId)) {
        onUpdate?.(data, meta, eventType);
      }
    },
    [expeditionId, onUpdate]
  );

  useRealtimeUpdates(handle, { only: EXPEDITION_TYPES, enabled });
}

// Libelles des etapes du dernier kilometre (Mission/etape).
const MISSION_STEP_TOASTS = {
  enlevement_demarre: { title: 'Le livreur est en route pour récupérer votre colis', tone: 'info' },
  colis_recupere: { title: 'Le livreur a récupéré votre colis', tone: 'success' },
  colis_depose_agence_livreur: { title: 'Votre colis a été déposé à l’agence de départ', tone: 'success' },
  livraison_demarree: { title: 'Votre colis est en cours de livraison 🚚', tone: 'info' },
  colis_livre: { title: 'Votre colis a été livré 🎉', tone: 'success' },
};

// Commande concernee par un evenement marketplace : id de la commande, ou
// `commande_marketplace_id` pour une livraison / offre de livraison.
export const marketplaceCommandeIds = (data, meta) => {
  if (meta?.model === 'CommandeMarketplace') return (meta.ids?.length ? meta.ids : data.map((d) => d?.id)).map(String);
  return data
    .map((d) => d?.commande_marketplace_id ?? d?.commande?.id ?? d?.livraison_marketplace?.commande_marketplace_id)
    .filter(Boolean)
    .map(String);
};

/**
 * Evenements marketplace (commandes, livraisons, offres). Avec `commandeId`, ne
 * declenche `onUpdate` que pour cette commande (ou si l'evenement ne permet pas
 * de la determiner : mieux vaut un rechargement de trop qu'un ecran perime).
 */
export function useRealtimeMarketplace(commandeId, onUpdate, enabled = true) {
  const handle = useCallback(
    (data, meta, eventType) => {
      if (commandeId) {
        const ids = marketplaceCommandeIds(data, meta);
        if (ids.length && !ids.includes(String(commandeId))) return;
      }
      onUpdate?.(data, meta, eventType);
    },
    [commandeId, onUpdate]
  );

  useRealtimeUpdates(handle, { only: ['marketplace'], enabled });
}

// Role du client connecte dans la commande, quand le payload le permet.
const roleIn = (item, userId) => {
  const vendeur = item?.vendeur_id ?? item?.commande?.vendeur_id;
  const acheteur = item?.acheteur_id ?? item?.commande?.acheteur_id;
  if (userId && vendeur && String(vendeur) === String(userId)) return 'vendeur';
  if (userId && acheteur && String(acheteur) === String(userId)) return 'acheteur';
  return null;
};

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

// Ligne de l'ecran Notifications pour un evenement : type (icone/filtre) et lien.
function activityOf(eventType, item, role, expId, commandeId, step) {
  const exp = expId ? expeditionDetailPath(expId) : null;
  const seller = role === 'vendeur' || eventType.endsWith('paiement_declare');
  const order = commandeId ? (seller ? salePath(commandeId) : orderPath(commandeId)) : null;
  switch (eventType) {
    case 'expedition.status_changed': {
      const statut = item?.statut_expedition;
      return { kind: statut === 'refused' ? 'parcel_refused' : statut === 'accepted' ? 'parcel_accepted' : 'parcel_step', link: exp, targetId: expId };
    }
    case 'expedition.payment_confirmed': return { kind: 'parcel_payment', link: exp, targetId: expId };
    case 'expedition.tarif_recalculated': return { kind: 'parcel_price', link: exp, targetId: expId };
    case 'expedition.frais_annexes_updated': return { kind: 'parcel_fees', link: exp, targetId: expId };
    case 'payment_proof.confirmee': return { kind: 'parcel_payment', link: exp, targetId: expId };
    case 'payment_proof.rejetee': return { kind: 'parcel_refused', link: exp, targetId: expId };
    case 'expedition.delivered': return { kind: 'parcel_delivered', link: exp, targetId: expId };
    case 'mission.step': return { kind: step === 'colis_livre' ? 'parcel_delivered' : 'parcel_step', link: exp, targetId: expId };
    case 'colis.status_changed':
    case 'mission.published': return { kind: 'parcel_step', link: exp, targetId: expId };
    case 'marketplace.CommandeMarketplace.paiement_infirme':
    case 'marketplace.CommandeMarketplace.annulee':
    case 'marketplace.LivraisonMarketplace.refusee':
    case 'marketplace.LivraisonMarketplace.expiree':
      return { kind: 'order_alert', link: order, targetId: commandeId };
    default: return { kind: 'order', link: order, targetId: commandeId };
  }
}

// Sonnerie associee a un evenement : null = silencieux (pas de toast).
function soundFor(eventType, item, role) {
  switch (eventType) {
    case 'delivery_offer.received':
    case 'marketplace.LivraisonMarketplaceOffre.proposee':
      return null;
    case 'announcement.created':
      return 'default';
    case 'expedition.status_changed':
      return ['refused', 'cancelled'].includes(item?.statut_expedition) ? 'alert' : 'default';
    case 'marketplace.CommandeMarketplace.paiement_declare':
      return role === 'acheteur' ? null : 'default';
    case 'marketplace.CommandeMarketplace.payee':
      return role === 'vendeur' ? null : 'default';
    case 'marketplace.CommandeMarketplace.paiement_infirme':
      return role === 'vendeur' ? null : 'alert';
    case 'marketplace.CommandeMarketplace.annulee':
    case 'marketplace.LivraisonMarketplace.refusee':
    case 'marketplace.LivraisonMarketplace.expiree':
      return 'alert';
    case 'payment_proof.rejetee':
      return 'alert';
    case 'payment_proof.confirmee':
    case 'expedition.payment_confirmed':
    case 'expedition.tarif_recalculated':
    case 'expedition.frais_annexes_updated':
    case 'expedition.delivered':
    case 'colis.status_changed':
    case 'mission.published':
    case 'mission.step':
    case 'marketplace.CommandeMarketplace.livree':
    case 'marketplace.LivraisonMarketplace.assignee':
    case 'marketplace.LivraisonMarketplace.demarree':
      return 'default';
    default:
      return null;
  }
}

/**
 * Version avec notifications toast automatiques (sonner).
 */
export function useRealtimeWithNotifications(onUpdate, options = {}) {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const userId = useSelector((state) => state.auth.user?.id);

  const handle = useCallback(
    (data, meta, eventType) => {
      const item = data?.[0];
      const role = roleIn(item, userId);
      const commandeId = marketplaceCommandeIds(data, meta)[0];
      const open = (path) => (commandeId ? { label: 'Voir', onClick: () => navigate(path(commandeId)) } : undefined);

      const expId = expeditionIdsOf(data, meta)[0];
      const openExp = expId ? { label: 'Voir', onClick: () => navigate(expeditionDetailPath(expId)) } : undefined;
      const ref = item?.reference || meta?.references?.[0];

      // Chaque toast est aussi conserve dans l'ecran Notifications.
      const logged = (tone) => (title, opts = {}) => {
        dispatch(pushActivity({
          ...activityOf(eventType, item, role, expId, commandeId, item?.etape),
          titre: title,
          message: typeof opts.description === 'string' ? opts.description : '',
        }));
        return toast[tone](title, opts);
      };
      const say = { info: logged('info'), success: logged('success'), warning: logged('warning') };

      // Sonnerie en phase avec le toast affiche (aucune pour les evenements muets
      // ou destines a l'autre partie de la commande).
      const sound = soundFor(eventType, item, role);
      if (sound) playNotificationSound(sound);

      switch (eventType) {
        case 'expedition.status_changed': {
          const statut = item?.statut_expedition;
          if (statut === 'refused') say.warning(ref ? `Demande ${ref} refusée par l’agence` : 'Demande refusée par l’agence', { action: openExp, duration: 10000 });
          else if (statut === 'accepted') say.success(ref ? `Demande ${ref} acceptée par l’agence` : 'Demande acceptée par l’agence', { action: openExp });
          else {
            say.info(statut ? getStatutMeta(statut).label : 'Le statut de votre colis a été mis à jour', {
              description: ref ? `Expédition ${ref}` : undefined,
              action: openExp,
            });
          }
          break;
        }
        case 'expedition.payment_confirmed':
          say.success(item?.statut_paiement === 'paye' ? 'Paiement de votre expédition enregistré' : 'Paiement mis à jour', {
            description: ref ? `Expédition ${ref}` : undefined,
            action: openExp,
          });
          break;
        case 'mission.step': {
          const step = MISSION_STEP_TOASTS[item?.etape];
          if (step) say[step.tone](step.title, { action: openExp, duration: item?.etape === 'colis_livre' ? 10000 : undefined });
          break;
        }
        case 'expedition.tarif_recalculated': {
          // changes.montant_expedition = { from, to } (WEBSOCKETS.md).
          const montant = meta?.changes?.montant_expedition;
          const to = montant?.to ?? item?.montant_expedition;
          say.info('Le tarif de votre expédition a été ajusté après contrôle des colis', {
            description: [ref && `Expédition ${ref}`, to != null && `Nouveau montant : ${formatPrice(to, item?.devise_origine || undefined)}`].filter(Boolean).join(' · ') || undefined,
            action: openExp,
            duration: 10000,
          });
          break;
        }
        // Frais annexes (douane, assurance...) fixes ou modifies par le backoffice.
        // Frais annexes (douane, assurance...) fixes ou modifies par le backoffice
        // (PARCOURS_FRAIS_ANNEXES_CLIENT_API.md §1) : `frais_annexes` = montant a regler,
        // 0 = plus rien a payer ; un nouveau montant remet le statut a `en_attente`.
        case 'expedition.frais_annexes_updated': {
          const montant = num(item?.frais_annexes ?? meta?.changes?.frais_annexes?.to ?? meta?.changes?.frais_annexes);
          const money = montant > 0 ? formatPrice(montant, item?.devise_origine || undefined) : null;
          const detail = [ref && `Expédition ${ref}`, money && `Montant : ${money}`].filter(Boolean).join(' · ');
          if (montant === 0) {
            say.info('Plus de frais annexes à régler', { description: detail || undefined, action: openExp });
          } else {
            say.warning('Des frais annexes sont à régler', {
              description: [detail, 'Payez l’agence, puis déposez la preuve.'].filter(Boolean).join(' · '),
              action: openExp,
              duration: 12000,
            });
          }
          break;
        }
        // Decision de l'agence sur une preuve de paiement (§6).
        case 'payment_proof.confirmee':
          say.success('Paiement confirmé', {
            description: [ref && `Expédition ${ref}`, item?.objet_paiement && objectLabel(item.objet_paiement)].filter(Boolean).join(' · ') || undefined,
            action: openExp,
          });
          break;
        case 'payment_proof.rejetee':
          say.warning('Preuve de paiement rejetée', {
            description: [item?.motif_rejet && `Motif : ${item.motif_rejet}`, 'Vous pouvez déposer une nouvelle preuve.'].filter(Boolean).join(' · '),
            action: openExp,
            duration: 15000,
          });
          break;
        case 'expedition.delivered':
          say.success('Votre colis a ete livre 🎉');
          break;
        // Offres livreurs dépréciées (express à prix imposé) : plus de say.
        case 'delivery_offer.received':
          break;
        case 'colis.status_changed':
          say.info('Mise a jour du suivi de votre colis');
          break;
        case 'mission.published':
          say.info('Votre demande est diffusée aux livreurs', { description: 'Le premier livreur disponible prendra la course.' });
          break;

        // --- Marketplace : commandes ---------------------------------------
        case 'marketplace.CommandeMarketplace.paiement_declare':
          if (role !== 'acheteur') {
            say.info('Paiement déclaré par un acheteur', { description: 'Vérifiez la réception puis confirmez.', action: open(salePath) });
          }
          break;
        case 'marketplace.CommandeMarketplace.payee':
          if (role !== 'vendeur') {
            say.success('Paiement confirmé par le vendeur', { description: 'Choisissez maintenant votre mode de livraison.', duration: 10000, action: open(orderPath) });
          }
          break;
        case 'marketplace.CommandeMarketplace.paiement_infirme':
          if (role !== 'vendeur') {
            say.warning('Paiement non reçu par le vendeur', {
              description: 'Vous devez re-déclarer un paiement.',
              duration: 10000,
              action: open(orderPath),
            });
          }
          break;
        case 'marketplace.CommandeMarketplace.annulee':
          say.warning(role === 'vendeur' ? 'Une commande a été annulée' : 'Votre commande a été annulée', {
            description: item?.motif_annulation || undefined,
            action: open(role === 'vendeur' ? salePath : orderPath),
          });
          break;
        case 'marketplace.CommandeMarketplace.livree':
          say.success(role === 'vendeur' ? 'Vente livrée 🎉' : 'Commande livrée 🎉', {
            action: open(role === 'vendeur' ? salePath : orderPath),
          });
          break;

        // --- Marketplace : livraisons ---------------------------------------
        case 'marketplace.LivraisonMarketplace.assignee':
          if (role === 'acheteur') {
            say.success('Un livreur prend en charge votre commande', { description: 'Gardez votre code de remise.', action: open(orderPath) });
          } else {
            say.success('Un livreur a accepté la livraison', { action: open(salePath) });
          }
          break;
        case 'marketplace.LivraisonMarketplace.refusee':
        case 'marketplace.LivraisonMarketplace.expiree':
          say.warning(meta.action === 'expiree' ? 'Le livreur n’a pas répondu à temps' : 'Le livreur a refusé la livraison', {
            description: 'Désignez un autre livreur pour cette vente.',
            duration: 10000,
            action: open(salePath),
          });
          break;
        case 'marketplace.LivraisonMarketplace.demarree':
          if (role === 'vendeur') say.info('Le livreur a récupéré l’article', { action: open(salePath) });
          else say.info('Votre commande est en route 🚚', { action: open(orderPath) });
          break;
        // Annonce du backoffice : on recharge l'historique serveur (la notification
        // y est deja) au lieu d'ajouter une ligne locale en double.
        case 'announcement.created':
          dispatch(fetchServerNotifications());
          toast.info(item?.titre || 'Nouvelle annonce TourShop', {
            action: { label: 'Voir', onClick: () => navigate(ROUTES.NOTIFICATIONS) },
            duration: 8000,
          });
          break;
        // Offres livreurs supprimées (livraison en 3 modes à prix fixé) : rien à afficher.
        case 'marketplace.LivraisonMarketplaceOffre.proposee':
          break;
        default:
          break;
      }
      onUpdate?.(data, meta, eventType);
    },
    [onUpdate, navigate, userId, dispatch]
  );

  return useRealtimeUpdates(handle, options);
}

export default useRealtimeUpdates;

import { createSlice, createAsyncThunk, createSelector } from '@reduxjs/toolkit';
import notificationService from '../../services/notificationService';
import { logout, sessionExpired } from './authSlice';
import { fetchExpeditions, fetchExpeditionStats } from './expeditionSlice';
import { loadJson, saveJson } from '../persist';
import { PICKUP_CODE_KIND } from '../../utils/pickupCode';
import {
  ROUTES, expeditionDetailPath, orderPath, salePath,
} from '../../routes';

// Deux sources reunies dans l'ecran Notifications :
//  - server : historique persiste (GET /expedition/client/notifications), partage entre
//             appareils et marquable lu cote API. Route demandee au backend
//             (/expedition/client/notifications, user-parcour/api-client-livreur.md) ;
//             si la route est absente (404/405), `server.available` passe a false.
//  - items  : fil local alimente par le WebSocket et les push recus app ouverte,
//             conserve sur l'appareil (50 derniers) et vide a la deconnexion.

export const ACTIVITY_KEY = 'client_activite';
const MAX_ITEMS = 50;
const DUPLICATE_MS = 30 * 1000; // meme evenement relaye par le WebSocket ET le push

// --- Types de notification -> forme commune { kind, titre, message, link } ----

// `data.type` documente (api-client-livreur.md, « Types de notification client »).
const TYPE_KIND = {
  // Annonce diffusee par le backoffice (api-annonces-client-livreur.md).
  annonce: 'announcement',
  demande_acceptee: 'parcel_accepted',
  demande_refusee: 'parcel_refused',
  expedition_annulee: 'parcel_refused',
  expedition_controlled: 'parcel_price',
  frais_annexes_updated: 'parcel_fees',
  colis_receptionne_depart: 'parcel_received',
  colis_livre: 'parcel_delivered',
  // Comptes rattachés par téléphone (client-app-expeditions-rattachees.md §4).
  otp_pickup: PICKUP_CODE_KIND,
  code_livraison_domicile: 'parcel_step',
  agence_destination_assignee: 'parcel_step',
  departed: 'parcel_step',
  tracking_available: 'parcel_step',
  ready_for_pickup: 'parcel_received',
  blocked: 'parcel_refused',
  unblocked: 'parcel_step',
  livraison_demarree: 'parcel_step',
  collected: 'parcel_delivered',
  livreur_assigne_enlevement: 'parcel_step',
  enlevement_demarre: 'parcel_step',
  colis_recupere: 'parcel_step',
  colis_depose_agence_livreur: 'parcel_step',
  facture_disponible: 'parcel_price',
};

const KIND_RULES = [
  [/otp_pickup|code de retrait/, PICKUP_CODE_KIND],
  // Avant la règle « bloqué » des abonnements.
  [/colis (d[ée])?bloqu/, 'parcel_step'],
  [/colis_receptionne|receptionn|re[cç]u.*agence/, 'parcel_received'],
  [/controlled|contr[ôo]l[ée]|montant r[ée]vis/, 'parcel_price'],
  [/livr[ée]e?(?![a-z])|colis_livre|delivered/, 'parcel_delivered'],
  [/frais.?annexe/, 'parcel_fees'],
  [/refus|rejet|demande_refusee/, 'parcel_refused'],
  [/parrain|bonus/, 'referral'],
  [/abonnement.*(bloqu|suspendu)|bloqu/, 'subscription_blocked'],
  [/abonnement|echeance|échéance/, 'subscription'],
  [/annul|expir|non re[cç]u/, 'order_alert'],
  [/commande|marketplace|vente|achat/, 'order'],
  [/paiement|payee|pay[ée]/, 'parcel_payment'],
  [/tarif/, 'parcel_price'],
  [/accept/, 'parcel_accepted'],
  [/colis|exp[ée]dition|livreur|mission|enl[eè]vement/, 'parcel_step'],
];

export const kindFromText = (text) => {
  const s = String(text || '').toLowerCase();
  return KIND_RULES.find(([re]) => re.test(s))?.[1] || 'info';
};

const linkOf = (cible, kind) => {
  const type = String(cible?.type || '').toLowerCase();
  if (cible?.id && type.includes('expedition')) return expeditionDetailPath(cible.id);
  if (cible?.id && type.includes('commande')) return orderPath(cible.id);
  if (cible?.id && type.includes('mission')) return expeditionDetailPath(cible.id);
  if (type.includes('parrainage') || kind === 'referral') return ROUTES.PROFILE_REFERRAL;
  if (type.includes('echeance') || type.includes('abonnement') || kind.startsWith('subscription')) return ROUTES.MARKETPLACE_SUBSCRIPTION;
  return null;
};

export const mapServerNotification = (n) => {
  // Champs sous `data` (notification Laravel) ou à plat.
  const data = n?.data || n || {};
  const signature = `${data.type || ''} ${n?.type || ''} ${data.titre || data.title || ''}`.replace(/[\\]/g, ' ');
  let kind = TYPE_KIND[data.type] || kindFromText(signature);
  // Repli sur le type de cible quand le texte ne suffit pas.
  if (kind === 'info') {
    const type = String(data.cible?.type || '').toLowerCase();
    if (type.includes('expedition') || type.includes('mission')) kind = 'parcel_step';
    else if (type.includes('commande')) kind = 'order';
  }
  return {
    id: `srv-${n.id}`,
    serverId: n.id,
    server: true,
    kind,
    titre: data.titre || data.title || 'Notification',
    message: data.message || data.body || data.motif || '',
    link: data.type === 'facture_disponible' ? ROUTES.PROFILE_INVOICES : data.url || linkOf(data.cible, kind),
    targetId: data.cible?.id ?? null,
    date: n.created_at,
    lue: Boolean(n.read_at),
  };
};

// Lien d'une commande marketplace selon le role du client dans la commande.
export const marketplaceLink = (id, asSeller) => (id ? (asSeller ? salePath(id) : orderPath(id)) : null);

const message = (err, fallback) => err.response?.data?.message || fallback;
// Routes pas encore deployees cote backend : pas une erreur a montrer.
const isMissingRoute = (err) => [404, 405, 501].includes(err.response?.status);

// Nouvelle notification serveur non lue sur une expedition (acceptee, refusee,
// montant revise, frais annexes, recue a l'agence, livree) : on recharge les
// envois et les compteurs pour que listes et details soient a jour.
const EXPEDITION_KINDS = new Set(['parcel_accepted', 'parcel_refused', 'parcel_price', 'parcel_fees', 'parcel_received', 'parcel_delivered', 'parcel_step', PICKUP_CODE_KIND]);

export const fetchServerNotifications = createAsyncThunk(
  'notifications/fetchServer',
  async ({ page = 1 } = {}, { getState, dispatch, rejectWithValue }) => {
    try {
      const p = await notificationService.fetchPage(page);
      const list = Array.isArray(p) ? p : p?.data ?? [];
      const items = list.map(mapServerNotification);
      if (page === 1) {
        const { server } = getState().notifications;
        if (server.loaded) {
          const known = new Set(server.items.map((n) => n.id));
          if (items.some((n) => !n.lue && !known.has(n.id) && EXPEDITION_KINDS.has(n.kind))) {
            dispatch(fetchExpeditions());
            dispatch(fetchExpeditionStats());
          }
        }
      }
      return {
        items, page: p?.current_page ?? page, lastPage: p?.last_page ?? 1, available: true,
      };
    } catch (err) {
      if (isMissingRoute(err)) return { items: [], page: 1, lastPage: 1, available: false };
      return rejectWithValue(message(err, 'Impossible de charger vos notifications.'));
    }
  }
);

export const markServerNotificationRead = createAsyncThunk(
  'notifications/markServerRead',
  async (serverId, { rejectWithValue }) => {
    try {
      await notificationService.markRead(serverId);
      return serverId;
    } catch (err) {
      if (isMissingRoute(err)) return serverId;
      return rejectWithValue(message(err, 'Action impossible.'));
    }
  }
);

export const deleteServerNotification = createAsyncThunk(
  'notifications/deleteServer',
  async (serverId, { rejectWithValue }) => {
    try {
      await notificationService.remove(serverId);
      return serverId;
    } catch (err) {
      if (err.response?.status === 404) return serverId;
      return rejectWithValue(message(err, 'Suppression impossible.'));
    }
  }
);

export const markAllServerNotificationsRead = createAsyncThunk(
  'notifications/markAllServerRead',
  async (_, { rejectWithValue }) => {
    try {
      await notificationService.markAllRead();
      return true;
    } catch (err) {
      if (isMissingRoute(err)) return true;
      return rejectWithValue(message(err, 'Action impossible.'));
    }
  }
);

const emptyServer = () => ({
  items: [], page: 1, lastPage: 1, status: 'idle', error: null, loaded: false, available: true,
});

const notificationsSlice = createSlice({
  name: 'notifications',
  initialState: {
    items: loadJson(ACTIVITY_KEY, []),
    server: emptyServer(),
  },
  reducers: {
    // payload : { kind, titre, message?, link?, targetId? }
    pushActivity: {
      reducer(state, action) {
        const item = action.payload;
        const at = Date.parse(item.date);
        // Meme titre a quelques secondes pres (WebSocket + push) : une seule ligne.
        const duplicate = state.items.some((n) => n.titre === item.titre
          && Math.abs(Date.parse(n.date) - at) < DUPLICATE_MS);
        if (duplicate) return;
        state.items = [item, ...state.items].slice(0, MAX_ITEMS);
        saveJson(ACTIVITY_KEY, state.items);
      },
      prepare(item) {
        return {
          payload: {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            date: new Date().toISOString(),
            lue: false,
            ...item,
          },
        };
      },
    },
    markAllRead(state) {
      state.items = state.items.map((n) => ({ ...n, lue: true }));
      saveJson(ACTIVITY_KEY, state.items);
    },
    markRead(state, action) {
      const item = state.items.find((n) => n.id === action.payload);
      if (item) item.lue = true;
      saveJson(ACTIVITY_KEY, state.items);
    },
    removeActivity(state, action) {
      state.items = state.items.filter((n) => n.id !== action.payload);
      saveJson(ACTIVITY_KEY, state.items);
    },
    clearActivity(state) {
      state.items = [];
      saveJson(ACTIVITY_KEY, state.items);
    },
  },
  extraReducers: (builder) => {
    const reset = (state) => {
      state.items = [];
      state.server = emptyServer();
      saveJson(ACTIVITY_KEY, []);
    };
    builder
      // Le fil appartient au compte : vide a la deconnexion / session expiree.
      .addCase(logout.fulfilled, reset)
      .addCase(sessionExpired, reset)
      .addCase(fetchServerNotifications.pending, (state) => { state.server.status = 'loading'; state.server.error = null; })
      .addCase(fetchServerNotifications.fulfilled, (state, action) => {
        const {
          items, page, lastPage, available,
        } = action.payload;
        state.server = {
          items: page > 1 ? [...state.server.items, ...items.filter((n) => !state.server.items.some((o) => o.id === n.id))] : items,
          page, lastPage, status: 'idle', error: null, loaded: true, available,
        };
      })
      .addCase(fetchServerNotifications.rejected, (state, action) => {
        state.server.status = 'error';
        state.server.error = action.payload;
        state.server.loaded = true;
      })
      .addCase(markServerNotificationRead.pending, (state, action) => {
        const item = state.server.items.find((n) => n.serverId === action.meta.arg);
        if (item) item.lue = true;
      })
      // Suppression optimiste ; en cas d'echec, la liste est rechargee par l'ecran.
      .addCase(deleteServerNotification.pending, (state, action) => {
        state.server.items = state.server.items.filter((n) => n.serverId !== action.meta.arg);
      })
      .addCase(markAllServerNotificationsRead.pending, (state) => {
        state.server.items = state.server.items.map((n) => ({ ...n, lue: true }));
      });
  },
});

export const {
  pushActivity, markAllRead, markRead, clearActivity, removeActivity,
} = notificationsSlice.actions;

// Fil unifie, sans doublon : un evenement local qui a aussi produit une
// notification serveur (meme cible, a 3 min pres) n'est affiche qu'une fois.
const DEDUPE_MS = 3 * 60 * 1000;
export const selectActivityFeed = createSelector(
  [(state) => state.notifications.items, (state) => state.notifications.server.items],
  (items, serverItems) => {
    const local = items.filter((a) => !a.targetId || !serverItems.some((s) => (
      String(s.targetId) === String(a.targetId)
      // Un nouveau code de retrait ne doit pas être masqué par le précédent.
      && (a.kind !== PICKUP_CODE_KIND || s.message === a.message)
      && Math.abs(Date.parse(s.date) - Date.parse(a.date)) < DEDUPE_MS
    )));
    return [...serverItems, ...local].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  }
);

export const selectUnreadCount = (state) => selectActivityFeed(state).filter((n) => !n.lue).length;
export default notificationsSlice.reducer;

import { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Truck,
  Package,
  User,
  MapPin,
  Building2,
  Boxes,
  Ban,
  AlertTriangle,
  MessageCircle,
  Route,
  Copy,
  LogIn,
  Clock,
  Pencil,
} from 'lucide-react';
import { toast } from 'sonner';
import { openAuthSheet } from '../../store/slices/uiSlice';
import TopBar from '../../components/common/TopBar';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import EmptyState from '../../components/common/EmptyState';
import BottomSheet from '../../components/common/BottomSheet';
import TrackingTimeline from '../../components/expedition/TrackingTimeline';
import ExpeditionStatusBadge from '../../components/expedition/ExpeditionStatusBadge';
import DeliverySection from '../../components/expedition/DeliverySection';
import PaymentSection from '../../components/expedition/PaymentSection';
import EditContactForm from '../../components/expedition/EditContactForm';
import RatingSection from '../../components/expedition/RatingSection';
import InvoiceDownloadButton from '../../components/invoice/InvoiceDownloadButton';
import expeditionService from '../../services/expeditionService';
import { useRealtimeExpedition } from '../../hooks/useRealtimeUpdates';
import { cancelExpedition, resetCancelState } from '../../store/slices/expeditionSlice';
import { formatDate, formatDateTime, formatExpeditionPrice } from '../../utils/format';
import { getPromo } from '../../utils/promo';
import { EN_COURS_STATUSES, getStatutMeta, getTypeLabel, isBeforeDeparture, isImmediateCancel } from '../../utils/expeditionStatus';
import { BoxArt, LiveDot } from '../../components/illustrations';
import { ROUTES } from '../../routes';
import PickupCode from '../../components/expedition/PickupCode';
import { fetchServerNotifications, selectActivityFeed } from '../../store/slices/notificationsSlice';
import { isCreator, isRecipient } from '../../utils/shipmentRole';
import { recipientMission } from '../../utils/received';
import { extractPickupCode, PICKUP_CODE_KIND } from '../../utils/pickupCode';
import { expeditionDetailPath } from '../../routes';

const val = (v) => (v === null || v === undefined || v === '' ? null : v);

// L'API renvoie soit un objet imbriqué `expediteur: { ... }`, soit des champs
// plats `expediteur_nom_prenom`, etc. — on gère les deux.
const contact = (exp, who) => {
  const nested = exp?.[who];
  const flat = (k) => exp?.[`${who}_${k}`];
  const get = (k) => val(nested?.[k]) ?? val(flat(k));
  return {
    nom: get('nom_prenom'),
    telephone: get('telephone'),
    email: get('email'),
    adresse: get('adresse'),
    ville: get('ville'),
    quartier: get('quartier'),
    codePostal: get('code_postal'),
    societe: get('societe'),
    etat: get('etat'),
  };
};

// `tint` : pastille d'icône du kit visuel (une couleur par type d'information).
function Section({ icon, title, children, right, tint = 'bg-primary-100 text-primary-600' }) {
  return (
    <section className="card p-4">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`icon-tile h-9 w-9 rounded-xl ${tint}`}>{icon}</span>
          <h2 className="font-heading text-[15px] font-semibold text-surface-900">{title}</h2>
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value }) {
  if (!val(value)) return null;
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="shrink-0 text-surface-500">{label}</span>
      <span className="text-right font-medium text-surface-800">{value}</span>
    </div>
  );
}

function ContactBlock({ person }) {
  const lines = [
    person.societe,
    person.adresse,
    [person.quartier, person.ville].filter(Boolean).join(', '),
    [person.codePostal, person.etat].filter(Boolean).join(' '),
  ].filter((l) => val(l));

  return (
    <div className="space-y-2 text-sm">
      <p className="font-semibold text-surface-900">{person.nom || '—'}</p>
      {person.telephone && <p className="text-surface-600">{person.telephone}</p>}
      {person.email && <p className="text-surface-600">{person.email}</p>}
      {lines.length > 0 && (
        <p className="text-surface-500">{lines.join(' · ')}</p>
      )}
    </div>
  );
}

function ColisItem({ colis, index, expedition }) {
  const dims = [colis.longueur, colis.largeur, colis.hauteur].map(Number);
  const hasDims = dims.some((d) => d > 0);
  const articles = colis.articles ?? [];
  return (
    <div className="rounded-2xl bg-surface-50 p-3">
      <div className="flex items-center gap-3">
        <BoxArt size={40} />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-surface-900">
          {colis.code_colis || `Colis ${index + 1}`}
        </p>
        {val(colis.poids) && (
          <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-surface-700 shadow-card">{colis.poids} kg</span>
        )}
      </div>
      <div className="ml-[52px] mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-surface-500">
        {hasDims && <span>{dims.map((d) => d || 0).join(' × ')} cm</span>}
        {Number(colis.prix_emballage) > 0 && (
          <span>Emballage : {formatExpeditionPrice(colis.prix_emballage, expedition)}</span>
        )}
        {Number(colis.prix_estimation) > 0 && (
          <span>Estimation : {formatExpeditionPrice(colis.prix_estimation, expedition)}</span>
        )}
        {articles.length > 0 && <span>{articles.length} article(s)</span>}
      </div>
      {colis.photo_url && (
        <a href={colis.photo_url} target="_blank" rel="noreferrer" className="mt-2 block overflow-hidden rounded-lg bg-surface-50">
          <img src={colis.photo_url} alt={`Photo du ${colis.code_colis || `colis ${index + 1}`}`} className="max-h-48 w-full object-cover" loading="lazy" />
        </a>
      )}
    </div>
  );
}

export default function ExpeditionDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const { cancelStatus, cancelError } = useSelector((state) => state.expeditions);
  const isAuthenticated = useSelector((state) => state.auth.isAuthenticated);

  const user = useSelector((state) => state.auth.user);
  const feed = useSelector(selectActivityFeed);
  const [exp, setExp] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [motif, setMotif] = useState('');
  const [editing, setEditing] = useState(null); // 'expediteur' | 'destinataire'

  // Temps reel (canal client.{id}) : statut, paiement, etapes du livreur.
  // Rechargement silencieux du detail, et des missions via `liveTick`.
  const [liveTick, setLiveTick] = useState(0);
  useRealtimeExpedition(id, useCallback(() => {
    expeditionService.clientShow(id).then((res) => setExp(res.data ?? res)).catch(() => {});
    setLiveTick((t) => t + 1);
  }, [id]));

  // Après une demande d'enlèvement / de livraison : le total à régler change.
  const refreshExpedition = useCallback(() => {
    expeditionService.clientShow(id).then((res) => setExp(res.data ?? res)).catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    setNotFound(false);
    expeditionService
      .clientShow(id)
      .then((res) => {
        if (alive) setExp(res.data ?? res);
      })
      .catch(() => {
        if (alive) setNotFound(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, isAuthenticated]);

  // Le code de retrait arrive par notification : relu à l'ouverture de la fiche.
  useEffect(() => {
    if (isAuthenticated) dispatch(fetchServerNotifications());
  }, [dispatch, isAuthenticated, liveTick]);

  const openSheet = () => {
    dispatch(resetCancelState());
    setMotif('');
    setSheetOpen(true);
  };
  const closeSheet = () => {
    setSheetOpen(false);
    setMotif('');
    dispatch(resetCancelState());
  };

  const handleCancel = async () => {
    if (motif.trim().length < 3) {
      toast.error('Indiquez un motif (3 caractères minimum).');
      return;
    }
    const result = await dispatch(cancelExpedition({ id, motif: motif.trim() }));
    if (!cancelExpedition.fulfilled.match(result)) {
      // 404 / 409 : le statut a changé entre-temps, la fiche est rechargée.
      refreshExpedition();
      return;
    }
    setExp((prev) => ({ ...prev, ...result.payload }));
    refreshExpedition();
    toast.success(
      result.payload?.statut_expedition === 'cancelled'
        ? 'Votre expédition a été annulée.'
        : "Demande d'annulation envoyée. Elle doit être validée."
    );
    closeSheet();
  };

  if (!isAuthenticated) {
    return (
      <div>
        <TopBar title="Détail de l'expédition" back />
        <div className="page-container py-10">
          <EmptyState
            icon={LogIn}
            title="Connectez-vous pour voir cette expédition"
            description="Le suivi et les détails d'un envoi sont réservés à votre compte."
            action={(
              <button type="button" className="btn-primary" onClick={() => dispatch(openAuthSheet({ mode: 'login', reason: 'default' }))}>
                Se connecter
              </button>
            )}
          />
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div>
        <TopBar title="Détail de l'expédition" back />
        <LoadingSpinner label="Chargement du détail..." />
      </div>
    );
  }

  if (notFound || !exp) {
    return (
      <div>
        <TopBar title="Détail de l'expédition" back />
        <div className="page-container py-10">
          <EmptyState
            icon={AlertTriangle}
            title="Expédition introuvable"
            description="Cette demande n'existe pas ou ne vous appartient pas."
            action={
              <Link to={ROUTES.EXPEDITION_HISTORY} className="btn-primary">
                Retour à mes colis
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const rawStatut = exp.statut_expedition ?? exp.statut ?? exp.statut_colis;
  const statut = getStatutMeta(rawStatut);
  const beforeDeparture = isBeforeDeparture(rawStatut);
  const cancelPending = exp.demande_annulation_statut === 'en_attente' && rawStatut !== 'cancelled';
  const cancelRejected = exp.demande_annulation_statut === 'rejetee' && rawStatut !== 'cancelled';
  const creator = isCreator(exp, user);
  const recipient = isRecipient(exp);
  const role = creator ? 'creator' : recipient ? 'recipient' : 'sender';
  const cancelable = creator && beforeDeparture && !cancelPending;
  // Fil trié du plus récent au plus ancien ; inutile une fois le colis retiré.
  const otp = recipient && rawStatut !== 'termined'
    ? feed.find((n) => n.kind === PICKUP_CODE_KIND && (String(n.targetId) === String(id) || n.link === expeditionDetailPath(id)))
    : null;
  const otpCode = otp ? extractPickupCode(otp.message) : null;
  const driverMission = recipient ? recipientMission(exp) : null;
  const immediate = isImmediateCancel(rawStatut);
  const editButton = (who) => creator && beforeDeparture && (
    <button
      type="button"
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary-50 px-3 text-xs font-semibold text-primary-700"
      onClick={() => setEditing(who)}
    >
      <Pencil size={13} aria-hidden="true" /> Modifier
    </button>
  );
  const alreadyClosed = ['cancelled', 'refused', 'termined'].includes(rawStatut);
  const expediteur = contact(exp, 'expediteur');
  const destinataire = contact(exp, 'destinataire');
  const villeDep = val(expediteur.ville) || val(exp.ville_depart) || val(exp.agence?.ville);
  const villeDest = val(destinataire.ville) || val(exp.ville_destination);
  const colis = exp.colis ?? [];
  const closedWithoutDelivery = rawStatut === 'cancelled' || rawStatut === 'refused';
  const agencePhone = val(exp.agence?.telephone) ? String(exp.agence.telephone).replace(/\D/g, '') : null;

  return (
    <div>
      <TopBar title="Détail de l'expédition" back />

      <div className="page-container space-y-3 py-4">
        {/* En-tête */}
        <div className="card overflow-hidden">
          <div className="brand-gradient p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-wide text-white/70">Référence</p>
                <p className="truncate text-lg font-bold">{exp.reference || '—'}</p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">
                {EN_COURS_STATUSES.includes(rawStatut) && <LiveDot className="bg-shop-300" />}
                {statut.label}
              </span>
            </div>
            <p className="mt-3 font-heading text-2xl font-extrabold">
              {formatExpeditionPrice(exp.montant_expedition, exp)}
              {getPromo(exp) && <span className="ml-2 text-sm font-medium text-white/60 line-through">{formatExpeditionPrice(getPromo(exp).avant, exp)}</span>}
            </p>
            <p className="text-xs text-white/70">
              {getTypeLabel(exp.type_expedition)} · créée le {formatDate(exp.created_at)}
            </p>
          </div>

          <div className="flex items-center gap-2.5 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-caption text-surface-500">Départ</p>
              <p className="truncate text-[15px] font-semibold text-surface-900">{villeDep || exp.code_pays_depart || '—'}</p>
            </div>
            <div className="flex flex-1 items-center gap-1 text-primary-600" aria-hidden="true">
              <span className="flex-1 border-t-2 border-dashed border-primary-200" />
              <Truck size={19} strokeWidth={2.2} />
              <span className="flex-1 border-t-2 border-dashed border-surface-300" />
            </div>
            <div className="min-w-0 flex-1 text-right">
              <p className="text-caption text-surface-500">Arrivée</p>
              <p className="truncate text-[15px] font-semibold text-surface-900">{villeDest || exp.code_pays_destination || '—'}</p>
            </div>
          </div>
        </div>

        {otpCode && <PickupCode key={otp.id} code={otpCode} date={otp.date} />}

        {exp.mon_role && (
          <p className={`rounded-xl px-3 py-2.5 text-center text-xs font-semibold ${recipient ? 'bg-orange-50 text-amber-800' : 'bg-primary-50 text-primary-700'}`}>
            {recipient ? 'Ce colis vous est destiné' : creator ? 'Vous envoyez ce colis' : 'Vous êtes l’expéditeur de ce colis'}
          </p>
        )}

        {!closedWithoutDelivery && (
          <InvoiceDownloadButton expedition={exp} className="btn-secondary w-full" />
        )}

        {cancelPending && (
          <div className="card border border-amber-200 bg-amber-50 p-4" role="status">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-800">
              <Clock size={15} /> Annulation en cours de traitement
            </div>
            {val(exp.demande_annulation_motif) && (
              <p className="mt-1 text-sm text-amber-800">Motif : {exp.demande_annulation_motif}</p>
            )}
            {val(exp.demande_annulation_le) && (
              <p className="mt-0.5 text-xs text-amber-700">Demandée le {formatDateTime(exp.demande_annulation_le)}</p>
            )}
          </div>
        )}

        {cancelRejected && (
          <div className="card border border-red-100 bg-red-50/50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-700">
              <Ban size={15} /> Votre demande d'annulation a été refusée
            </div>
            {val(exp.motif_annulation) && (
              <p className="mt-1 text-sm text-red-600">Motif du refus : {exp.motif_annulation}</p>
            )}
          </div>
        )}

        {rawStatut === 'cancelled' && (
          <div className="card border border-red-100 bg-red-50/50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-700">
              <Ban size={15} /> Demande annulée
            </div>
            {val(exp.motif_annulation) && (
              <p className="mt-1 text-sm text-red-600">Motif : {exp.motif_annulation}</p>
            )}
            {val(exp.date_annulation) && (
              <p className="mt-0.5 text-xs text-red-500">Le {formatDateTime(exp.date_annulation)}</p>
            )}
          </div>
        )}

        {/* Demande refusée par l'agence (notification `demande_refusee`, motif
            inclus — NOTIFICATIONS_A_INTEGRER.md famille 6). Nom du champ motif
            non documenté : lecture défensive. */}
        {rawStatut === 'refused' && (
          <div className="card border border-red-100 bg-red-50/50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-700">
              <Ban size={15} /> Demande refusée par l'agence
            </div>
            {val(exp.motif_refus ?? exp.motif_rejet ?? exp.motif_annulation) && (
              <p className="mt-1 text-sm text-red-600">Motif : {exp.motif_refus ?? exp.motif_rejet ?? exp.motif_annulation}</p>
            )}
            <p className="mt-1 text-xs text-red-500">Vous pouvez créer une nouvelle demande auprès d'une autre agence.</p>
          </div>
        )}

        {!closedWithoutDelivery && (
          <Section icon={<Route size={17} />} title="Suivi" right={<ExpeditionStatusBadge statut={rawStatut} />}>
            {/* Code de suivi (livraison directe) : renseigné au départ de l'expédition. */}
            {val(exp.code_suivi_expedition) && (
              <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-surface-50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-caption text-surface-500">Code de suivi</p>
                  <p className="truncate font-mono text-sm font-semibold text-surface-900">{exp.code_suivi_expedition}</p>
                </div>
                <button
                  type="button"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-surface-600 ring-1 ring-surface-200"
                  aria-label="Copier le code de suivi"
                  onClick={() => {
                    navigator.clipboard?.writeText(String(exp.code_suivi_expedition))
                      .then(() => toast.success('Code de suivi copié'))
                      .catch(() => toast.error('Copie impossible'));
                  }}
                >
                  <Copy size={16} aria-hidden="true" />
                </button>
              </div>
            )}
            <TrackingTimeline expedition={exp} />
          </Section>
        )}

        {!closedWithoutDelivery && <DeliverySection expedition={exp} role={role} refreshKey={liveTick} onChanged={refreshExpedition} />}

        {/* Destinataire : uniquement le paiement du livreur qu'il a demandé. */}
        {!closedWithoutDelivery && (!recipient || exp.livraison_payee_par_destinataire || driverMission) && (
          <PaymentSection
            expedition={exp}
            refreshKey={liveTick}
            viewer={recipient ? 'destinataire' : 'client'}
            attached={!creator}
            driverMission={driverMission}
          />
        )}

        <Section icon={<Building2 size={17} />} title="Agence de départ" tint="bg-teal-100 text-teal-600">
          <p className="text-sm font-semibold text-surface-900">
            {exp.agence?.nom_agence || '—'}
          </p>
          {val(exp.agence?.ville) && (
            <p className="text-sm text-surface-500">
              {[exp.agence.adresse, exp.agence.ville, exp.agence.pays].filter(Boolean).join(', ')}
            </p>
          )}
          {agencePhone && (
            <a
              href={`https://wa.me/${agencePhone}?text=${encodeURIComponent(`Bonjour, je vous contacte au sujet de l'expédition ${exp.reference || ''}.`)}`}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary mt-3 w-full"
            >
              <MessageCircle size={16} /> Discuter avec l'agence sur WhatsApp
            </a>
          )}
        </Section>

        <Section icon={<User size={17} />} title="Expéditeur" tint="bg-violet-100 text-violet-700" right={editButton('expediteur')}>
          <ContactBlock person={expediteur} />
        </Section>

        <Section icon={<MapPin size={17} />} title="Destinataire" tint="bg-orange-100 text-amber-700" right={editButton('destinataire')}>
          <ContactBlock person={destinataire} />
        </Section>

        <Section
          icon={<Boxes size={16} />}
          title="Colis"
          right={<span className="text-xs text-surface-500">{colis.length} colis</span>}
        >
          {colis.length === 0 ? (
            <p className="text-sm text-surface-500">Aucun détail de colis.</p>
          ) : (
            <div className="space-y-2">
              {colis.map((c, i) => (
                <ColisItem key={c.code_colis || i} colis={c} index={i} expedition={exp} />
              ))}
            </div>
          )}
        </Section>

        {rawStatut === 'termined' && <RatingSection expeditionId={exp.id} canRate={creator} />}

        <Section icon={<Package size={17} />} title="Récapitulatif" tint="bg-shop-100 text-shop-700">
          <div className="divide-y divide-surface-100">
            <Row label="Type" value={getTypeLabel(exp.type_expedition)} />
            <Row label="Statut" value={statut.label} />
            <Row label="Montant" value={formatExpeditionPrice(exp.montant_expedition, exp)} />
            <Row label="Remise promo" value={getPromo(exp) ? `−${formatExpeditionPrice(getPromo(exp).remise, exp)}` : null} />
            <Row
              label="Paiement"
              value={exp.statut_paiement === 'paye' ? 'Payé' : val(exp.statut_paiement) ? (Number(exp.montant_paye) > 0 ? 'Partiellement payé' : 'Non payé') : null}
            />
            <Row label="Mode de paiement" value={exp.is_paiement_credit ? 'À crédit (paiement différé)' : null} />
            <Row label="Créée le" value={formatDateTime(exp.created_at)} />
          </div>
        </Section>

        {cancelable && (
          <button
            type="button"
            className="btn-secondary w-full border-red-200 text-red-600"
            onClick={openSheet}
          >
            <Ban size={16} /> {immediate ? 'Annuler cette demande' : "Demander l'annulation"}
          </button>
        )}

        {creator && !beforeDeparture && !alreadyClosed && (
          <p className="rounded-xl bg-surface-100 px-3 py-2.5 text-center text-xs text-surface-500">
            Cette demande est en cours de traitement et ne peut plus être annulée.
          </p>
        )}
      </div>

      <BottomSheet
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing === 'destinataire' ? 'Modifier le destinataire' : "Modifier l'expéditeur"}
      >
        {editing && (
          <EditContactForm
            key={editing}
            expeditionId={exp.id}
            who={editing}
            person={editing === 'destinataire' ? destinataire : expediteur}
            onSaved={(updated) => {
              if (updated) setExp((prev) => ({ ...prev, ...updated }));
              refreshExpedition();
              setEditing(null);
            }}
            onStale={refreshExpedition}
          />
        )}
      </BottomSheet>

      <BottomSheet open={sheetOpen} onClose={closeSheet} title={immediate ? "Annuler l'expédition" : "Demander l'annulation"}>
        <div className="space-y-3">
          <p className="text-sm text-surface-500">
            {immediate
              ? `Cette action annule définitivement la demande ${exp.reference || ''}.`
              : `Votre colis est déjà pris en charge : la demande d'annulation de ${exp.reference || ''} doit être validée avant d'être appliquée.`}
          </p>
          <label className="block text-sm font-medium text-surface-700">
            Motif de l'annulation
            <textarea
              rows={3}
              maxLength={500}
              className="input-field mt-1.5"
              placeholder="Ex: erreur sur l'adresse du destinataire"
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
              autoFocus
            />
          </label>
          {cancelError && <p className="text-sm text-red-600">{cancelError}</p>}
          <button
            type="button"
            className="btn-primary w-full"
            disabled={cancelStatus === 'loading'}
            onClick={handleCancel}
          >
            {cancelStatus === 'loading' ? 'Envoi…' : immediate ? "Confirmer l'annulation" : 'Envoyer la demande'}
          </button>
          <button type="button" className="btn-ghost w-full" onClick={closeSheet}>
            Retour
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}

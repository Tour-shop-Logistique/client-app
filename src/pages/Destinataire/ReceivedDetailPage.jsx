import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { openAuthSheet } from '../../store/slices/uiSlice';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, Boxes, Building2, Copy, Home, Info, LogIn, MessageCircle, Package, Route as RouteIcon, Truck, User,
} from 'lucide-react';
import { toast } from 'sonner';
import TopBar from '../../components/common/TopBar';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import EmptyState from '../../components/common/EmptyState';
import ExpeditionStatusBadge from '../../components/expedition/ExpeditionStatusBadge';
import TrackingTimeline from '../../components/expedition/TrackingTimeline';
import MissionRequest from '../../components/expedition/MissionRequest';
import PaymentSection from '../../components/expedition/PaymentSection';
import InvoiceDownloadButton from '../../components/invoice/InvoiceDownloadButton';
import destinataireService from '../../services/destinataireService';
import { getStatutMeta, getTypeLabel, contactField, CLOSED_STATUSES } from '../../utils/expeditionStatus';
import { formatDate, formatPrice } from '../../utils/format';
import { arrivalAgence } from '../../utils/expedition';
import {
  getReceived, isMine, rememberMine, rememberReceived, recipientMission, saveRecipientMission, canRequestHomeDelivery,
} from '../../utils/received';
import { ROUTES } from '../../routes';

// Détail d'un colis reçu (user-parcour/CHANGEMENTS_APPS_CLIENT_LIVREUR.md §4) :
// suivi, demande de livraison à domicile quand l'expéditeur avait choisi le
// retrait en agence (le destinataire paie alors le livreur), paiement du
// livreur et des frais restants par preuve.
// Pas de route de détail destinataire : l'expédition vient de la liste ou de la
// recherche (cache mémoire), sinon on parcourt `mes-expeditions`.

const MAX_PAGES = 5;

const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const digits = (v) => (filled(v) ? String(v).replace(/\D/g, '') : '');

function InfoRow({ label, children }) {
  return (
    <div className="flex justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-surface-500">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-surface-800">{children}</dd>
    </div>
  );
}

function SectionTitle({ icon, tint, children, right }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        <span className={`icon-tile h-9 w-9 rounded-xl ${tint}`}>{icon}</span>
        <h2 className="font-heading text-[15px] font-semibold text-surface-900">{children}</h2>
      </div>
      {right}
    </div>
  );
}

// Bouton WhatsApp vers une agence (même message que sur le détail expéditeur).
function WhatsAppAgence({ phone, reference }) {
  if (!phone) return null;
  return (
    <a
      href={`https://wa.me/${phone}?text=${encodeURIComponent(`Bonjour, je vous contacte au sujet du colis ${reference || ''}.`)}`}
      target="_blank"
      rel="noreferrer"
      className="btn-secondary mt-3 w-full"
    >
      <MessageCircle size={16} /> Contacter l'agence sur WhatsApp
    </a>
  );
}

// Expédition complète (montant et colis) : `mes-expeditions`, pas la réponse
// réduite de `rechercher`. Nécessaire pour établir la facture, réservée au
// destinataire du colis (jamais pour le colis d'un tiers trouvé par code).
const isComplete = (exp) => isMine(exp?.id) && filled(exp?.montant_expedition) && Array.isArray(exp?.colis);

async function findReceived(id) {
  const cached = getReceived(id);
  if (isComplete(cached)) return cached;
  for (let p = 1; p <= MAX_PAGES; p += 1) {
    const res = await destinataireService.myShipments(p);
    rememberMine(res.items);
    const hit = res.items.find((e) => String(e.id) === String(id));
    if (hit) return hit;
    if (p >= res.lastPage) break;
  }
  return cached;
}

const MISSION_STATUT = {
  en_attente: 'Recherche d’un livreur',
  proposee: 'Livreur en cours d’affectation',
  assignee: 'Livreur assigné',
  terminee: 'Livrée',
};

export default function ReceivedDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const isAuthenticated = useSelector((state) => state.auth.isAuthenticated);
  const [exp, setExp] = useState(() => getReceived(id));
  const [loading, setLoading] = useState(!getReceived(id));
  const [mission, setMission] = useState(null);

  useEffect(() => {
    let alive = true;
    const cached = getReceived(id);
    if (!isComplete(cached) && isAuthenticated) {
      // Colis trouvé par code : déjà affiché, complété en arrière-plan.
      if (!cached) setLoading(true);
      findReceived(id)
        .then((e) => {
          if (alive && e) setExp((prev) => (prev?.id === e.id ? { ...e, ...prev } : e));
        })
        .catch(() => {})
        .finally(() => { if (alive) setLoading(false); });
    }
    return () => { alive = false; };
  }, [id, isAuthenticated]);

  useEffect(() => { if (exp) setMission(recipientMission(exp)); }, [exp]);

  if (!isAuthenticated) {
    return (
      <div>
        <TopBar title="Colis reçu" back />
        <div className="page-container py-10">
          <EmptyState
            icon={LogIn}
            title="Connectez-vous pour voir ce colis"
            description="Retrouvez les colis qui vous sont destinés avec votre compte."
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
        <TopBar title="Colis reçu" back />
        <LoadingSpinner label="Chargement du colis..." />
      </div>
    );
  }

  if (!exp) {
    return (
      <div>
        <TopBar title="Colis reçu" back />
        <div className="page-container py-10">
          <EmptyState
            icon={AlertTriangle}
            title="Colis introuvable"
            description="Ce colis ne vous est pas destiné, ou sa référence est incorrecte."
            action={<Link to={ROUTES.RECEIVED} className="btn-primary">Retour à mes colis reçus</Link>}
          />
        </div>
      </div>
    );
  }

  const statut = getStatutMeta(exp.statut_expedition);
  const agence = arrivalAgence(exp);
  const closed = CLOSED_STATUSES.includes(exp.statut_expedition);
  const requestable = !mission && canRequestHomeDelivery(exp);
  // Réponse de `rechercher` volontairement réduite : pas de dates de jalons.
  const hasMilestones = Boolean(exp.created_at || exp.date_reception_agence || exp.date_livraison_agence);
  const missionPrice = mission?.montant_fixe ?? mission?.montant_final ?? mission?.montant;
  // Champs complémentaires : présents dans mes-expeditions (expédition complète),
  // absents de la réponse réduite de `rechercher`. Chaque bloc ne s'affiche que
  // si l'information existe.
  const sender = {
    nom: contactField(exp, 'expediteur', 'nom_prenom'),
    societe: contactField(exp, 'expediteur', 'societe'),
    ville: contactField(exp, 'expediteur', 'ville') || exp.ville_depart || '',
  };
  const colis = Array.isArray(exp.colis) ? exp.colis : [];
  const poidsTotal = colis.reduce((sum, c) => sum + (Number(c.poids) || 0), 0);
  const departAgence = exp.agence && exp.agence.id !== agence?.id ? exp.agence : null;
  const arrivalPhone = digits(agence?.telephone);
  const departPhone = digits(departAgence?.telephone);
  const copyTracking = () => {
    navigator.clipboard?.writeText(String(exp.code_suivi_expedition))
      .then(() => toast.success('Code de suivi copié'))
      .catch(() => toast.error('Copie impossible'));
  };

  const onRequested = (res) => {
    const m = res?.mission ?? res?.data ?? null;
    const updated = { ...exp, is_livraison_domicile: true, livraison_payee_par_destinataire: true };
    if (m?.id) {
      saveRecipientMission(exp.id, m);
      setMission(m);
    }
    rememberReceived(updated);
    setExp(updated);
  };

  return (
    <div>
      <TopBar title={exp.reference || 'Colis reçu'} subtitle="Colis qui vous est destiné" back />

      <div className="page-container space-y-3 pb-6 pt-2">
        <section className="card overflow-hidden">
          <div className="brand-gradient p-4">
            <p className="text-xs uppercase tracking-wide text-white/70">Référence</p>
            <p className="truncate text-lg font-bold">{exp.reference || '—'}</p>
            <p className="mt-2 inline-flex rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold">{statut.label}</p>
          </div>
          <dl className="divide-y divide-surface-100 px-4 text-sm">
            {exp.pays_depart && (
              <div className="flex justify-between gap-4 py-2.5"><dt className="text-surface-500">Provenance</dt><dd className="text-right font-medium text-surface-800">{exp.pays_depart}</dd></div>
            )}
            {exp.pays_destination && (
              <div className="flex justify-between gap-4 py-2.5"><dt className="text-surface-500">Destination</dt><dd className="text-right font-medium text-surface-800">{exp.pays_destination}</dd></div>
            )}
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-surface-500">Remise</dt>
              <dd className="text-right font-medium text-surface-800">{exp.is_livraison_domicile ? 'Livraison à domicile' : 'Retrait en agence'}</dd>
            </div>
            {filled(exp.type_expedition) && <InfoRow label="Type d'envoi">{getTypeLabel(exp.type_expedition)}</InfoRow>}
            {filled(exp.created_at) && <InfoRow label="Envoyé le">{formatDate(exp.created_at)}</InfoRow>}
            {colis.length > 0 && (
              <InfoRow label="Contenu">
                {colis.length} colis{poidsTotal > 0 ? ` · ${Math.round(poidsTotal * 100) / 100} kg` : ''}
              </InfoRow>
            )}
            {filled(exp.code_suivi_expedition) && (
              <InfoRow label="Code de suivi">
                <span className="inline-flex items-center gap-1.5">
                  <span className="truncate font-mono">{exp.code_suivi_expedition}</span>
                  <button
                    type="button"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-50 text-surface-600 ring-1 ring-surface-200"
                    aria-label="Copier le code de suivi"
                    onClick={copyTracking}
                  >
                    <Copy size={14} aria-hidden="true" />
                  </button>
                </span>
              </InfoRow>
            )}
          </dl>
        </section>

        {isComplete(exp) && !['cancelled', 'refused'].includes(exp.statut_expedition) && (
          <InvoiceDownloadButton expedition={exp} className="btn-secondary w-full" />
        )}

        {filled(sender.nom) && (
          <section className="card p-4">
            <SectionTitle icon={<User size={17} />} tint="bg-violet-100 text-violet-700">Expéditeur</SectionTitle>
            <p className="text-sm font-semibold text-surface-900">{sender.nom}</p>
            {(filled(sender.societe) || filled(sender.ville)) && (
              <p className="text-sm text-surface-500">{[sender.societe, sender.ville, exp.pays_depart].filter(filled).join(' · ')}</p>
            )}
          </section>
        )}

        {hasMilestones && (
          <section className="card p-4">
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="icon-tile h-9 w-9 rounded-xl bg-primary-100 text-primary-600"><RouteIcon size={17} /></span>
                <h2 className="font-heading text-[15px] font-semibold text-surface-900">Suivi</h2>
              </div>
              <ExpeditionStatusBadge statut={exp.statut_expedition} />
            </div>
            <TrackingTimeline expedition={exp} />
          </section>
        )}

        {agence && (
          <section className="card p-4">
            <div className="mb-2 flex items-center gap-2.5">
              <span className="icon-tile h-9 w-9 rounded-xl bg-teal-100 text-teal-600"><Building2 size={17} /></span>
              <h2 className="font-heading text-[15px] font-semibold text-surface-900">Agence d’arrivée</h2>
            </div>
            <p className="text-sm font-semibold text-surface-900">{agence.nom_agence || agence.nom || '—'}</p>
            {(agence.adresse || agence.ville) && (
              <p className="text-sm text-surface-500">{[agence.adresse, agence.ville].filter(Boolean).join(', ')}</p>
            )}
            {filled(agence.telephone) && <p className="text-sm text-surface-500">{agence.telephone}</p>}
            <WhatsAppAgence phone={arrivalPhone} reference={exp.reference} />
          </section>
        )}

        {departAgence && filled(departAgence.nom_agence) && (
          <section className="card p-4">
            <SectionTitle icon={<Building2 size={17} />} tint="bg-surface-100 text-surface-600">Agence de départ</SectionTitle>
            <p className="text-sm font-semibold text-surface-900">{departAgence.nom_agence}</p>
            {(departAgence.adresse || departAgence.ville) && (
              <p className="text-sm text-surface-500">{[departAgence.adresse, departAgence.ville, departAgence.pays].filter(Boolean).join(', ')}</p>
            )}
            {!arrivalPhone && <WhatsAppAgence phone={departPhone} reference={exp.reference} />}
          </section>
        )}

        {colis.length > 0 && (
          <section className="card p-4">
            <SectionTitle
              icon={<Boxes size={16} />}
              tint="bg-primary-100 text-primary-600"
              right={<span className="text-xs text-surface-500">{colis.length} colis</span>}
            >
              Colis
            </SectionTitle>
            <div className="space-y-2">
              {colis.map((c, i) => {
                const name = c.code_colis || `Colis ${i + 1}`;
                const dims = [c.longueur, c.largeur, c.hauteur].map(Number);
                const nbArticles = Array.isArray(c.articles) ? c.articles.length : 0;
                return (
                  <div key={c.id || c.code_colis || i} className="rounded-2xl bg-surface-50 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 truncate text-sm font-semibold text-surface-900">{name}</p>
                      {Number(c.poids) > 0 && (
                        <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-surface-700 shadow-card">{c.poids} kg</span>
                      )}
                    </div>
                    {(dims.some((d) => d > 0) || nbArticles > 0) && (
                      <p className="mt-0.5 text-xs text-surface-500">
                        {[dims.some((d) => d > 0) && `${dims.map((d) => d || 0).join(' × ')} cm`, nbArticles > 0 && `${nbArticles} article(s)`].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {c.photo_url && (
                      <a href={c.photo_url} target="_blank" rel="noreferrer" className="mt-2 block overflow-hidden rounded-lg bg-white">
                        <img src={c.photo_url} alt={`Photo du ${name}`} className="max-h-48 w-full object-cover" loading="lazy" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Livraison à domicile demandée par le destinataire */}
        {!closed && (mission || requestable || !exp.is_livraison_domicile) && (
          <section className="card p-4">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="icon-tile h-9 w-9 rounded-xl bg-orange-100 text-amber-700"><Home size={17} /></span>
              <h2 className="font-heading text-[15px] font-semibold text-surface-900">Livraison chez vous</h2>
            </div>

            {mission ? (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-50 p-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-surface-900">
                    <Truck size={15} className="text-primary-600" /> Livraison {mission.mode === 'groupage' ? 'classique' : 'express'}
                  </p>
                  <p className="text-xs text-surface-500">{MISSION_STATUT[mission.statut] || 'Demande envoyée'}</p>
                </div>
                {missionPrice != null && (
                  <span className="shrink-0 font-heading text-sm font-bold text-surface-900">{formatPrice(missionPrice, mission.devise)}</span>
                )}
              </div>
            ) : requestable ? (
              <MissionRequest expedition={exp} kind="livraison" viewer="destinataire" onDone={onRequested} />
            ) : (
              <p className="flex items-start gap-2 rounded-xl bg-surface-50 px-3 py-2.5 text-sm text-surface-600">
                <Info size={16} className="mt-0.5 shrink-0 text-primary-600" />
                Dès que le colis sera arrivé à l’agence, vous pourrez demander à être livré à domicile.
              </p>
            )}
          </section>
        )}

        {/* Paiement : livreur (si livraison demandée par le destinataire) et frais restants. */}
        {!closed && (exp.livraison_payee_par_destinataire || mission) && (
          <PaymentSection expedition={exp} viewer="destinataire" driverMission={mission} />
        )}

        {closed && (
          <p className="flex items-center justify-center gap-2 rounded-xl bg-surface-100 px-3 py-2.5 text-center text-xs text-surface-500">
            <Package size={14} /> Ce colis est {statut.label.toLowerCase()}.
          </p>
        )}
      </div>
    </div>
  );
}

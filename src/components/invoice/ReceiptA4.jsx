import React from 'react';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import CompanyLogo from '../../assets/logo_transparent.png';
import { getCountryName } from '../../utils/countries';
import { expeditionCurrency, getCurrencyLabel } from '../../utils/format';
import { getPromo } from '../../utils/promo';

// Facture A4 de l'application agence, reprise du modèle décrit dans
// user-parcour/new-config/client-app-facture-integration.md. Toute évolution
// doit être reportée dans les deux applications.
// Différences voulues : le PDF est capturé et non imprimé (utils/domToPdf.js),
// donc `tauxEur` est chargé AVANT l'affichage par InvoiceDownloadButton. Les
// classes `no-break` et `receipt-footer` servent au découpage en pages.

const TYPE_LABELS = {
    simple: 'Livraison directe',
    groupage_dhd_aerien: 'DHD Aérien',
    groupage_dhd_maritime: 'DHD Maritime',
    groupage_afrique: 'Groupage Afrique',
    groupage_ca: 'Colis accompagné',
    interville: 'Interville',
};

const PRINT_CSS = `
:where(.receipt-a4) p { font-size: inherit; color: inherit; line-height: inherit; margin: 0; }
.receipt-a4 { font-family: Arial, Helvetica, sans-serif; text-rendering: geometricPrecision; }
.receipt-a4, .receipt-a4 * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.receipt-a4 .no-break { break-inside: avoid; page-break-inside: avoid; }
@media print {
  .receipt-a4 { width: auto !important; min-height: 0 !important; padding: 0 14mm !important; }
  .receipt-a4 .receipt-footer { position: fixed; left: 14mm; right: 14mm; bottom: 0; padding-top: 0; background: #fff; }
}
.receipt-a4 .receipt-footer-spacer { display: none; }
@media print { .receipt-a4 .receipt-footer-spacer { display: table-footer-group; } }
`;

const fmt = (n) => (Number(n) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });

const contactFrom = (expedition, key, paysFallback) => {
    const o = expedition[key] || {};
    const get = (f) => o[f] || expedition[`${key}_${f}`] || '';
    return {
        nom: get('nom_prenom'),
        telephone: get('telephone'),
        email: get('email'),
        adresse: get('adresse'),
        quartier: get('quartier'),
        ville: get('ville'),
        codePostal: get('code_postal'),
        pays: paysFallback,
    };
};

const groupArticles = (articles) => {
    const map = new Map();
    (articles || []).forEach((a) => {
        const nom = typeof a === 'string' ? a : a?.designation;
        if (!nom) return;
        const key = (typeof a === 'object' && a.produit_id) || nom;
        const q = (typeof a === 'object' && Number(a.quantite)) || 1;
        const prev = map.get(key);
        map.set(key, { nom, quantite: (prev?.quantite || 0) + q });
    });
    return [...map.values()];
};

const Label = ({ children, className = '' }) => (
    <p className={`text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-600 leading-none ${className}`}>{children}</p>
);

const ContactBlock = ({ title, contact }) => (
    <div className="no-break flex-1 min-w-0 rounded-lg overflow-hidden border-[1.5px] border-black">
        <div className="bg-black px-4 py-1.5">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-white">{title}</p>
        </div>
        <div className="px-4 py-3">
            <p className="text-[14.5px] font-bold text-black uppercase leading-tight">{contact.nom || '—'}</p>
            <div className="text-[12px] text-zinc-800 leading-[1.6] mt-1.5">
                {contact.telephone && <p><span className="font-semibold text-black">Tél.</span> {contact.telephone}</p>}
                {contact.email && <p className="break-all">{contact.email}</p>}
                {(contact.adresse || contact.quartier) && (
                    <p>{[contact.adresse, contact.quartier].filter(Boolean).join(', ')}</p>
                )}
                {(contact.ville || contact.codePostal || contact.pays) && (
                    <p className="font-semibold text-black mt-0.5">
                        {[[contact.codePostal, contact.ville].filter(Boolean).join(' '), contact.pays].filter(Boolean).join(', ')}
                    </p>
                )}
            </div>
        </div>
    </div>
);

const ReceiptA4 = React.forwardRef(({ expedition, agency, tauxEur = null }, ref) => {
    if (!expedition) return null;

    const deviseOrigine = expeditionCurrency(expedition);
    const devise = getCurrencyLabel(deviseOrigine);
    const colis = expedition.colis || [];

    const montantExpedition = parseFloat(expedition.montant_expedition) || 0;
    const promo = getPromo(expedition);
    const frais = [
        ['Montant d\'expédition', promo ? promo.avant : montantExpedition, true],
        ['Promotion', promo ? -promo.remise : 0, Boolean(promo)],
        ['Frais annexes', parseFloat(expedition.frais_annexes) || 0],
        ['Frais d\'emballage', parseFloat(expedition.frais_emballage) || 0],
        ['Enlèvement à domicile', parseFloat(expedition.frais_enlevement_domicile) || 0],
        ['Livraison à domicile', parseFloat(expedition.frais_livraison_domicile) || 0],
        ['Frais de retard de retrait', parseFloat(expedition.frais_retard_retrait) || 0],
    ].filter(([, montant, always]) => always || montant > 0);
    const totalAPayer = frais.reduce((s, [, m]) => s + m, 0);

    const paysDepart = getCountryName(expedition.code_pays_depart)
        || expedition.expediteur?.pays || expedition.expediteur_pays || expedition.pays_depart || '';
    const paysDestination = getCountryName(expedition.code_pays_destination)
        || expedition.destinataire?.pays || expedition.destinataire_pays || expedition.pays_destination || '';
    const isFrance = paysDestination.toLowerCase().includes('france');
    const totalEnEuros = tauxEur && deviseOrigine !== 'EUR' ? totalAPayer * tauxEur : null;

    const expediteur = contactFrom(expedition, 'expediteur', paysDepart);
    const destinataire = contactFrom(expedition, 'destinataire', paysDestination);

    const typeKey = String(expedition.type_expedition || '').toLowerCase();
    const isInterville = typeKey === 'interville';
    const typeLabel = TYPE_LABELS[typeKey] || typeKey.replace(/_/g, ' ') || '—';
    const trajet = isInterville
        ? `${expediteur.ville || '—'} → ${destinataire.ville || '—'}`
        : `${paysDepart || '—'} → ${paysDestination || '—'}`;

    const date = expedition.created_at ? new Date(expedition.created_at) : new Date();
    const invoiceNumber = expedition.reference || `REF-${expedition.id || '0000'}`;
    const isPaid = expedition.statut_paiement === 'paye';

    const logoSrc = agency?.logo || CompanyLogo;
    const agencyName = agency?.nom_agence || agency?.name || agency?.nom || 'Votre agence';
    const agencyAddress = [agency?.adresse || agency?.address, agency?.ville || agency?.city, agency?.pays || agency?.country]
        .filter(Boolean).join(', ');
    const agencyPhone = agency?.telephone || agency?.telephone_agence || agency?.phone || '';
    const agencyEmail = agency?.email || '';

    const lignes = colis.map((c, i) => ({
        code: c.code_colis || `C-${i + 1}`,
        designation: c.designation,
        categorie: c.category?.nom,
        articles: groupArticles(c.articles),
        poids: parseFloat(c.poids) || 0,
        dims: (Number(c.longueur) || Number(c.largeur) || Number(c.hauteur)) ? `${fmt(c.longueur)}×${fmt(c.largeur)}×${fmt(c.hauteur)}` : '—',
        montant: parseFloat(c.montant_colis_total) || 0,
        emballage: parseFloat(c.prix_emballage) || 0,
    }));
    const totalPoids = lignes.reduce((s, l) => s + l.poids, 0);

    const th = 'px-3 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white';
    const td = 'px-3 py-2 align-top text-black';

    return (
        <div
            ref={ref}
            className="receipt-a4 flex flex-col bg-white text-black text-[12px] leading-normal"
            style={{ width: '210mm', minHeight: '297mm', padding: '12mm 14mm' }}
        >
            <style>{PRINT_CSS}</style>
            <table className="w-full border-collapse">
                <tfoot className="receipt-footer-spacer"><tr><td className="p-0"><div className="h-10" /></td></tr></tfoot>
                <tbody>
                    <tr>
                        <td className="p-0">
                            <div className="pb-4">
                            <div className="h-2 bg-black rounded-full mb-4" />
                            <div className="flex items-start justify-between gap-8">
                                <div className="flex items-center gap-4 min-w-0">
                                    <img src={logoSrc} alt="" className="h-16 w-16 object-contain shrink-0" />
                                    <div className="min-w-0">
                                        <p className="text-[18px] font-bold text-black uppercase leading-tight">{agencyName}</p>
                                        <div className="text-[11.5px] text-zinc-800 leading-[1.6] mt-1.5">
                                            {agencyAddress && <p>{agencyAddress}</p>}
                                            {agencyPhone && <p><span className="font-semibold text-black">Tél.</span> {agencyPhone}</p>}
                                            {agencyEmail && <p>{agencyEmail}</p>}
                                        </div>
                                    </div>
                                </div>
                                <div className="text-right shrink-0">
                                    <p className="text-[34px] font-extrabold tracking-[0.12em] text-black leading-none">FACTURE</p>
                                    <span className="inline-block mt-2.5 bg-black text-white rounded-md px-3 py-1 text-[13px] font-semibold font-mono tracking-wide">
                                        N° {invoiceNumber}
                                    </span>
                                    <p className="text-[11.5px] font-medium text-zinc-800 mt-1.5">{format(date, "dd MMMM yyyy 'à' HH:mm", { locale: fr })}</p>
                                </div>
                            </div>
                            </div>

                            <div className="no-break grid grid-cols-3 border-y-2 border-black divide-x divide-zinc-400 mb-4">
                                {[
                                    ["Type d'expédition", typeLabel, ''],
                                    ['Trajet', trajet, ''],
                                ].map(([label, value, cls]) => (
                                    <div key={label} className="px-3 py-3 min-w-0">
                                        <Label className="mb-1.5">{label}</Label>
                                        <p className={`text-[13px] font-bold text-black leading-snug break-words ${cls}`}>{value}</p>
                                    </div>
                                ))}
                                <div className="px-3 py-3 min-w-0">
                                    <Label className="mb-1.5">Paiement</Label>
                                    <span className={`inline-block rounded-md px-2.5 py-1 text-[11.5px] font-bold uppercase tracking-wider ${isPaid ? 'bg-black text-white' : 'border-2 border-black text-black'}`}>
                                        {isPaid ? '✓ Payé' : 'À l\'arrivée'}
                                    </span>
                                    {isPaid && expedition.mode_paiement && (
                                        <p className="text-[11px] font-medium text-zinc-800 mt-1 capitalize">{expedition.mode_paiement}</p>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-stretch gap-5 mb-5">
                                <ContactBlock title="Expéditeur" contact={expediteur} />
                                <ContactBlock title="Destinataire" contact={destinataire} />
                            </div>

                            <div className="flex items-end justify-between mb-2">
                                <p className="text-[14px] font-bold uppercase tracking-[0.12em] text-black">Détail des colis</p>
                                <p className="text-[11.5px] font-semibold text-zinc-800">{lignes.length} colis  ·  {fmt(totalPoids)} kg</p>
                            </div>
                            <table className="w-full border-collapse text-[12px] mb-4">
                                <thead>
                                    <tr className="text-left bg-black">
                                        <th className={`${th} w-[5%] text-center`}>#</th>
                                        <th className={`${th} w-[32%]`}>Colis</th>
                                        <th className={th}>Contenu</th>
                                        <th className={`${th} w-[15%] text-right`}>Poids / Dim.</th>
                                        <th className={`${th} w-[13%] text-right`}>Emballage</th>
                                        <th className={`${th} w-[15%] text-right`}>Montant</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {lignes.map((l, i) => (
                                        <tr key={l.code} className="no-break border-b-[1.5px] border-zinc-400">
                                            <td className={`${td} text-center`}>
                                                <span className="inline-flex w-5 h-5 rounded-full border-[1.5px] border-black items-center justify-center text-[11.5px] font-bold">{i + 1}</span>
                                            </td>
                                            <td className={td}>
                                                <p className="font-bold uppercase leading-snug">{l.designation || '—'}</p>
                                                <p className="font-mono text-[11.5px] font-medium text-zinc-800 mt-0.5">{l.code}</p>
                                                {l.categorie && <p className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-700 mt-0.5">{l.categorie}</p>}
                                            </td>
                                            <td className={`${td} text-zinc-900 leading-[1.6]`}>
                                                {l.articles.length > 0
                                                    ? l.articles.map((a) => (a.quantite > 1 ? `${a.nom} (×${a.quantite})` : a.nom)).join(', ')
                                                    : '—'}
                                            </td>
                                            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                                                <p className="font-semibold">{fmt(l.poids)} kg</p>
                                                {l.dims !== '—' && <p className="text-[11px] text-zinc-700 mt-0.5">{l.dims} cm</p>}
                                            </td>
                                            <td className={`${td} text-right font-semibold tabular-nums whitespace-nowrap`}>{fmt(l.emballage)} {devise}</td>
                                            <td className={`${td} text-right font-bold tabular-nums whitespace-nowrap`}>{fmt(l.montant)} {devise}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            <div className="no-break flex justify-end">
                                <div className="w-[48%] rounded-lg overflow-hidden border-[1.5px] border-black">
                                    <div className="px-4 py-3 space-y-2">
                                        {frais.map(([label, montant]) => (
                                            <div key={label} className="flex justify-between text-[12px]">
                                                <span className="font-medium text-zinc-800">{label}</span>
                                                <span className="font-semibold text-black tabular-nums">{fmt(montant)} {devise}</span>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="bg-black px-4 py-3.5 flex items-center justify-between">
                                        <span className="text-[11.5px] font-semibold uppercase tracking-[0.18em] text-white">Total à payer</span>
                                        <div className="text-right">
                                            <p className="text-[22px] font-extrabold text-white tabular-nums leading-none">{fmt(totalAPayer)} {devise}</p>
                                            {isFrance && totalEnEuros !== null && (
                                                <p className="text-[11.5px] font-medium text-white tabular-nums mt-1.5">
                                                    soit ≈ {totalEnEuros.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="no-break mt-4 flex items-stretch rounded-lg overflow-hidden border-[1.5px] border-black">
                                <div className="bg-black w-10 shrink-0 flex items-center justify-center">
                                    <span className="text-white text-[18px] font-extrabold leading-none">!</span>
                                </div>
                                <div className="px-4 py-2.5">
                                    <p className="text-[11.5px] font-bold text-black uppercase leading-[1.55]">
                                        Je certifie et j'assume toutes les conséquences en cas d'avarie et de fausse déclaration sur la nature des colis.
                                    </p>
                                    <p className="text-[11px] font-semibold text-zinc-800 uppercase leading-[1.55] mt-1">
                                        NB : en cas de saisie douanière pour des contrôles de non-conformité, aucun remboursement n'est envisagé.
                                    </p>
                                </div>
                            </div>
                        </td>
                    </tr>
                </tbody>
            </table>

            <div className="receipt-footer mt-auto pt-4">
                <p className="text-center text-[11.5px] font-semibold text-black pt-2 pb-2 border-t-2 border-black">
                    Les codes de retrait dans nos agences sont disponibles sur l'application : <span className="font-bold underline">client.tourshop-express.com</span>
                </p>
            </div>
        </div>
    );
});

export default ReceiptA4;

# Intégration de la facture client — App cliente

Ce document explique comment reproduire **exactement** la facture générée par l'app agence dans l'app cliente. Les deux apps étant dans la même stack React + Tailwind, les fichiers sources s'intègrent directement.

---

## 1. Architecture de la facture côté agence

La facture agence fonctionne entièrement côté client (navigateur) :

1. `ReceiptA4.jsx` — composant React qui rend le document A4 en HTML/CSS
2. `react-to-print` — déclenche `window.print()` sur ce composant caché dans le DOM
3. **Aucun appel API** pour générer la facture — c'est le navigateur qui imprime

---

## 2. Dépendances à installer

```bash
npm install react-to-print date-fns
```

`date-fns` est probablement déjà installé. Vérifier dans `package.json`.

---

## 3. Fichiers à copier dans l'app cliente

### 3.1 `src/components/Receipts/ReceiptA4.jsx`

Copier tel quel. Ce composant est autonome et ne dépend que de :
- `date-fns` (npm)
- `react-to-print` (npm)
- 3 utilitaires locaux (voir section 3.2–3.4)
- Le logo de l'agence (voir section 3.5)

```jsx
import React from 'react';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import CompanyLogo from '../../assets/logo_transparent.png'; // adapter le chemin
import { getCountryName } from '../../utils/countries';
import { getCurrencyLabel } from '../../utils/format';
import { useExchangeRate } from '../../hooks/useExchangeRate';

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

const ReceiptA4 = React.forwardRef(({ expedition, agency }, ref) => {
    const deviseOrigine = expedition?.devise_origine || 'XOF';
    const tauxConversion = useExchangeRate(deviseOrigine, 'EUR');

    if (!expedition) return null;

    const devise = getCurrencyLabel(deviseOrigine);
    const colis = expedition.colis || [];

    const montantExpedition = parseFloat(expedition.montant_expedition) || 0;
    const frais = [
        ['Montant d\'expédition', montantExpedition, true],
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
    const totalEnEuros = tauxConversion ? totalAPayer * tauxConversion : null;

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
```

---

### 3.2 `src/utils/countries.js` + `src/data/countries.json`

Copier les deux fichiers tels quels. `countries.js` charge `countries.json` (liste ISO 3166-1 alpha-2 avec noms en français) et expose `getCountryName(code)`.

```js
// src/utils/countries.js
import countriesData from '../data/countries.json';

export const COUNTRY_OPTIONS = countriesData.map(({ code, name }) => ({ id: code, label: name }));

const BY_CODE = new Map(countriesData.map((c) => [c.code, c.name]));

export function getCountryName(code) {
  if (!code) return '';
  return BY_CODE.get(code.toUpperCase()) || code;
}

export function isValidCountryCode(code) {
  return Boolean(code) && BY_CODE.has(code.toUpperCase());
}

export default countriesData;
```

---

### 3.3 `src/utils/format.js` — uniquement `getCurrencyLabel`

La fonction `getCurrencyLabel` lit la devise depuis le store Redux de l'agence. Dans l'app cliente, **passer le code devise directement** (toujours disponible depuis `expedition.devise_origine`). `ReceiptA4` appelle déjà `getCurrencyLabel(deviseOrigine)` avec le code explicite, donc le fallback store n'est jamais atteint.

Copier uniquement ce qu'il faut dans `src/utils/format.js` :

```js
const CURRENCY_LABELS = {
  XOF: 'FCFA',
  XAF: 'FCFA',
  USD: 'USD',
  EUR: '€',
  GBP: '£',
  MAD: 'MAD',
  DZD: 'DZD',
  TND: 'TND',
  GHS: 'GHS',
  NGN: 'NGN',
  CAD: 'CAD',
};

export const getCurrencyLabel = (currencyCode) => {
  const code = currencyCode || 'XOF';
  return CURRENCY_LABELS[code] || code;
};
```

> Ne pas copier la dépendance `getStore` / `storeAccessor` : elle n'est pas nécessaire si le code de devise est toujours passé explicitement.

---

### 3.4 `src/hooks/useExchangeRate.js`

Ce hook appelle `GET /exchange-rate?from=XOF&to=EUR` pour afficher la conversion en euros quand la destination est la France.

```js
// src/hooks/useExchangeRate.js
import { useEffect, useState } from 'react';

// Cache mémoire session : une seule requête par paire de devises.
const rateCache = new Map();

const fetchRate = (from, to, apiGet) => {
  const key = `${from}_${to}`;
  const cached = rateCache.get(key);
  if (cached) return cached;

  const promise = apiGet(`/exchange-rate?from=${from}&to=${to}`)
    .then((res) => res?.rate ?? null)
    .catch(() => null)
    .then((rate) => {
      if (rate == null) rateCache.delete(key);
      return rate;
    });

  const entry = { promise };
  rateCache.set(key, entry);
  return entry;
};

export const useExchangeRate = (from, to) => {
  const [rate, setRate] = useState(from && to && from === to ? 1 : null);

  useEffect(() => {
    if (!from || !to) { setRate(null); return; }
    if (from === to) { setRate(1); return; }

    let cancelled = false;
    // Remplacer apiService.get par la fonction d'appel API de l'app cliente
    const entry = fetchRate(from, to, (url) => fetch(url).then(r => r.json()));
    entry.promise.then((value) => { if (!cancelled) setRate(value); });

    return () => { cancelled = true; };
  }, [from, to]);

  return rate;
};
```

> **Adapter l'appel API** : remplacer `fetch(url)` par la fonction HTTP de l'app cliente (axios, service custom, etc.) qui pointe vers le backend Tourshop. L'endpoint est `GET /exchange-rate?from=XOF&to=EUR` — authentification non requise (route publique).

---

### 3.5 Logo agence

`ReceiptA4` affiche `agency.logo` (URL) ou un logo de fallback importé localement. Dans l'app cliente :

- Passer `agency.logo` depuis les données de l'API (`GET /client/expedition/show/{id}` retourne `agence` avec son logo).
- Supprimer l'import `CompanyLogo` si l'app cliente n'a pas de logo de fallback, ou le remplacer par son propre logo.

---

## 4. Données nécessaires : structure de l'objet `expedition`

L'API `GET /client/expeditions/{id}` (authentifiée, token Bearer) retourne :

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "reference": "EXP-XXXX",
    "type_expedition": "groupage_dhd_aerien",
    "statut_paiement": "paye",
    "mode_paiement": "cash",
    "devise_origine": "XOF",
    "montant_expedition": "150000.00",
    "frais_annexes": "0.00",
    "frais_emballage": "5000.00",
    "frais_enlevement_domicile": "0.00",
    "frais_livraison_domicile": "0.00",
    "frais_retard_retrait": "0.00",
    "code_pays_depart": "CI",
    "code_pays_destination": "FR",
    "expediteur_nom_prenom": "Jean Dupont",
    "expediteur_telephone": "+2250700000000",
    "expediteur_email": "jean@example.com",
    "expediteur_adresse": "Rue des Jardins",
    "expediteur_quartier": "Cocody",
    "expediteur_ville": "Abidjan",
    "destinataire_nom_prenom": "Marie Martin",
    "destinataire_telephone": "+33600000000",
    "destinataire_email": "marie@example.com",
    "destinataire_adresse": "12 Avenue de la Paix",
    "destinataire_ville": "Paris",
    "destinataire_code_postal": "75001",
    "created_at": "2026-12-30T09:00:00Z",
    "agence": {
      "nom_agence": "Agence Paris",
      "logo": "https://...",
      "adresse": "...",
      "ville": "Paris",
      "pays": "France",
      "telephone": "+33100000000",
      "email": "contact@agence.com"
    },
    "colis": [
      {
        "code_colis": "COL-001",
        "designation": "Vêtements",
        "articles": [
          { "designation": "Chemise", "quantite": 2, "produit_id": "uuid" }
        ],
        "poids": "5.50",
        "longueur": "40.00",
        "largeur": "30.00",
        "hauteur": "20.00",
        "montant_colis_total": "75000.00",
        "prix_emballage": "2500.00",
        "category": {
          "nom": "Colis accompagné"
        }
      }
    ]
  }
}
```

**Note :** `colis[].category` est chargé depuis la mise à jour du 2026-12-30. Si la réponse ne contient pas `category`, vérifier que le backend est à jour.

---

## 5. Utilisation dans une page

```jsx
import React, { useRef } from 'react';
import { useReactToPrint } from 'react-to-print';
import ReceiptA4 from '../components/Receipts/ReceiptA4';

const ExpeditionDetailPage = ({ expedition }) => {
  const receiptRef = useRef(null);

  const handlePrint = useReactToPrint({
    contentRef: receiptRef,
    documentTitle: `Facture_${expedition.reference || expedition.id}`,
    pageStyle: `
      @page { size: A4; margin: 12mm 0 14mm; }
      html, body { margin: 0; background: #fff; }
    `,
  });

  return (
    <div>
      {/* ... contenu de la page ... */}

      <button onClick={() => handlePrint()}>
        Imprimer / Télécharger la facture
      </button>

      {/* Composant caché dans le DOM, utilisé uniquement à l'impression */}
      <div className="hidden">
        <ReceiptA4
          ref={receiptRef}
          expedition={expedition}
          agency={expedition.agence}
        />
      </div>
    </div>
  );
};
```

**Important :** `agency` est passé directement depuis `expedition.agence` — pas besoin d'un appel séparé.

---

## 6. Points d'attention

| Point | Détail |
|---|---|
| `colis[].articles` | Tableau d'objets `{ designation, quantite, produit_id }` ou tableau de strings. Les deux formats sont gérés par `groupArticles()`. |
| Devise | Toujours lire `expedition.devise_origine`. Ne pas hardcoder `FCFA`. |
| Conversion EUR | Affichée uniquement si la destination est la France (`paysDestination.includes('france')`). |
| Contacts | `ReceiptA4` gère deux formats : champs à plat (`expediteur_nom_prenom`) et objet imbriqué (`expediteur.nom_prenom`). L'API retourne les champs à plat. |
| Logo | `agency.logo` est une URL Supabase Storage. Peut être `null` si l'agence n'en a pas. |
| `react-to-print` v3 | Utiliser `contentRef` (pas `content`). La prop a changé à la v3. |

# API Enregistrement Expédition Client — `POST /api/expedition/client/store`

**Authentification** : requise (`auth:sanctum`), utilisateur de type `client` uniquement. Envoyer `Authorization: Bearer <token>` (token obtenu via `POST /api/login`).

Cette API fait suite au devis (`POST /api/expedition/client/devis`, voir `docs/api-devis-client.md`). Le client a déjà vu ses options de prix ; ici il valide définitivement sa demande. L'expédition créée apparaît immédiatement dans l'écran **"Demandes"** de l'agence de départ choisie (statut `en_attente`), en attente d'acceptation/refus par l'agence.

Le serveur **recalcule systématiquement le tarif** à partir des données brutes envoyées — il ne fait jamais confiance à un montant transmis par le client. Il est donc normal (et attendu) de renvoyer les mêmes données que celles utilisées pour le devis, pas le résultat du devis lui-même.

Trois modes avec des structures différentes : `livraison_domicile`, `recuperation_agence` (tous deux précédés d'un devis via `POST /api/expedition/client/devis`, voir `docs/api-devis-client.md`), et `interville` (précédé d'une simulation via `POST /api/expedition/client/simulate-interville`, voir `docs/api-simulation-et-formats-client.md`).

---

## Mode 1 — `livraison_domicile` (LD)

Crée **une seule expédition** de type `simple`.

### Entrée

```json
{
  "mode": "livraison_domicile",
  "code_pays_depart": "CI",
  "code_pays_destination": "FR",
  "agence_id": "d60b5ab0-f928-4bd7-a4ed-e7e8123b6b37",
  "ville_depart": "Bouaké",
  "ville_destination": "Marseille",

  "expediteur_nom_prenom": "Jean Kouassi",
  "expediteur_telephone": "0102030405",
  "expediteur_email": "jean@example.com",
  "expediteur_adresse": "Rue 12",
  "expediteur_ville": "Bouaké",
  "expediteur_societe": null,
  "expediteur_code_postal": null,
  "expediteur_etat": null,
  "expediteur_quartier": null,
  "expediteur_numero_piece_identite": "CI001234567",
  "expediteur_date_expiration_piece_identite": "2030-01-15",

  "destinataire_nom_prenom": "Marie Dupont",
  "destinataire_telephone": "0601020304",
  "destinataire_email": null,
  "destinataire_adresse": "5 rue de Paris",
  "destinataire_ville": "Marseille",
  "destinataire_societe": null,
  "destinataire_code_postal": "13001",
  "destinataire_etat": null,
  "destinataire_quartier": null,

  "colis": [
    {
      "poids": 1.2,
      "longueur": 30,
      "largeur": 20,
      "hauteur": 15,
      "prix_emballage": 0,
      "articles": [
        { "produit_id": "e8b6a506-0e4b-4ac6-b286-4222489b652c" }
      ]
    }
  ]
}
```

| Champ | Type | Obligatoire | Notes |
|---|---|---|---|
| `mode` | string | Oui | `"livraison_domicile"` |
| `code_pays_depart` / `code_pays_destination` | string (2 lettres) | Oui | Identiques au devis |
| `agence_id` | uuid | Oui | Agence de départ choisie, doit être active |
| `ville_depart` / `ville_destination` | string | Non | **Sans effet sur le calcul en mode LD** (le tarif LD est par zone/pays, pas par ville) — acceptés uniquement pour cohérence avec `devis` (même noms de champs) : si le client les a déjà saisis à l'étape du devis, pas besoin de les redemander ici |
| `expediteur_*` | — | `nom_prenom`, `telephone`, `adresse`, `ville` **requis** ; `email`, `societe`, `code_postal`, `etat`, `quartier` optionnels | Saisie libre par le client (peut expédier pour un tiers) |
| `expediteur_numero_piece_identite` | string, max 50 | **Oui** | Numéro de la pièce d'identité de l'expéditeur (CNI, passeport...) — pas demandé pour le destinataire |
| `expediteur_date_expiration_piece_identite` | date (`YYYY-MM-DD`) | **Oui** | Doit être strictement postérieure à aujourd'hui — une pièce déjà expirée ou expirant aujourd'hui est rejetée |
| `destinataire_*` | — | Mêmes règles que `expediteur_*` (hors pièce d'identité) | |
| `colis[]` | array, min 1 | Oui | |
| `colis[].poids` | number | Oui, min 0.01 | kg |
| `colis[].longueur/largeur/hauteur` | number | Non | cm, sert au calcul du tarif (rapport poids/volume) |
| `colis[].prix_emballage` | number | Non | |
| `colis[].articles[].produit_id` | uuid | Non | Description du contenu uniquement, **aucun impact sur le prix** |
| `colis.{index}.photo` | fichier image (jpeg/png/jpg/webp, max 5 Mo) | Non | **Multipart uniquement** (`multipart/form-data`, pas de JSON) — une photo par colis, champ nommé `colis.0.photo`, `colis.1.photo`, etc. selon l'index dans le tableau `colis[]`. Un échec d'upload individuel n'empêche pas l'enregistrement : le colis est simplement créé sans photo. Disponible en mode LD et Interville, **pas** en mode `recuperation_agence` (pas de notion de colis physique dans ce mode, voir plus bas). |
| `enlevement_domicile` | boolean | Non | Si `true`, déclenche la création immédiate d'une mission d'enlèvement à domicile dès l'enregistrement — évite un second appel à `demander-enlevement` après coup (voir `docs/api-enlevement-livraison-client.md`) |
| `enlevement_mode` | string | **Oui si `enlevement_domicile=true`** | `groupage` \| `express` — même sémantique que sur `demander-enlevement` |
| `enlevement_distance_km` | number ≥ 0 | Non | Distance routière agence↔expéditeur, pour résoudre le tarif fixe en mode `groupage` |
| `enlevement_type_vehicule` | string | Non | `moto` \| `voiture` |

> Le sélecteur de produits pour ce mode doit filtrer côté frontend sur `eligible_ld === true` (mêmes règles que pour le devis — voir `docs/api-devis-client.md`) : `GET /api/produits` ne filtre plus par éligibilité côté serveur.
>
> **Géolocalisation/instructions expéditeur et destinataire** : chaque bloc de contact (`expediteur_*`/`destinataire_*`) accepte aussi `{prefix}_latitude` (nombre, entre -90 et 90), `{prefix}_longitude` (nombre, entre -180 et 180) et `{prefix}_instructions` (string, max 500) — tous optionnels, enregistrés respectivement sur `Expedition.expediteur_latitude`/`longitude`/`instructions_enlevement` et `destinataire_latitude`/`longitude`/`instructions_livraison`. Utiles pour la navigation GPS du livreur en cas d'enlèvement/livraison à domicile ultérieur.
>
> **Pièce d'identité de l'expéditeur** (tous modes) : `expediteur_numero_piece_identite` (string, max 50, **requis**) et `expediteur_date_expiration_piece_identite` (date `YYYY-MM-DD`, **requise**, strictement postérieure à aujourd'hui) — jamais demandés pour le destinataire. `expediteur_whatsapp_number`/`destinataire_whatsapp_number` sont également acceptés (optionnels, format E.164 `^\+[1-9]\d{6,14}$`), distincts du téléphone de contact, pour dupliquer les notifications d'expédition sur WhatsApp.

### Sortie — succès (201)

```json
{
  "success": true,
  "message": "Demande enregistrée avec succès.",
  "expedition": {
    "id": "3c24a6c0-7ee2-4c02-80c3-a7d9b5a1f3ca",
    "reference": "BKE-001202608280001",
    "type_expedition": "simple",
    "statut_expedition": "en_attente",
    "is_demande_client": true,
    "montant_expedition": "27825.00",
    "colis": [ { "code_colis": "LD-001-BKE001", "poids": "1.20", "...": "..." } ],
    "agence": { "nom_agence": "AGENCE BOUAKE", "...": "..." },
    "...": "tous les autres champs de l'expédition"
  }
}
```

### Sortie — échec (422)

```json
{ "success": false, "message": "Aucun tarif trouvé pour l'indice 1.5 vers cette destination pour l'un des colis." }
```

```json
{ "success": false, "message": "Agence invalide ou inactive." }
```

---

## Mode 2 — `recuperation_agence` (Groupage)

Peut créer **plusieurs expéditions en un seul appel** — une par catégorie de produit ayant un type d'expédition choisi. C'est une contrainte du modèle de données : une expédition ne porte qu'un seul `type_expedition`, donc si le client a des produits de catégories différentes destinés à des types différents (ex: une catégorie en DHD Aérien, une autre en CA), cela produit deux expéditions distinctes.

### Entrée

```json
{
  "mode": "recuperation_agence",
  "code_pays_depart": "CI",
  "code_pays_destination": "SN",
  "agence_id": "d60b5ab0-f928-4bd7-a4ed-e7e8123b6b37",
  "ville_depart": "abidjan",
  "ville_destination": "dakar",

  "expediteur_nom_prenom": "Jean Kouassi",
  "expediteur_telephone": "0102030405",
  "expediteur_email": null,
  "expediteur_adresse": "Rue 12",
  "expediteur_ville": "Bouaké",
  "expediteur_societe": null,
  "expediteur_code_postal": null,
  "expediteur_etat": null,
  "expediteur_quartier": null,
  "expediteur_numero_piece_identite": "CI001234567",
  "expediteur_date_expiration_piece_identite": "2030-01-15",

  "destinataire_nom_prenom": "Amadou Diop",
  "destinataire_telephone": "0770000000",
  "destinataire_email": null,
  "destinataire_adresse": "Rue 5",
  "destinataire_ville": "Dakar",
  "destinataire_societe": null,
  "destinataire_code_postal": null,
  "destinataire_etat": null,
  "destinataire_quartier": null,

  "colis": [
    {
      "articles": [
        { "produit_id": "82be688b-0c31-4cef-8b6e-102b7c9cfedb", "poids": 2.5 },
        { "produit_id": "35ec7b5e-679b-4a28-b6c6-70fa36a464bd", "poids": 1.0 }
      ]
    }
  ],

  "types_par_produit": {
    "35ec7b5e-679b-4a28-b6c6-70fa36a464bd": "groupage_dhd_aerien"
  }
}
```

| Champ | Type | Obligatoire | Notes |
|---|---|---|---|
| `mode` | string | Oui | `"recuperation_agence"` |
| `code_pays_depart` / `code_pays_destination` | string (2 lettres) | Oui | |
| `agence_id` | uuid | Oui | |
| `ville_depart` | string | Non | Utile pour DHD (ligne ville-ville) — sert seulement de repli si l'agence n'a pas de ville renseignée (`agence.ville` prime toujours) |
| `ville_destination` | string | Requis pour tester DHD | Idem devis |
| `expediteur_*` / `destinataire_*` | — | Mêmes règles qu'en mode LD (y compris `expediteur_numero_piece_identite`/`expediteur_date_expiration_piece_identite`, obligatoires) | |
| `colis[].articles[].produit_id` | uuid | Oui | Depuis `GET /api/produits` (catalogue complet, pas de filtre) |
| `colis[].articles[].poids` | number | Oui, min 0.01 | |
| `types_par_produit` | object | Oui, sauf si `types_choisis` est envoyé | **Clé** = `produit_id`, **valeur** = `type_expedition`. Format recommandé : fusion des `offres[].types_par_produit` des offres cochées au devis. Prioritaire sur `types_choisis` pour un produit présent dans les deux |
| `types_choisis` | object | Oui, sauf si `types_par_produit` est envoyé | Ancien format. **Clé** = `category_id` (celui retourné par le devis dans `groupes[].category_id`), **valeur** = `type_expedition` choisi parmi ceux proposés dans `groupes[].types_eligibles[].type_expedition` pour ce groupe |

**Recommandé (tout pays)** : fusionner les `offres[].types_par_produit` des offres cochées par le client au devis (voir `docs/api-devis-client.md`, section « Offres DHD / CA »), en renvoyant **le même panier complet** que celui du devis. Le panier est partagé **produit par produit** : une même catégorie peut partir en partie en DHD et en partie en CA, et l'expédition CA regroupe des produits de catégories différentes. Les produits absents de `types_par_produit` ne partent pas : la réponse les liste dans `produit_ids_non_envoyes` (et les catégories entièrement laissées de côté dans `category_ids_non_envoyees`). Pour `CA_COMBINE` (« Tout en CA »), tous les produits ont le type `groupage_ca` : une seule expédition CA est créée avec tous les produits.

**Construction manuelle de `types_choisis`** (ancien fonctionnement, toujours accepté) : après le devis, le frontend a reçu `groupes[]`, chacun avec son `category_id` et ses `types_eligibles[]`. Pour chaque groupe où le client a fait un choix (ou s'il n'y avait qu'un seul type éligible), ajouter l'entrée `{ [category_id]: type_expedition_choisi }`. Une catégorie absente de `types_choisis` est ignorée (aucune expédition créée pour elle).

Les articles envoyés ici doivent être **exactement les mêmes** que ceux du devis (mêmes `produit_id`/`poids`) — le serveur les re-regroupe par catégorie lui-même, il ne fait pas confiance à un regroupement pré-fait côté client.

> **Ce mode ne supporte ni la photo de colis (`colis.{index}.photo`) ni l'enlèvement à domicile intégré (`enlevement_domicile`/...)** , contrairement aux modes LD et Interville — la notion de colis physique individuel n'existe pas ici (poids agrégé par catégorie), et le flux ne déclenche pas de mission dès la création. Pour demander un enlèvement sur une expédition créée via ce mode, utiliser `POST /api/expedition/client/{id}/demander-enlevement` après coup (voir `docs/api-enlevement-livraison-client.md`).

### Sortie — succès total ou partiel (201 si au moins une expédition créée, 422 si aucune)

```json
{
  "success": true,
  "message": "Toutes les demandes ont été enregistrées avec succès.",
  "resultats": [
    {
      "category_id": "7dd51415-f771-43f6-96b0-a5829dfaad2e",
      "success": true,
      "expedition": {
        "id": "c6c7aa70-227a-414d-91fa-377adf858516",
        "reference": "BKE-001202608280002",
        "type_expedition": "groupage_dhd_aerien",
        "statut_expedition": "en_attente",
        "is_demande_client": true,
        "montant_expedition": "9450.00",
        "colis": [
          {
            "code_colis": "GDA-001-BKE001",
            "poids": "3.50",
            "articles": [
              { "produit_id": "82be688b-0c31-4cef-8b6e-102b7c9cfedb", "poids": 2.5 },
              { "produit_id": "35ec7b5e-679b-4a28-b6c6-70fa36a464bd", "poids": 1 }
            ]
          }
        ]
      }
    }
  ]
}
```

`message` varie selon le résultat global :
- `"Toutes les demandes ont été enregistrées avec succès."` — tout a réussi.
- `"Certaines demandes ont été enregistrées, d'autres ont échoué."` — succès partiel (HTTP 201, il faut lire `resultats[]` pour savoir lesquelles ont échoué).
- `"Aucune demande n'a pu être enregistrée."` — échec total (HTTP 422).

La réponse contient aussi `expeditions[]` (une entrée par expédition réellement créée, à privilégier pour l'affichage) , `category_ids_non_envoyees[]` (catégories du panier entièrement laissées de côté) et `produit_ids_non_envoyes[]` (produits du panier laissés de côté). Si aucun produit du panier n'a de type dans `types_par_produit` / `types_choisis`, la réponse est un 422 `"Aucune catégorie de produits ne correspond aux types choisis."`.

Chaque entrée de `resultats[]` a `success: false` avec un `message` au lieu d'`expedition` si sa création a échoué (ex: plus de tarif disponible entre le devis et l'enregistrement) — les autres catégories du même appel ne sont pas affectées.

---

## Mode 3 — `interville`

Crée **une seule expédition** de type `interville`. À utiliser après une simulation via `POST /api/expedition/client/simulate-interville` (voir `docs/api-simulation-et-formats-client.md`).

### Entrée

```json
{
  "mode": "interville",
  "agence_id": "d60b5ab0-f928-4bd7-a4ed-e7e8123b6b37",
  "destinataire_commune_id": "uuid-commune-bouake",

  "expediteur_nom_prenom": "Jean Kouassi",
  "expediteur_telephone": "0102030405",
  "expediteur_email": null,
  "expediteur_adresse": "Rue 12",
  "expediteur_ville": "Abidjan",
  "expediteur_societe": null,
  "expediteur_code_postal": null,
  "expediteur_etat": null,
  "expediteur_quartier": null,
  "expediteur_numero_piece_identite": "CI001234567",
  "expediteur_date_expiration_piece_identite": "2030-01-15",

  "destinataire_nom_prenom": "Marie Yao",
  "destinataire_telephone": "0708090100",
  "destinataire_email": null,
  "destinataire_adresse": "Rue du marché",
  "destinataire_ville": "Bouaké",
  "destinataire_societe": null,
  "destinataire_code_postal": null,
  "destinataire_etat": null,
  "destinataire_quartier": null,

  "colis": [
    { "poids": 5, "longueur": 40, "largeur": 30, "hauteur": 20, "format_colis_id": "uuid-format-moyen" }
  ]
}
```

| Champ | Type | Obligatoire | Notes |
|---|---|---|---|
| `mode` | string | Oui | `"interville"` |
| `agence_id` | uuid | Oui | Agence de départ choisie, doit être active **et avoir une commune configurée** (`agence.commune_id`) — sinon `"Aucune commune n'est associée à votre agence."` |
| `destinataire_commune_id` | uuid | Oui | Commune d'arrivée — pas une ville en texte libre, voir `docs/api-simulation-et-formats-client.md` pour comment la résoudre |
| `expediteur_*` | — | `nom_prenom`, `telephone`, `adresse`, `ville` requis ; le reste optionnel | Comme les autres modes. `expediteur_ville` n'a qu'un rôle d'affichage — **la commune de départ réelle est toujours celle de l'agence** (`agence.commune_id`), jamais déduite de ce champ |
| `expediteur_numero_piece_identite` | string, max 50 | **Oui** | Numéro de la pièce d'identité de l'expéditeur — pas demandé pour le destinataire |
| `expediteur_date_expiration_piece_identite` | date (`YYYY-MM-DD`) | **Oui** | Doit être strictement postérieure à aujourd'hui |
| `destinataire_*` | — | Mêmes règles que `expediteur_*` (hors pièce d'identité) | `destinataire_ville` a aussi un rôle d'affichage uniquement — la commune réelle vient de `destinataire_commune_id` |
| `colis[]` | array, min 1 | Oui | |
| `colis[].poids` | number | Oui, min 0.01 | kg |
| `colis[].longueur/largeur/hauteur` | number | Non | cm |
| `colis[].format_colis_id` | uuid | Non | Voir `GET /api/expedition/client/formats-colis` — si omis, le format par défaut du backoffice est utilisé |
| `colis[].prix_emballage` | number | Non | |
| `colis.{index}.photo` | fichier image (jpeg/png/jpg/webp, max 5 Mo) | Non | Même principe qu'en mode LD — multipart, un champ par index de colis, upload best-effort |
| `enlevement_domicile` / `enlevement_mode` / `enlevement_distance_km` / `enlevement_type_vehicule` | — | Voir mode LD ci-dessus | Mêmes champs, même comportement (déclenche la mission d'enlèvement dès l'enregistrement) |

### Sortie — succès (201)

```json
{
  "success": true,
  "message": "Demande enregistrée avec succès.",
  "expedition": {
    "id": "dee91b34-eaee-4eab-a04b-fbf0f8bdcb2c",
    "reference": "RDKWDB202609080001",
    "type_expedition": "interville",
    "statut_expedition": "en_attente",
    "is_demande_client": true,
    "montant_base": "3000.00",
    "pourcentage_prestation": "0.00",
    "montant_prestation": "0.00",
    "montant_expedition": "3000.00",
    "colis": [ { "code_colis": "DHD-AR-001-RDKWDB", "poids": "5.00", "format_colis_id": "uuid-format-moyen", "...": "..." } ],
    "agence": { "nom_agence": "Agence ...", "commune_id": "uuid-commune-agence", "...": "..." },
    "...": "tous les autres champs de l'expédition"
  }
}
```

**Note sur `code_colis`** : le préfixe généré pour l'Interville retombe actuellement sur `DHD-AR` par défaut (limitation connue, partagée avec le générateur de code équivalent côté agence — l'Interville n'a pas encore son propre préfixe dédié dans aucun des deux). Le code reste unique et fonctionnel, seul le préfixe visuel n'est pas idéal ; sans impact sur le fonctionnement.

### Sortie — échec (422)

```json
{ "success": false, "message": "Agence invalide ou inactive." }
```
```json
{ "success": false, "message": "Aucune commune n'est associée à votre agence." }
```
```json
{ "success": false, "message": "Le format \"Moyen\" n'est pas encore pris en charge sur ce trajet." }
```

---

## Erreurs communes aux trois modes

**Non authentifié (401)**
```json
{ "success": false, "message": "Unauthenticated.", "error": "Unauthenticated." }
```
(comportement standard de toutes les routes protégées de cette API — pas spécifique à cet endpoint)

**Validation (422)**
```json
{ "success": false, "errors": { "expediteur_telephone": ["The expediteur telephone field is required."] } }
```

**Mode manquant/invalide (422)**
```json
{ "success": false, "errors": { "mode": ["Le mode doit être 'livraison_domicile' ou 'recuperation_agence'."] } }
```

**Agence invalide ou inactive (422)**
```json
{ "success": false, "message": "Agence invalide ou inactive." }
```

---

## Notes pour l'implémentation frontend

- **Toujours enchaîner devis → enregistrement**, jamais l'un sans l'autre : le devis sert à afficher les prix et les types possibles, l'enregistrement matérialise la demande.
- L'utilisateur doit être **connecté** pour appeler `store` (contrairement au devis, public). Prévoir l'inscription/connexion juste avant cette étape si le client ne l'est pas encore.
- En mode groupage, si un groupe n'avait qu'**un seul** type éligible au devis, il n'est pas nécessaire de demander un choix explicite au client — l'inclure quand même dans `types_choisis` avec ce type unique.
- Le champ `reference` de l'expédition créée (ex: `BKE-001202608280001`) est généré automatiquement et peut servir de numéro de suivi affiché au client.
- `code_colis` est généré côté serveur, pas besoin de le calculer côté client.
- Après un succès partiel en mode groupage, afficher clairement au client quelles catégories ont bien été enregistrées et lesquelles ont échoué (avec le `message` d'erreur associé) — ne pas faire croire que tout a été pris en compte.

---

## `GET /api/expedition/client/list`

**Authentification** : requise, client uniquement.

Liste complète (pas de pagination — même comportement que la liste des expéditions côté agence) des expéditions du client connecté, triées par date de création décroissante.

### Paramètres (query string, tous optionnels)

| Paramètre | Type | Description |
|---|---|---|
| `statut` | string | Filtre sur `statut_expedition` (ex: `en_attente`, `accepted`, `refused`, `cancelled`, `termined`, ...) |
| `type_expedition` | string | Filtre sur `type_expedition` (`simple`, `groupage_ca`, `groupage_dhd_aerien`, `groupage_dhd_maritime`, `interville`) |
| `date_debut` | date (`YYYY-MM-DD`) | Filtre `created_at >= date_debut` |
| `date_fin` | date (`YYYY-MM-DD`) | Filtre `created_at <= date_fin` |

```
GET /api/expedition/client/list
GET /api/expedition/client/list?statut=en_attente
GET /api/expedition/client/list?type_expedition=groupage_dhd_aerien&date_debut=2026-08-01
```

### Sortie — succès (200)

`data` est un **tableau simple** (pas d'enveloppe de pagination), avec `agence` et `colis` chargés pour chaque expédition.

```json
{
  "success": true,
  "message": "Liste des expéditions récupérée avec succès",
  "data": [
    {
      "id": "13f30b49-1fab-4a91-ab9e-91df8e5cfa28",
      "reference": "BKE-001202608280001",
      "type_expedition": "simple",
      "statut_expedition": "en_attente",
      "montant_expedition": "27825.00",
      "expediteur": { "nom_prenom": "Jean K", "...": "..." },
      "destinataire": { "nom_prenom": "Marie D", "...": "..." },
      "colis": [ { "code_colis": "LD-001-BKE001", "...": "..." } ],
      "agence": { "nom_agence": "AGENCE BOUAKE", "...": "..." },
      "...": "tous les autres champs de l'expédition"
    }
  ]
}
```

---

## `GET /api/expedition/client/show/{id}`

**Authentification** : requise, client uniquement. Un client ne peut consulter que **ses propres** expéditions (isolation stricte par `user_id`, vérifié en test).

### Sortie — succès (200)

```json
{
  "success": true,
  "message": "Expédition récupérée avec succès",
  "data": { "id": "13f30b49-1fab-4a91-ab9e-91df8e5cfa28", "...": "tous les champs, agence + colis chargés" }
}
```

### Sortie — introuvable ou n'appartient pas au client (404)

```json
{ "success": false, "message": "Expédition non trouvée" }
```

---

## `PUT /api/expedition/client/cancel/{id}`

**Authentification** : requise, client uniquement.

Annule une expédition du client connecté, uniquement si son statut est encore `en_attente` ou `accepted` (avant tout traitement physique par l'agence). Passe le statut à `cancelled`.

### Entrée

```json
{ "motif_annulation": "Changement de plan" }
```

| Champ | Type | Obligatoire |
|---|---|---|
| `motif_annulation` | string, max 500 | Oui |

### Sortie — succès (200)

```json
{
  "success": true,
  "message": "Expédition annulée avec succès",
  "data": {
    "id": "13f30b49-1fab-4a91-ab9e-91df8e5cfa28",
    "statut_expedition": "cancelled",
    "motif_annulation": "Changement de plan",
    "date_annulation": "2026-08-28T10:25:00.000000Z",
    "...": "..."
  }
}
```

### Sortie — non trouvée / non éligible (404)

Retourné si l'expédition n'existe pas, n'appartient pas au client, ou n'est plus dans un statut annulable (déjà en cours de traitement, déjà annulée, etc.) :

```json
{ "success": false, "message": "Expédition non trouvée ou non éligible à l'annulation." }
```

### Sortie — validation (422)

```json
{ "success": false, "errors": { "motif_annulation": ["The motif annulation field is required."] } }
```

---

## `GET /api/expedition/client/statistics`

**Authentification** : requise, client uniquement.

Compteurs agrégés sur l'ensemble des expéditions du client connecté (tous statuts confondus, pas de filtre).

### Sortie — succès (200)

```json
{
  "success": true,
  "message": "Statistiques récupérées avec succès",
  "data": {
    "total": 5,
    "en_attente": 1,
    "accepted": 1,
    "refused": 0,
    "cancelled": 1,
    "en_cours": 2,
    "termined": 0,
    "montant_total": "142300.00",
    "montant_paye": "27825.00"
  }
}
```

| Champ | Description |
|---|---|
| `total` | Nombre total d'expéditions du client |
| `en_attente` / `accepted` / `refused` / `cancelled` / `termined` | Comptage par statut exact |
| `en_cours` | Regroupe tous les statuts intermédiaires de traitement (`en_cours_enlevement`, `en_cours_depot`, `recu_agence_depart`, `en_transit_entrepot`, `depart_expedition_succes`, `arrivee_expedition_succes`, `recu_agence_destination`, `en_cours_livraison`) — pratique pour un badge "en cours" unique côté UI sans exposer les 8 statuts individuellement |
| `montant_total` | Somme de `montant_expedition` sur toutes les expéditions du client |
| `montant_paye` | Somme de `montant_expedition` restreinte aux expéditions dont `statut_paiement = paye` |

---

## `GET /api/expedition/client/factures`

**Authentification** : requise, client uniquement.

Liste en lecture seule des factures émises sur toutes les expéditions du client connecté (la génération reste une action agence, voir le workflow agence). Triées par date d'émission décroissante.

### Sortie — succès (200)

```json
{
  "success": true,
  "message": "Liste des factures récupérée avec succès",
  "data": [
    {
      "id": "uuid-facture",
      "numero": "FAC-2026-00123",
      "emise_le": "2026-09-10T08:00:00.000000Z",
      "montant_total": "27825.00",
      "statut": "payee",
      "expedition": { "id": "uuid-expedition", "reference": "BKE-001202608280001", "pays_depart": "Côte d'Ivoire", "pays_destination": "France" },
      "...": "..."
    }
  ]
}
```

## `GET /api/expedition/client/factures/{id}/download`

Télécharge le PDF de la facture (doit appartenir à une expédition du client connecté).

**Sortie — introuvable (404)**
```json
{ "success": false, "message": "Facture non trouvée" }
```

---

## `GET /api/expedition/client/{id}/evaluation`

**Authentification** : requise, client uniquement.

Consulte l'évaluation déjà laissée sur une expédition du client connecté, s'il y en a une.

### Sortie — succès (200)

```json
{ "success": true, "data": { "id": "uuid-evaluation", "expedition_id": "uuid-expedition", "note": 5, "commentaire": "Service rapide", "created_at": "..." } }
```

`data: null` si aucune évaluation n'a encore été laissée — pas une erreur 404.

## `POST /api/expedition/client/{id}/evaluation`

Évalue le service pour une expédition du client connecté — **uniquement possible une fois le colis effectivement remis** (`statut_expedition = termined`) et **une seule fois par expédition** (contrainte unique en base).

### Entrée

```json
{ "note": 5, "commentaire": "Service rapide et livreur ponctuel." }
```

| Champ | Type | Obligatoire | Notes |
|---|---|---|---|
| `note` | integer, entre 1 et 5 | Oui | |
| `commentaire` | string, max 1000 | Non | |

### Sortie — succès (201)

```json
{ "success": true, "message": "Évaluation enregistrée avec succès", "data": { "id": "uuid-evaluation", "note": 5, "commentaire": "...", "...": "..." } }
```

### Erreurs (422)

**Expédition pas encore terminée**
```json
{ "success": false, "message": "Cette expédition ne peut pas encore être évaluée." }
```

**Déjà évaluée**
```json
{ "success": false, "message": "Cette expédition a déjà été évaluée." }
```

---

## Endpoints associés (rappel)

| Endpoint | Auth | Usage |
|---|---|---|
| `GET /api/agences` / `GET /api/agences/{id}` | Non | Liste/profil des agences |
| `GET /api/produits` | Non | Catalogue produits (`?code_pays=` uniquement — filtre d'éligibilité à la charge du frontend) |
| `POST /api/expedition/client/devis` | Non | Devis LD/Groupage (voir `docs/api-devis-client.md`) |
| `POST /api/expedition/client/simulate-interville` | Oui (client) | Simulation Interville (voir `docs/api-simulation-et-formats-client.md`) |
| `GET /api/expedition/client/formats-colis` | Oui (client) | Formats de colis du backoffice du client (voir `docs/api-simulation-et-formats-client.md`) |
| `POST /api/expedition/client/store` | Oui (client) | Enregistrement de la demande, 3 modes (documenté ci-dessus) |
| `GET /api/expedition/client/list` | Oui (client) | Liste des expéditions du client connecté |
| `GET /api/expedition/client/show/{id}` | Oui (client) | Détail d'une expédition du client |
| `PUT /api/expedition/client/cancel/{id}` | Oui (client) | Annulation d'une demande |
| `GET /api/expedition/client/statistics` | Oui (client) | Compteurs par statut + montants |
| `GET /api/expedition/client/factures` | Oui (client) | Liste des factures du client |
| `GET /api/expedition/client/factures/{id}/download` | Oui (client) | Téléchargement PDF d'une facture |
| `GET /api/expedition/client/{id}/evaluation` | Oui (client) | Consulter l'évaluation d'une expédition |
| `POST /api/expedition/client/{id}/evaluation` | Oui (client) | Évaluer le service (expédition terminée uniquement) |
| `GET /api/expedition/client/grille-tarifs-enlevement` | Oui (client) | Grille tarifaire enlèvement/livraison (voir `docs/api-enlevement-livraison-client.md`) |
| `.../demander-enlevement` / `.../demander-livraison` | Oui (client) | Demande d'enlèvement/livraison à domicile (voir `docs/api-enlevement-livraison-client.md`) |
| `GET /api/expedition/client/{id}/missions` | Oui (client) | Missions liées à une expédition, avec preuve et contact livreur (voir `docs/api-enlevement-livraison-client.md`) |

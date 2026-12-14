# API — Modification de contact & Annulation d'expédition (App Client)

> **Date d'ajout :** 2026-12-13  
> **Concerne :** application mobile client uniquement  
> **Base URL :** toutes les routes commencent par `/api/` et nécessitent le header `Authorization: Bearer <token>`

---

## Contexte métier

Jusqu'ici, un client pouvait annuler une expédition seulement tant qu'elle n'avait pas encore été acceptée par l'agence. Deux nouvelles capacités ont été ajoutées :

1. **Modifier les infos de contact** (expéditeur / destinataire) même après la validation de l'agence, tant que le colis n'est pas parti du pays.
2. **Demander l'annulation** à n'importe quel moment avant le départ, avec un motif. Selon l'état du colis, l'annulation est soit immédiate, soit soumise à validation de l'agence.

---

## 1. Modifier les infos de contact

### Route

```
PUT /expedition/client/{id}/modifier-contact
```

### Quand l'utiliser

Afficher un bouton "Modifier" sur la fiche de l'expédition tant que `statut_expedition` est l'un des suivants :

| Statut | Libellé affiché |
|---|---|
| `en_attente` | En attente de validation |
| `accepted` | Validé par l'agence |
| `en_cours_enlevement` | Enlèvement en cours |
| `en_cours_depot` | En cours de dépôt |
| `recu_agence_depart` | Reçu à l'agence de départ |
| `en_transit_entrepot` | En transit vers l'entrepôt |

Une fois le statut passé à `depart_expedition_succes` (colis parti du pays), le bouton doit disparaître — la modification n'est plus possible.

### Corps de la requête

Envoyer uniquement les blocs que l'on veut modifier (`expediteur`, `destinataire`, ou les deux). Chaque bloc ne contient que les champs à changer — les autres sont conservés.

```json
{
  "expediteur": {
    "nom_prenom": "Marie Dupont",
    "telephone": "+33612345678",
    "email": "marie@example.com",
    "adresse": "12 rue des Lilas",
    "quartier": "Cocody",
    "ville": "Abidjan",
    "code_postal": "01"
  },
  "destinataire": {
    "nom_prenom": "Jean Martin",
    "telephone": "+33698765432"
  }
}
```

**Champs autorisés** (les autres sont ignorés) :
- `nom_prenom` — string, max 255
- `telephone` — string, max 30, chiffres/espaces/+/()/-
- `email` — email valide ou null
- `adresse` — string, max 500
- `quartier` — string, max 255
- `ville` — string, max 255
- `code_postal` — string, max 20

**Ce qu'on ne peut PAS modifier :** le type d'expédition, les colis (poids, dimensions, articles), le tarif, les modes d'enlèvement/livraison.

### Réponse succès (`200`)

```json
{
  "success": true,
  "message": "Informations de contact mises à jour",
  "data": { /* objet expédition complet */ }
}
```

### Réponse erreur — trop tard (`404`)

```json
{
  "success": false,
  "message": "Expédition non trouvée ou non modifiable."
}
```

---

## 2. Demander l'annulation

### Route

```
POST /expedition/client/{id}/demande-annulation
```

### Corps de la requête

```json
{
  "motif": "Le destinataire a annulé sa commande."
}
```

### Comportement selon l'état du colis

Le backend applique automatiquement la bonne logique selon le statut de l'expédition au moment de la requête.

#### Cas A — Annulation immédiate

**Statuts concernés :** `en_attente`, `accepted`

Le colis n'est pas encore physiquement à l'agence. L'annulation est appliquée directement, sans validation tierce.

```json
{
  "success": true,
  "message": "Expédition annulée",
  "data": {
    "statut_expedition": "cancelled",
    "motif_annulation": "Le destinataire a annulé sa commande.",
    ...
  }
}
```

**UI recommandée :** message de confirmation "Votre expédition a été annulée."

#### Cas B — Demande envoyée à l'agence

**Statuts concernés :** `en_cours_enlevement`, `en_cours_depot`, `recu_agence_depart`

Le colis est déjà pris en charge par l'agence. La demande est mise en attente — l'agence doit la valider.

```json
{
  "success": true,
  "message": "Demande d'annulation envoyée. Elle sera traitée par l'agence.",
  "data": {
    "demande_annulation_statut": "en_attente",
    "demande_annulation_par": "client",
    ...
  }
}
```

**UI recommandée :** badge "Annulation demandée" sur la fiche de l'expédition, en attendant la réponse de l'agence.

#### Cas C — Demande envoyée au backoffice

**Statuts concernés :** `en_transit_entrepot`

Le colis a quitté l'agence vers le centre de transit. C'est le backoffice qui valide.

```json
{
  "success": true,
  "message": "Demande d'annulation envoyée. Elle sera traitée par l'agence.",
  "data": {
    "demande_annulation_statut": "en_attente",
    ...
  }
}
```

**UI recommandée :** identique au Cas B.

#### Erreur — demande déjà en cours (`409`)

```json
{
  "success": false,
  "message": "Une demande d'annulation est déjà en cours"
}
```

#### Erreur — trop tard / non trouvé (`404`)

```json
{
  "success": false,
  "message": "Expédition non trouvée ou non annulable."
}
```

---

## 3. Afficher l'état d'une demande en attente

Utiliser la route existante `GET /expedition/client/show/{id}` — l'objet expédition retourné inclut maintenant ces champs :

| Champ | Type | Description |
|---|---|---|
| `demande_annulation_statut` | `en_attente` / `validee` / `rejetee` / `null` | État de la demande |
| `demande_annulation_par` | `client` / `agence` / `null` | Qui a initié la demande |
| `demande_annulation_motif` | string / null | Motif saisi |
| `demande_annulation_le` | datetime / null | Horodatage |

### Logique d'affichage recommandée

```
si demande_annulation_statut == "en_attente"
  → afficher badge "Annulation en cours de traitement"
  → masquer le bouton "Demander l'annulation" (éviter doublon)

si demande_annulation_statut == "rejetee"
  → afficher "Votre demande d'annulation a été refusée"
  → le motif_annulation contient la raison du refus
  → permettre une nouvelle demande si le statut le permet encore

si statut_expedition == "cancelled"
  → afficher "Expédition annulée"
  → motif_annulation contient la raison finale
```

---

## 4. Notifications push

Quand l'agence ou le backoffice traite une demande d'annulation, le client reçoit une notification push de type `expedition_annulee` (si l'annulation est validée). Aucune notification n'est envoyée en cas de rejet — le client doit rafraîchir la fiche pour voir le statut `rejetee`.

> **Note :** le type `expedition_annulee` est à brancher dans le gestionnaire de notifications push existant de l'app, au même titre que les autres types déjà gérés (voir `docs/NOTIFICATIONS_A_INTEGRER.md`).

---

## 5. Résumé des règles UX

| Statut expédition | Bouton "Modifier contact" | Bouton "Annuler" |
|---|---|---|
| `en_attente` | ✅ Oui | ✅ Oui (immédiat) |
| `accepted` | ✅ Oui | ✅ Oui (immédiat) |
| `en_cours_enlevement` | ✅ Oui | ✅ Oui (demande agence) |
| `en_cours_depot` | ✅ Oui | ✅ Oui (demande agence) |
| `recu_agence_depart` | ✅ Oui | ✅ Oui (demande agence) |
| `en_transit_entrepot` | ✅ Oui | ✅ Oui (demande backoffice) |
| `depart_expedition_succes` et au-delà | ❌ Non | ❌ Non |
| `cancelled` | ❌ Non | ❌ Non |
| Demande `en_attente` active | ✅ Oui | ❌ Non (déjà en cours) |

# Rapport de tests — étapes, photo de colis, pièce d'identité, détail d'expédition

Date : 24 décembre 2026 · Application client (`client-app`)

## Résultat

**58 vérifications sur 58 réussies**, après correction d'un bug trouvé pendant les tests (voir plus bas).

Les tests tournent dans Chrome, sur la version compilée de l'application, écran de téléphone (390 × 844). **L'API est simulée** : le serveur réel n'a pas été appelé. Les formulaires sont ouverts à partir de brouillons préparés, comme si le client revenait sur une saisie en cours.

## Ce qui a été testé

### 1. Photo du colis obligatoire — 26 vérifications

| Parcours | Résultat |
|---|---|
| Interville | 8/8 |
| International, livraison à domicile | 8/8 |
| International, groupage (retrait en agence) | 9/9 |
| Groupage, photo gardée dans le brouillon | 1/1 |

Pour chaque parcours :
- un brouillon sans photo, arrivé à la dernière étape, est renvoyé à l'étape Colis ou Articles ;
- « Continuer » reste bloqué sans photo, et le champ est annoncé obligatoire ;
- le prix s'affiche quand même, la photo ne sert qu'à l'enregistrement ;
- avec la photo, la demande part en multipart avec le champ `colis[0][photo]` ;
- aucune erreur JavaScript.

En groupage, les articles et les modes choisis par catégorie sont toujours envoyés avec la photo.

### 2. Numéro de pièce d'identité obligatoire — 15 vérifications

Testé en interville et en international :
- le champ est marqué « * » ;
- sans numéro, on reste à l'étape Expéditeur, avec un message d'erreur et le champ mis en évidence ;
- un numéro fait seulement d'espaces est refusé ;
- avec un numéro, on passe à l'étape suivante, et ce numéro est bien envoyé à l'enregistrement ;
- une pièce expirée reste bloquante.

### 3. Barre d'étapes — 10 vérifications

Un clic sur une étape plus loin s'arrête à la première étape incomplète :

| Cas | Arrêt attendu | Résultat |
|---|---|---|
| Interville, photo manquante | étape 2 | OK |
| Interville, destinataire incomplet | étape 3, champs en erreur | OK |
| Interville, numéro de pièce manquant | étape 3 | OK |
| Interville, tout est complet | étape 4 directement | OK (après correction) |
| International, photo manquante | étape 2 | OK |
| Groupage, téléphone du destinataire vide | étape 4 | OK |
| Groupage, tout est complet | étape 5 directement | OK |

Le retour en arrière reste libre.

### 4. Page de détail d'une expédition — 7 vérifications

- **Bouton facture** : il apparaît une seule fois, en haut de la page, au-dessus du Suivi. Il est masqué pour une expédition annulée.
- **Frise de suivi** (étapes cochées d'après le statut quand les dates manquent) :

| Statut | Prochaine étape affichée |
|---|---|
| Arrivé à destination, sans dates (cas de la capture) | Reçu à l'agence d'arrivée |
| Reçu à l'agence de départ, sans dates | Transféré à l'entrepôt |
| Interville, reçu à l'agence d'arrivée | Remis au destinataire |
| Statut en retard mais date de dépôt connue | Transféré à l'entrepôt |
| En attente | Déposé à l'agence de départ |

## Bug trouvé et corrigé

En interville, le tarif n'est calculé qu'à partir de l'étape 2. Depuis l'étape 1, un clic sur l'étape 4 était donc arrêté à l'étape 2, avec « Complétez les informations des colis », alors que tout était rempli. Le contrôle du saut ne regarde plus le tarif.

Rien ne peut partir sans prix : « Vérifier ma demande » reste bloqué tant que le tarif manque. Vérifié : après le saut direct à l'étape 4, ce bouton s'active.

Correction dans `src/pages/Expedition/IntervilleFormPage.jsx`, en local, pas encore poussée.

## Ce qui n'a pas été testé

- **Le serveur réel**. C'est le point le plus important pour le groupage : la doc API ne prévoit pas de photo dans ce mode. Il faut vérifier en prod que la demande est acceptée, et si la photo est gardée ou ignorée.
- La prise de photo avec l'appareil photo d'un vrai téléphone, et le refus des photos de plus de 5 Mo.
- La saisie complète depuis l'étape 1, champ par champ : les tests partent de brouillons préparés.
- Plusieurs colis dans une même expédition, et l'enlèvement à domicile combiné à la photo.
- Safari et iPhone.

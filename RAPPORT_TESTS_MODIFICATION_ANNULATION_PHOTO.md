# Rapport de tests — modification, annulation et photo de colis

**Date :** 14/12/2026 · **Application :** client (`client-app`) · **Code testé :** modifications locales non commitées

## Résultat

**36 vérifications réussies sur 36**, avec une **API simulée**. Aucun appel n'est parti vers le serveur réel : ces tests montrent que l'application se comporte comme le décrit la documentation, pas que le backend respecte ce contrat.

Le build de production passe et le lint ne signale rien sur les fichiers contrôlés (pages et composants d'expédition, service, store, statuts).

**Conditions :** build de production, Chrome sans interface, écran de 390 × 844, pays de départ CI, compte fictif.

## Détail

| Domaine | Scénario | Résultat |
|---|---|---|
| Boutons | `en_attente`, `accepted` : « Modifier » et « Annuler cette demande » | OK |
| Boutons | `en_cours_enlevement`, `en_cours_depot`, `recu_agence_depart`, `en_transit_entrepot` : « Modifier » et « Demander l'annulation » | OK |
| Boutons | `depart_expedition_succes`, `termined`, `cancelled` : aucun bouton | OK |
| Annulation | Demande en attente : bandeau affiché, pas de seconde demande | OK |
| Annulation | Demande refusée : message et motif, nouvelle demande possible | OK |
| Annulation | Motif obligatoire | OK |
| Annulation | Immédiate : `POST /demande-annulation` avec `{ motif }`, fiche annulée | OK |
| Annulation | Soumise à validation : bandeau « en cours de traitement » | OK |
| Annulation | Erreur 409 : message du serveur affiché | OK |
| Contact | Aucun changement : rien n'est envoyé | OK |
| Contact | Nom vidé ou e-mail invalide : refusé | OK |
| Contact | Seul le champ modifié est envoyé (`PUT /modifier-contact`) | OK |
| Contact | Fiche mise à jour, formulaire fermé | OK |
| Contact | Erreur 404 : message affiché | OK |
| Photo (Interville et domicile) | Brouillon sans photo : retour à l'étape Colis | OK |
| Photo (Interville et domicile) | « Continuer » bloqué sans photo, débloqué avec | OK |
| Photo (Interville et domicile) | Mention « Obligatoire » ; prix affiché même sans photo | OK |
| Photo (Interville et domicile) | Envoi en `multipart/form-data` avec `colis[0][photo]` | OK |

## Non testé

- **Serveur réel** : routes, formats de réponse, enregistrement de la photo et son affichage (`photo_url`) sur la fiche.
- **Téléphone réel** : appareil photo, compression d'une grosse photo, refus d'un fichier de plus de 5 Mo ou d'un mauvais format.
- **Notification** `expedition_annulee` et mise à jour en temps réel.
- **Plusieurs colis** dans un même envoi (seul le cas à un colis a été joué).
- **Enlèvement à domicile combiné à la photo**.
- **Saisie complète depuis l'étape 1** : les parcours d'envoi partent d'un brouillon prérempli.
- **Safari / iOS**.

## Points à régler avec le backend

1. **Mode « récupération en agence » (international)** : la photo n'y est pas exigée, l'API n'en acceptant pas dans ce mode.
2. **Photo facultative côté API** : l'obligation n'existe que dans l'application.
3. **Motif de refus d'une annulation** : lu dans `motif_annulation`, comme l'indique la documentation. À confirmer sur un refus réel.

## À faire avant publication

Sur un compte de test avec le vrai serveur : un envoi avec photo depuis un téléphone, une modification de contact, une annulation immédiate, puis une annulation validée et une refusée par l'agence.

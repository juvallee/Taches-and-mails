# Historique des versions — fork Julien

Branche de développement : `julien/filtres-couleurs`. Le projet d’origine et la branche `main` ne sont pas modifiés. Les XPI publiés sont des versions de test non signées. Chaque lien pointe vers le commit exact de la version, pour rester utilisable même après remplacement du XPI sur la branche.

## 2.0.1 — 26/12/2026

### Ajouts
- Suppression des clients, projets et fiches événement avec confirmation.
- Les tâches des projets supprimés sont conservées et deviennent indépendantes.
- Possibilité de délier un événement de l’agenda en conservant la fiche et ses mails.

### Corrections
- Détection des événements introuvables dans l’agenda, après actualisation ou contrôle périodique.
- Nouveau bouton « Réajouter à l’agenda » : vérification de l’ancien lien et nouvel identifiant stable pour éviter les doublons.
- Protection des données contre les réponses tardives de l’agenda ; aucune suppression ni recréation automatique lorsque l’agenda est indisponible.
- Aucun mail ni événement natif de Thunderbird/Google n’est supprimé lors d’une suppression dans le module.

### Validation
- Tests automatisés : suppression, liens d’agenda, recréation, hors ligne, filtres et conservation des tâches.
- Retours utilisateur sur la 2.0.0 : fonctionnement général et ajout à l’agenda confirmés ; corrections 2.0.1 à valider dans Thunderbird réel.

[Télécharger le XPI 2.0.1](https://github.com/juvallee/Taches-and-mails/raw/976e82e2bc9165ac210f088dc3264378b653a20d/taches-mails-2.0.1.xpi)

## 2.0.0 — 26/12/2026

### Ajouts
- Interface à trois onglets : Tâches, Projets, Planning.
- Hiérarchie clients → projets → tâches, association de mails à tous les niveaux.
- Filtres par mails liés, conversations et correspondants ; agrégation dédoublonnée des éléments enfants.
- Couleur personnalisable sans couleur imposée par la priorité.
- Événements : réunions, tournages, repérages, postproduction, livraisons.
- Statuts option, confirmé et réalisé ; dates et horaires, lieu et notes.
- Création ou association d’événements dans les agendas natifs de Thunderbird, y compris les agendas Google configurés.
- Archivage des projets et sauvegarde des données de production avec les tâches existantes.

### Base et validation
- Reprise du XPI 1.7.0 fourni par Julien (non publié séparément sur cette branche).
- Tests automatisés et simulation de la vue Thunderbird 162.0 ; premiers essais réels positifs de Julien.

[Télécharger le XPI 2.0.0](https://github.com/juvallee/Taches-and-mails/raw/fb11ea4db791b3801e64eca918e5b10a40afb5c7/taches-mails-2.0.0.xpi)

## 1.5.7 — 25/12/2026

### Ajouts et améliorations
- Filtres par tâche : conversations, tous les mails des correspondants, coloration facultative.
- Réglages mémorisés par tâche.
- Filtrage dans le même onglet (sans créer un onglet de recherche).
- Palette élargie et corrections d’affichage des cases et des couleurs.
- Documentation et tests actualisés.

### Base
- Première version publiée sur le fork, issue du projet commun en version 1.4.2.
- Tests automatisés, simulations Thunderbird 162.0 et expérimentation locale.

[Télécharger le XPI 1.5.7](https://github.com/juvallee/Taches-and-mails/raw/b5344ade9d3592d7435efa16ee9126fc94f3bc3e/taches-mails-1.5.7.xpi)

## Pour les prochaines versions

- Actualiser cet historique à chaque version, en distinguant ajouts, corrections et validation.
- Créer une release GitHub liée au commit exact de la version et y joindre ou lier le XPI correspondant.
- Préserver les versions précédentes ; ne pas déplacer les tags existants.

# Tâches & Mails — 2.0.1 (version de test)

Fork personnel de [Tâches et mails](https://github.com/ahachechsaintnazaire-afk/Taches-and-mails), basé sur le XPI 1.7.0 fourni par Julien. Le projet original et la branche `main` ne sont pas modifiés.

## Installation

Exportez vos données depuis les réglages de la 1.7.0, puis installez `taches-mails-2.0.1.xpi` **par-dessus** la version précédente, sans désinstaller celle-ci. Le même identifiant d'extension permet de conserver le stockage. Cette version est non signée et destinée à des essais ; utilisez le mode de chargement accepté par votre Thunderbird.

## Utilisation

- **Tâches** : liste historique, priorités sans couleur imposée, échéances, états configurables, glisser-déposer, rapport et transfert. Le champ Projet permet de rattacher une tâche existante sans déplacer ses mails.
- **Projets** : créez un client, puis un ou plusieurs projets. Dépliez les fiches ; ajoutez des tâches ou des événements. Glissez des mails sur la fiche voulue ou utilisez « Associer la sélection ». Les projets archivés restent consultables via Archives.
- **Filtres** : le bouton ✉ filtre la liste courante. Sur les clients/projets, les mails directement associés et ceux des descendants sont dédoublonnés. Désactivez « Inclure les mails des éléments enfants » pour ne garder que les liens directs. Les deux modes élargis (conversations via références des messages, correspondants externes) se combinent. Les couleurs sont locales et n'ajoutent pas de tags IMAP. Les messages restent dans leurs dossiers initiaux. Un mail associé directement à plusieurs fiches peut prendre la couleur prioritaire selon le tri des tâches.
- **Planning** : ajoutez une réunion, un tournage, un repérage, de la postproduction ou une livraison. Indiquez début/fin, journée entière ou horaires, lieu et notes. Une option est TENTATIVE dans l'agenda ; confirmé est CONFIRMED. « Réalisé » est un état local.
- **Agenda** : choisissez un agenda Thunderbird modifiable. « Ajouter à l'agenda » crée un événement avec identifiant stable. « Associer un événement existant » cherche les événements non récurrents sur 31 jours à partir de la date de début. Les modifications d'un événement lié se font dans l'éditeur natif (y compris les invitations et les rappels), puis sont relues via Actualiser ou lors de la vérification périodique. Aucune invitation n'est envoyée automatiquement. Aucun événement d'agenda n'est supprimé automatiquement. Configurez Google Agenda au préalable dans Thunderbird pour bénéficier de sa synchronisation.
- **Sauvegardes** : la sauvegarde automatique 1.7.0 et l'export incluent désormais `workspace` (clients, projets, événements). Les tâches historiques restent séparées. Les liens vers l'agenda ne constituent pas une sauvegarde de l'agenda lui-même. Les exports antérieurs sans workspace ne suppriment pas les projets existants.

## Suppression et récupération des événements (2.0.1)

- Client : dépliez sa fiche et ouvrez **⚙ Client → Supprimer le client**. Projet : **Supprimer le projet** dans la fiche. Une confirmation indique les conséquences. Les sous-projets et fiches événement sont retirés du module ; les tâches existantes sont conservées et deviennent indépendantes. Les mails et événements des agendas Thunderbird/Google ne sont jamais supprimés.
- Planning : **Supprimer l’événement** retire uniquement sa fiche interne. **Délier de l’agenda** conserve la fiche et ses mails, sans toucher à l’agenda.
- Si un événement a été supprimé dans l’agenda, cliquez sur **Actualiser** (ou attendez la vérification périodique). Un message « Événement introuvable » et le bouton **Réajouter à l’agenda** apparaissent. La recréation vérifie l’ancien lien puis utilise un nouvel identifiant stable. Une erreur réseau ou un agenda hors ligne ne provoque aucune suppression ni recréation automatique.

## Validation

`npm install`, `npm test`, `npm run build`. Tests Node et DOM simulés : tâches historiques, transfert, couleurs, hiérarchie/filtres et agenda simulé. Filtrage même onglet également rejoué avec les fonctions de vue de Thunderbird 162. Le module n'a pas encore été exécuté dans un vrai profil Thunderbird 162 ni synchronisé avec un agenda Google réel : validation utilisateur nécessaire. Les événements récurrents et la collaboration sur les données du module ne sont pas pris en charge dans cette version.

Inspiré du module « tasks and mails » de Gilles Orsini, devenu incompatible. Le code a été réécrit.

# SAMA BUSINESS — Plan de tests hors connexion V1

## Préconditions
- Utiliser un environnement de test isolé, jamais le commerce réel.
- Utiliser un compte et un commerce de test avec un profil propriétaire et un profil caissier.
- Vérifier que le navigateur a chargé la dernière version de la branche test.
- Ne pas appliquer le SQL brouillon à la base de production.

## Cas à exécuter sur navigateur réel

| Cas | Manipulation | Résultat attendu |
|---|---|---|
| Vente hors ligne acceptée | Couper le réseau, enregistrer une vente, rétablir le réseau | Une vente serveur, stock décrémenté une seule fois, file supprimée |
| Réponse perdue | Simuler une réponse perdue après commit serveur | Rejouer le même UUID; aucune vente ni décrémentation en double |
| Refus HTTP 403 | Refuser la vente côté serveur | Vente locale marquée rejected, stock restauré une fois, file blocked |
| Refus HTTP 422 | Envoyer une quantité ou un paiement invalide | Vente rejetée, stock restauré une fois |
| Erreur HTTP 401 | Expirer la session | Opération reste pending; aucun remboursement de stock |
| Erreur HTTP 408/425/429/5xx | Simuler une erreur temporaire | Opération reste pending avec délai; aucun remboursement |
| Deux ventes en attente | Créer deux ventes hors ligne sur le même produit puis en rejeter une | Seule la quantité de la vente rejetée est restaurée |
| Dépense refusée | Créer une dépense hors ligne puis provoquer un refus définitif | Dépense marquée rejected, file conservée blocked |
| File multi-commerce | Se connecter à un autre commerce | Aucune opération de l'autre commerce n'est envoyée |
| Rapports | Rejeter une vente puis recalculer les rapports serveur | La vente rejetée n'existe pas dans les totaux serveur |

## Contrôles techniques
- Confirmer dans IndexedDB l'état de `sales.sync_status`, `expenses.sync_status` et `sync_queue.status`.
- Vérifier que `getHttpStatus` récupère le code HTTP à partir de `error.status`, `error.context.status` ou `error.response.status`.
- Vérifier qu'une opération `blocked` arrête la file et nécessite une intervention.
- Vérifier que le même identifiant et le même payload sont conservés à chaque tentative.
- Vérifier les totaux de caisse et les rapports journaliers/hebdomadaires après chaque scénario.

## Limite actuelle des vérifications
Le code JavaScript a passé un contrôle de syntaxe. Les scénarios ci-dessus nécessitent un navigateur avec IndexedDB et une instance Supabase de test. Ils ne sont pas déclarés réussis tant qu'ils n'ont pas été exécutés et vérifiés. Aucune migration SQL ni aucun déploiement n'est autorisé par ce document.

## Isolation locale entre commerces
- Ouvrir le commerce A et vérifier ses produits, ventes et dépenses.
- Se déconnecter puis ouvrir le commerce B sur le même appareil.
- Vérifier que les lignes marquées A n'apparaissent jamais dans B.
- Vérifier que les opérations en file pour A ne sont jamais envoyées avec la session B.
- Revenir sur A et vérifier que ses données sont toujours présentes.
- Les anciennes lignes sans `business_id` doivent rester conservées mais masquées jusqu'à une récupération contrôlée; ne pas les attribuer automatiquement à B.

## Vérification de l'idempotence
- Enregistrer une vente hors ligne, puis simuler une réponse réseau perdue après validation serveur.
- Rejouer l'opération avec le même UUID et le même payload.
- Vérifier qu'il n'existe qu'une seule vente serveur et qu'une seule décrémentation de stock.
- Réutiliser le même UUID avec un payload différent dans un environnement isolé : le serveur doit refuser le conflit.

## Récupération contrôlée des anciennes données locales
- Préparer dans un navigateur de test des lignes locales sans `business_id`, des lignes du commerce A et des lignes du commerce B.
- Se connecter comme propriétaire du commerce A : le panneau de récupération doit apparaître.
- Se connecter comme gestionnaire ou caissier : le panneau ne doit pas apparaître.
- Télécharger la sauvegarde JSON et vérifier qu'elle contient les données A et orphelines, mais aucune donnée B.
- Modifier une donnée locale après la sauvegarde : la confirmation de récupération doit être refusée et demander une nouvelle sauvegarde.
- Refaire une sauvegarde, confirmer que toutes les lignes orphelines appartiennent à A, puis rattacher.
- Vérifier que les lignes A et orphelines ont `business_id=A), que les lignes B restent inchangées et que les opérations de file non associées à un enregistrement local restent non attribuées.
- Vérifier qu'aucune ligne n'a été supprimée et que les totaux restent cohérents après rechargement.

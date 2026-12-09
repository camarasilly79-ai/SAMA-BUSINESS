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

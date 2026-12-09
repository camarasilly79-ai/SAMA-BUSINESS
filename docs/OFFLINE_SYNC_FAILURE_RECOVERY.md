# SAMA BUSINESS — Récupération des opérations hors connexion

## État vérifié sur la branche `audit/securite-permissions-pin`

Le flux actuel enregistre une vente localement dans une transaction IndexedDB avec :
- la vente dans `sales` avec `sync_status: "pending"` ;
- la diminution optimiste du stock dans `products` ;
- l'opération idempotente dans `sync_queue`.

La synchronisation marque l'opération `blocked` en cas d'erreur HTTP permanente (notamment 403 et les erreurs 4xx hors 401/408/425/429). Elle conserve alors la vente et l'opération dans IndexedDB.

## Risque confirmé

Si le serveur refuse définitivement une vente après son enregistrement local (ex. stock serveur insuffisant, profil non autorisé ou données invalides), le stock local a déjà été diminué. Le code actuel ne restaure pas ce stock et ne marque pas clairement la vente comme rejetée. L'opération bloquée arrête aussi le traitement des opérations suivantes pour préserver l'ordre.

Ce comportement est volontairement signalé comme un défaut à corriger avant activation en production. Ne pas supprimer automatiquement la vente ni la file : il faut conserver une trace exploitable.

## Règle de correction requise

Pour une erreur permanente sur une vente :
1. Exécuter une transaction IndexedDB unique sur `products`, `sales` et `sync_queue`.
2. Vérifier que l'opération est encore `pending` (une opération déjà bloquée ne doit jamais être remboursée deux fois).
3. Restaurer la quantité de la vente au stock local du produit, sans écraser les changements locaux plus récents.
4. Marquer la vente locale `sync_status: "rejected"`, avec un code/message d'erreur sûr et une date de rejet.
5. Marquer l'opération `blocked` et conserver son payload/idempotency key pour audit et intervention.
6. Afficher une alerte claire dans l'interface et exclure les ventes rejetées des totaux, rapports et calculs de caisse.
7. Ne reprendre la file qu'après résolution explicite de l'opération bloquée.

Pour une erreur permanente sur une dépense : marquer la dépense `sync_status: "rejected"` et conserver l'opération bloquée. Aucun ajustement de stock n'est requis.

## Cas particuliers à traiter

- Une réponse réseau perdue après validation serveur est une erreur temporaire : rejouer le même identifiant stable et le même payload. Ne jamais restaurer le stock sur timeout, déconnexion, 5xx ou réponse ambiguë.
- Si le serveur confirme une vente déjà validée, marquer la vente `synced` et supprimer l'opération de la file dans un traitement local cohérent.
- Une vente rejetée ne doit pas être réémise automatiquement avec un nouvel UUID : cela pourrait créer une seconde vente.
- Si plusieurs ventes locales sont en attente sur le même produit, la restauration de la vente rejetée doit ajouter uniquement sa quantité, car les autres diminutions optimistes sont déjà incluses dans le stock local.

## Tests bloquants avant déploiement

1. Vente hors ligne puis synchronisation réussie : une seule vente serveur, stock diminué une seule fois.
2. Vente validée côté serveur mais réponse perdue : répétition du même UUID, aucune seconde vente ni seconde diminution.
3. Vente rejetée pour stock insuffisant : stock local restauré une seule fois, vente marquée rejetée.
4. Deux ventes locales en attente sur le même produit, première rejetée : seule sa quantité est restaurée.
5. Erreur 403 : vente conservée comme rejetée, aucune boucle automatique.
6. Erreur 401/408/425/429/5xx : opération conservée en attente, aucun remboursement optimiste.
7. Dépense rejetée : marquée rejetée et conservée pour intervention.
8. Vérifier que ventes rejetées sont exclues des rapports, bénéfices et calculs de caisse.

## Statut

Cette note décrit un défaut confirmé dans le code consulté et la correction attendue. Elle ne prétend pas que le correctif applicatif ou les tests navigateur ont été exécutés. Aucun changement Supabase, déploiement ou modification de la branche `main` n'est autorisé par cette note.

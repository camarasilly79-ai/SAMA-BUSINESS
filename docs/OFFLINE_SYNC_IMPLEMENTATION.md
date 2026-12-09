# Fonctionnement hors connexion — état et plan d'implémentation

## Objectif

Conserver les opérations locales sans les envoyer sous la session d'un autre commerce, reprendre les synchronisations après une coupure et éviter les doublons financiers.

## Changements de cette étape

- Les opérations ajoutées à `sync_queue` portent désormais le `business_id` actif.
- Une opération ancienne sans `business_id` n'est jamais envoyée : elle bloque la file pour éviter de l'exécuter dans un commerce incorrect.
- Une opération d'un autre commerce est laissée en attente pendant que le commerce courant est synchronisé.
- Les tentatives produits gardent leur identifiant stable (`product_id`) ; create/update/deactivate sont des opérations répétables avec cet identifiant.
- La file conserve `attempts`, `lastError`, `lastAttemptAt`, `nextAttemptAt` et `status`.
- Les erreurs réseau et serveur déclenchent un délai progressif (5 secondes, puis exponentiel, plafonné à 15 minutes).
- Les erreurs HTTP 4xx non temporaires bloquent l'opération et arrêtent la file afin de préserver l'ordre.
- Les opérations en attente protègent leurs enregistrements locaux pendant la fusion avec le cloud.
- Les lectures de produits, ventes et dépenses masquent les enregistrements explicitement rattachés à un autre commerce.
- Au retour du réseau, l'application traite la file puis recharge produits, ventes et dépenses.

## Limites actuelles — à ne pas masquer

### Ventes hors connexion

Le frontend met maintenant les ventes en file locale avec un UUID stable et un décrément de stock optimiste. Le flux serveur idempotent est préparé dans la branche, mais il n'est pas opérationnel de bout en bout tant que la migration SQL n'est pas installée et que le Gateway correspondant n'est pas déployé. Ne pas considérer une vente locale en attente comme confirmée par le serveur.

### Dépenses hors connexion

Le frontend met maintenant les dépenses en file locale avec un UUID stable. Leur confirmation serveur attend également l'installation de la migration idempotente et le déploiement du Gateway correspondant.

### Anciennes données locales

Les enregistrements locaux historiques sans `business_id` restent visibles pour préserver les données existantes. Leur attribution à un commerce n'est pas déductible avec certitude. Une migration locale dédiée devra demander/établir leur rattachement avant toute utilisation multi-commerce stricte.

## Prérequis avant d'activer les ventes et dépenses hors connexion

Créer et tester une migration SQL versionnée qui ajoute deux opérations serveur idempotentes, appelées depuis le Gateway :

1. `gateway_create_sale_idempotent(p_token_hash, p_sale_id, p_product_id, p_quantity, p_payment_method, p_occurred_at)`
   - Vérifier session active, commerce, rôle et employé actif.
   - Insérer la vente avec le `sale_id` fourni par le téléphone.
   - Décrémenter le stock, insérer la ligne de vente et le mouvement de stock dans une seule transaction.
   - Si le même `sale_id` revient, vérifier qu'il correspond exactement à la même opération et retourner l'identifiant sans redécrémenter le stock.
   - Refuser toute réutilisation de l'identifiant avec un contenu différent.

2. `gateway_create_expense_idempotent(p_token_hash, p_expense_id, p_name, p_amount, p_category, p_payment_method, p_occurred_at)`
   - Vérifier session active, commerce et rôle autorisé.
   - Insérer avec l'identifiant fourni par le téléphone.
   - En cas de répétition identique, retourner le même identifiant sans créer une deuxième dépense.
   - Refuser une réutilisation de l'identifiant avec un contenu différent.

Les fonctions doivent rester dans le schéma privé ou être exposées uniquement par des wrappers strictement contrôlés. Aucun changement de privilège global ou de RLS permissif.

## Tests obligatoires avant déploiement

- Créer, modifier et désactiver un produit hors ligne, puis se reconnecter : chaque opération doit être appliquée une seule fois.
- Couper le réseau pendant une requête et vérifier que la file conserve l'opération.
- Répéter la requête après une réponse perdue : aucune duplication, y compris avec deux sessions différentes qui rejouent simultanément le même UUID (verrou transactionnel consulté dans le SQL).
- Réutiliser le même UUID avec un payload différent : le serveur doit refuser l'opération.
- Vérifier qu'une vente existante ne possède qu'une seule ligne de vente cohérente et que le total de la vente correspond à cette ligne.
- Vérifier le comportement après fermeture/réouverture de Safari et redémarrage du téléphone.
- Tester deux commerces sur le même appareil : aucune opération ne doit être envoyée avec la session de l'autre commerce.
- Tester les rôles owner, manager, cashier et viewer.
- Tester stock insuffisant, produit désactivé, session expirée/révoquée et erreurs HTTP 4xx.
- Vérifier que les données locales historiques ne sont ni supprimées ni mélangées.

## État des changements

- Code frontend : branche GitHub uniquement.
- Migration SQL : non créée (Supabase CLI absent de l'environnement de travail).
- Déploiement Supabase : aucun.
- Données de production : aucune modification.
- Tests d'intégration/réseau réels : non exécutés.


## Mise à jour — ventes et dépenses idempotentes (branche audit)

Le code de l'application et le Gateway de la branche utilisent maintenant deux nouvelles actions :
- `create_sale_idempotent` → `gateway_create_sale_idempotent`
- `create_expense_idempotent` → `gateway_create_expense_idempotent`

Chaque vente/dépense reçoit son UUID et son horodatage avant d'être mise en file. Pour une vente, la mise à jour du stock local, l'enregistrement local et l'ajout à `sync_queue` se font dans une seule transaction IndexedDB. Les dépenses suivent la même logique transactionnelle. La synchronisation réutilise exactement le même identifiant et le même payload à chaque tentative. Une répétition identique doit renvoyer l'enregistrement existant; une réutilisation du même UUID avec un contenu différent est refusée.

Le script SQL de travail est actuellement dans `supabase/sql/idempotent_financial_operations.sql`. Il n'est volontairement pas présenté comme une migration exécutable : le binaire Supabase CLI n'est pas installé dans l'environnement et la tentative via npx a expiré. La convention du projet exige de générer le nom du fichier de migration avec `supabase migration new`; aucun nom de migration n'a donc été inventé.

**État et limites**
- Les changements app.js, Gateway et le script SQL sont uniquement sur `audit/securite-permissions-pin`.
- Les nouvelles fonctions SQL n'ont pas été créées dans Supabase; le Gateway n'a pas été déployé.
- Ne pas fusionner ni déployer l'application avant d'avoir converti le SQL en migration, appliqué cette migration sur une base de test, puis déployé le Gateway correspondant.
- Les ventes et dépenses hors connexion sont mises en attente localement, mais ne sont pas encore opérationnelles de bout en bout tant que les deux RPC idempotentes ne sont pas installées.
- Une opération refusée par le serveur pour une raison permanente (profil révoqué, stock insuffisant, payload incohérent) reste bloquée pour éviter des écritures financières automatiques incorrectes. Une erreur 401 reste réessayable après reconnexion.
- **Point restant à corriger avant activation réelle :** une vente refusée définitivement conserve actuellement son enregistrement local et son décrément de stock optimiste. Il faut concevoir et tester une procédure de rapprochement/annulation locale idempotente avant d'activer le flux, afin qu'une vente bloquée ne continue pas à fausser les chiffres du tableau de bord ou le stock affiché.
- Les anciennes entrées de file sans `business_id` restent bloquées pour éviter leur envoi dans le mauvais commerce.


## Revue technique complémentaire — 9 décembre 2026

- Le schéma de production a été consulté en lecture seule pour vérifier les colonnes utilisées par le brouillon SQL. Les types des tables `sales`, `sale_items`, `products`, `stock_movements`, `expenses`, `business_staff` et `business_staff_sessions` correspondent aux colonnes ciblées par le script.
- Le script SQL a été renforcé sur la branche : verrou consultatif transactionnel par UUID de vente/dépense pour sérialiser les répétitions concurrentes, vérification qu'une vente rejouée possède exactement une ligne `sale_items`, et cohérence entre le total de la vente et le total de sa ligne.
- Cette vérification de schéma ne remplace pas les tests d'exécution. Aucun SQL n'a été appliqué à Supabase et aucun Edge Function n'a été déployé.
- Aucun test de concurrence réel n'a été exécuté : la branche Supabase de développement payante n'a pas été créée.

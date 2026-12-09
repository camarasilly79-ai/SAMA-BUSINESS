# Plan de remédiation des privilèges PostgREST

Date : 9 décembre 2026  
Projet : SAMA BUSINESS  
Périmètre : préparation documentaire uniquement — aucune modification SQL de production.

## 1. Résultats vérifiés en base

### Privilèges TRUNCATE présents

| Table | Rôle | Privilège |
|---|---|---|
| cash_registers | authenticated | TRUNCATE |
| daily_reports | authenticated | TRUNCATE |
| report_delivery_settings | anon | TRUNCATE |
| report_delivery_settings | authenticated | TRUNCATE |
| weekly_report_recipients | anon | TRUNCATE |
| weekly_report_recipients | authenticated | TRUNCATE |
| weekly_reports | anon | TRUNCATE |
| weekly_reports | authenticated | TRUNCATE |

RLS ne filtre pas TRUNCATE. Ces autorisations doivent être supprimées après vérification des propriétaires, rôles hérités et éventuels usages administratifs. Elles ne sont pas nécessaires aux parcours normaux de l'application.

### Privilèges DML attribués à authenticated

Les tables suivantes disposent d'au moins un privilège direct parmi INSERT, UPDATE ou DELETE :  
`business_members`, `business_staff`, `businesses`, `categories`, `customers`, `expenses`, `products`, `profiles`, `report_delivery_settings`, `sale_items`, `sales`, `stock_movements`, `subscriptions`, `suppliers`, `sync_operations`, `weekly_report_recipients`.

Les droits exacts par table doivent être conservés depuis l'inventaire SQL exécuté pendant l'audit. Leur présence ne signifie pas que toutes les opérations sont effectivement autorisées : RLS reste applicable aux commandes ordinaires. Mais dans le modèle actuel, RLS fondé sur l'appartenance au commerce ne différencie pas le rôle PIN actif lorsque le JWT du propriétaire reste dans le navigateur.

### Fonctions publiques exécutables

L'inventaire des fonctions du schéma public accessibles à `anon` ou `authenticated` a notamment relevé :

- `create_business(text, text)` — SECURITY DEFINER, exécutable par authenticated.
- `is_business_member(uuid)` — SECURITY DEFINER, exécutable par authenticated.
- `create_sale(...)`, `create_sale_with_id(...)`, `open_cash_register(...)`, `close_cash_register(...)`, `update_product_with_stock(...)` — fonctions SECURITY INVOKER, exécutables par authenticated.
- Fonctions trigger listées dans le résultat d'inventaire : vérifier leurs ACL et leur contexte d'appel avant toute modification.

Les fonctions SECURITY DEFINER doivent être examinées en priorité : confirmer leur validation de `auth.uid()`, leurs contrôles métier, leur `search_path` fixe et l'absence d'accès non autorisé. Ne pas révoquer `create_business` sans prévoir simultanément le parcours d'inscription de remplacement. Ne pas casser `is_business_member` tant que les politiques RLS l'utilisent.

## 2. Ordre de remédiation proposé

### Phase A — réduction du risque sans casser l'application

1. Établir un instantané complet des ACL, politiques RLS, fonctions, triggers, vues et dépendances.
2. Vérifier les privilèges TRUNCATE effectifs via `has_table_privilege`, y compris héritage de rôles et privilèges de PUBLIC.
3. Préparer puis tester la révocation des seuls privilèges TRUNCATE superflus pour `anon` et `authenticated`.
4. Vérifier que les opérations normales de lecture, vente, clôture et rapports continuent à fonctionner.

### Phase B — rendre le Gateway complet

Avant de retirer les droits DML directs, inventorier toutes les fonctionnalités réelles et ajouter au Gateway les actions manquantes : catégories, clients, fournisseurs, mouvements de stock, opérations de synchronisation et toute autre donnée métier réellement utilisée.

Pour chaque action : vérifier le jeton PIN, son expiration/révocation, le commerce associé, le rôle actif, les validations d'entrée, l'idempotence des ventes et la compatibilité hors ligne.

### Phase C — fermer les accès PostgREST métier

Après migration et tests, réduire table par table les privilèges directs de `anon`/`authenticated` et ajuster les politiques RLS. Conserver les lectures minimales nécessaires au bootstrap Auth tant qu'elles ne sont pas remplacées par des actions serveur dédiées.

Ne pas appliquer de `REVOKE ALL` global. Ne pas supprimer les politiques ou fonctions utilisées par l'inscription, les connexions, l'historique ou la synchronisation sans remplacement testé.

## 3. Matrice de validation obligatoire

| Scénario | Résultat attendu |
|---|---|
| Propriétaire | Accès complet dans son commerce |
| Gestionnaire | Actions métier autorisées, paramètres réservés au propriétaire refusés |
| Caissier | Ventes et caisse selon matrice, pas d'accès admin |
| Consultation | Lecture seule |
| Appel REST direct avec JWT propriétaire après PIN caissier | Aucun contournement des permissions métier |
| Jeton PIN expiré/révoqué | Requête refusée |
| Jeton d'un autre commerce | Requête refusée |
| Mode hors ligne puis synchronisation | Aucune perte ni duplication de données |
| Inscription / reconnexion / déconnexion | Parcours conservés |
| Rapports quotidiens et hebdomadaires | Permissions et automatisations conservées |

## 4. Conditions avant toute exécution en production

- Sauvegarde vérifiée et procédure de restauration connue.
- Environnement de préproduction disponible.
- Inventaire complet des dépendances SQL et frontend.
- Tests automatisés des quatre rôles et des appels REST directs.
- Plan de retour arrière table par table.
- Autorisation explicite du propriétaire pour la migration de production.

## 5. État

- Inventaire RLS et privilèges : effectué en lecture seule.
- Privilèges TRUNCATE identifiés : effectué.
- Inventaire des fonctions exécutables : effectué.
- Migration SQL : non créée et non exécutée.
- Changements de production : aucun.
- Tests d'intégration : à effectuer.
- Fusion vers main : aucune.

**Conclusion :** le prochain changement technique ne doit pas être un REVOKE massif. Il faut d'abord compléter le Gateway et prouver que chaque fonctionnalité métier fonctionne avec le jeton de rôle PIN, puis réduire les droits PostgREST de façon progressive et réversible.

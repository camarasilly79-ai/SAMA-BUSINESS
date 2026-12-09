# Audit PostgREST et séparation des rôles — 9 décembre 2026

## Périmètre et méthode

Audit en lecture seule du code de la branche `audit/securite-permissions-pin` et des politiques RLS actuellement présentes dans le projet Supabase de production. Aucune politique, table, donnée ou fonction de production n'a été modifiée.

Les fichiers applicatifs inspectés sont `app.js`, `features.js` et `supabase/functions/sama-data-gateway/index.ts`. Les appels directs PostgREST du frontend ont été recensés par recherche des appels `.from(...)` et `.rpc(...)`.

## Résultat principal : risque de confusion entre compte propriétaire et profil PIN

Le navigateur conserve la session Supabase Auth du compte connecté après le choix du profil PIN. Un employé utilisant le même appareil travaille donc encore avec le JWT Supabase du propriétaire, tandis que le rôle métier est porté par le jeton personnalisé de `SamaStaffSession`.

Les politiques RLS existantes utilisent principalement `is_business_member(business_id)` ou vérifient `business_members.user_id = auth.uid()`. Elles ne connaissent pas le rôle PIN actif ni le jeton personnalisé.

**Conséquence :** lorsqu'un propriétaire est connecté puis qu'un caissier ou gestionnaire sélectionne son profil PIN sur le même appareil, les politiques RLS voient toujours l'identité Auth du propriétaire. Les politiques dites « owner-only » fondées sur `auth.uid()` peuvent donc encore considérer la requête comme une requête du propriétaire. Le Gateway contrôle correctement ses propres actions, mais RLS n'impose pas encore la même séparation de rôles aux appels PostgREST directs.

Ce risque est confirmé par la définition actuelle des politiques RLS et par le fait que le frontend conserve la session Auth lors de l'authentification PIN. Il ne signifie pas que l'interface affiche nécessairement ces actions à l'employé ; il signifie que les protections SQL ne constituent pas encore une barrière indépendante contre un appel API direct.

## Appels directs PostgREST encore présents dans le frontend

| Fichier / fonction | Appel | Évaluation |
|---|---|---|
| `app.js / finishOnboarding` | RPC `create_business` | Nécessaire à l'inscription du propriétaire ; conserver avec validation serveur stricte. |
| `app.js / loadUserBusiness` | SELECT `business_members` | Nécessaire pour retrouver le commerce après connexion Auth, avant sélection du profil PIN. |
| `app.js / loadUserBusiness` | SELECT `businesses` | Lecture du nom du commerce avant sélection du profil PIN. |
| `app.js / loadSubscription` | SELECT `subscriptions` | Lecture du plan et de l'état d'abonnement ; accès en lecture seulement. |
| `app.js / login, init, SamaStaff` | Supabase Auth | Authentification du propriétaire, restauration de session et appels à la fonction de gestion des profils ; à conserver. |
| `app.js / features.js` | Edge Functions `send-cash-report`, `generate-weekly-report`, `manage-business-staff` | Les appels de rapports ajoutent le jeton `x-sama-session` dans la branche ; la fonction doit aussi valider le JWT Auth et le jeton métier. |
| `app.js / window.SamaGateway` | Edge Function Gateway | Accès métier centralisé avec jeton de session PIN ; cible recommandée pour les opérations métier. |

Aucun appel frontend `.from(...)` supplémentaire n'a été trouvé dans `features.js` au moment de cet audit.

## Tables et politiques RLS à traiter avant de considérer les rôles comme isolés

Les politiques ci-dessous reposent sur l'appartenance au commerce et ne distinguent pas les rôles PIN :

- `products`, `categories`, `sales`, `sale_items`, `expenses`, `stock_movements`, `customers`, `suppliers`, `sync_operations` : politiques de gestion par membre.
- `cash_registers`, `daily_reports`, `weekly_reports`, `report_delivery_settings`, `weekly_report_recipients` : plusieurs lectures accordées à tout membre.
- `businesses` et `subscriptions` : lecture par membre.
- `business_members` : lecture de ses propres adhésions ou des adhésions du commerce.
- `business_staff` et les politiques owner-only des paramètres/destinataires : contrôles fondés sur l'identité Auth du propriétaire, donc insuffisants pour différencier un profil PIN utilisé sous la même session Auth.

Les tables `business_owner_pin_credentials`, `business_staff_pin_credentials` et `business_staff_sessions` ont RLS activé et aucune politique pour le rôle `authenticated` dans l'inspection effectuée. Elles ne doivent pas recevoir de politiques larges : l'accès privilégié doit rester dans les fonctions serveur.

## Priorités recommandées

1. **Ne pas désactiver ni remplacer les politiques actuelles à l'aveugle.** Cela pourrait bloquer l'inscription, la reconnexion, la synchronisation ou les données historiques.
2. Terminer l'inventaire des opérations métier et les faire passer par le Gateway, avec une liste blanche par rôle et validation du jeton PIN côté serveur.
3. Concevoir une migration RLS coordonnée pour retirer progressivement les accès directs aux tables métier, après confirmation que toutes les fonctions nécessaires passent par le Gateway et que les parcours hors ligne/synchronisation restent opérationnels.
4. Garder des politiques minimales pour les parcours Auth/onboarding, notamment la lecture nécessaire à `loadUserBusiness` et `loadSubscription`, ou les remplacer par des actions serveur de pré-sélection explicitement limitées.
5. Tester les quatre rôles (owner, manager, cashier, viewer), les appels REST directs, les jetons expirés/révoqués, plusieurs commerces, l'inscription et la reconnexion avant tout déploiement.
6. Faire une sauvegarde et préparer une procédure de retour arrière avant toute modification RLS en production.

## État de vérification

- Inspection statique du code de la branche : effectuée.
- Lecture des politiques RLS de production : effectuée.
- Lecture des privilèges SQL `authenticated` et état RLS : effectuée.
- Tests runtime / intégration des quatre rôles : non effectués.
- Modifications de production : aucune.
- Fusion vers `main` : aucune.

**Conclusion :** le Gateway est une étape importante, mais la séparation de rôle n'est pas encore garantie au niveau de PostgREST tant que le JWT du propriétaire reste actif et que les politiques RLS actuelles fondées sur l'appartenance ou `auth.uid()` restent en place.


## Vérification complémentaire des privilèges SQL — constat critique

Une lecture de `information_schema.role_table_grants` confirme que le rôle PostgreSQL `authenticated` possède encore des privilèges directs `INSERT`, `UPDATE` et `DELETE` sur plusieurs tables métier, notamment `products`, `sales`, `sale_items`, `expenses`, `categories`, `customers`, `suppliers`, `stock_movements` et `sync_operations`. Les politiques RLS de ces tables autorisent généralement toute personne reconnue comme membre du commerce via `is_business_member(...)`.

Cela ne crée pas, à lui seul, un accès inter-commerce : la portée par commerce reste dans les politiques. En revanche, avec le JWT Auth du propriétaire toujours présent dans le navigateur, un utilisateur utilisant un profil PIN peut potentiellement appeler directement PostgREST avec cette identité et contourner les listes blanches du Gateway.

### Privilèges TRUNCATE inattendus

La même inspection a relevé des privilèges `TRUNCATE` accordés à `authenticated` sur certaines tables (`cash_registers`, `daily_reports`, `report_delivery_settings`, `weekly_report_recipients`, `weekly_reports`) et à `anon` sur `report_delivery_settings`, `weekly_report_recipients` et `weekly_reports`.

RLS ne protège pas contre `TRUNCATE`. Même si l'API PostgREST standard n'expose pas une opération de troncature ordinaire, ces privilèges ne sont pas justifiés pour les rôles applicatifs et doivent être retirés dans une migration contrôlée. Aucun privilège n'a été modifié pendant cet audit.

## Plan de durcissement proposé — à préparer avant toute mise en production

1. **Retirer les privilèges `TRUNCATE`** à `anon` et `authenticated` sur toutes les tables exposées où ils existent. Vérifier également les privilèges hérités et les privilèges par défaut.
2. **Basculer les opérations métier sur le Gateway** : lecture/écriture des produits, ventes, lignes de vente, dépenses, caisse, rapports, catégories, clients, fournisseurs et mouvements de stock. Le Gateway doit être le seul chemin utilisé par les profils PIN pour ces données.
3. **Réduire ensuite les privilèges PostgREST directs** sur ces tables. Ne pas appliquer un `REVOKE ALL` global sans matrice table/action et tests : certaines fonctions d'inscription, d'initialisation ou d'autres écrans peuvent encore dépendre de lectures directes.
4. **Conserver temporairement le minimum nécessaire au bootstrap Auth** : `business_members` (adhésions du compte), `businesses` (nom du commerce) et `subscriptions` (état du plan), ou remplacer ces lectures par une action serveur dédiée. Ces lectures doivent être strictement limitées au commerce du compte Auth.
5. **Examiner séparément les données sensibles** : `business_staff`, paramètres de rapports, destinataires, rapports archivés et données de caisse. Les actions de modification doivent rester côté serveur avec validation du rôle PIN.
6. Préparer une migration réversible et la tester sur un environnement de préproduction avec quatre profils, appels REST directs, inscription, connexion, déconnexion, reconnexion, fonctionnement hors ligne et synchronisation.

**Ordre de priorité :** (P0) privilèges `TRUNCATE` superflus ; (P1) accès directs DML aux tables métier ; (P2) lectures directes trop larges et données de bootstrap.

Ce plan est une proposition d'ingénierie, pas une migration prête à appliquer telle quelle. Il faut encore vérifier les dépendances SQL, les autres écrans et les parcours hors ligne avant de rédiger le script final.

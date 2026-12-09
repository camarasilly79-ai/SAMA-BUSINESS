# SAMA BUSINESS — revue de sécurité
Date : 2026-12-09
Branche : audit/securite-permissions-pin
Périmètre : application web (app.js, features.js, styles.css) et projet Supabase connecté.
Statut : revue en lecture seule ; aucune donnée ni configuration de production modifiée.

## Constats vérifiés

### 1. Tables sensibles correctement fermées aux rôles client
Les tables suivantes ont RLS activé et aucune politique :
- public.business_owner_pin_credentials
- public.business_staff_pin_credentials
- public.business_staff_sessions
- app_private.subscription_promotion_claims

Les privilèges SQL vérifiés ne donnent pas SELECT/INSERT/UPDATE/DELETE à authenticated ou anon sur les trois tables publiques PIN/session. L'absence de politiques est donc intentionnelle et constitue une protection, pas une faille à corriger en ajoutant des politiques ouvertes.

### 2. Autorisations directes trop larges pour les membres
Les politiques actuelles de products, sales, sale_items, expenses, stock_movements, categories, customers et suppliers reposent principalement sur is_business_member(business_id). Cette fonction vérifie l'appartenance au commerce, pas le rôle métier.
Les privilèges SQL authenticated permettent aussi les opérations CRUD sur plusieurs de ces tables.
À examiner avec le modèle de session employé : les profils manager/cashier/viewer partagent le JWT Supabase du propriétaire dans le navigateur, alors que les opérations sensibles devraient passer exclusivement par les RPC Gateway qui valident le jeton de session métier.

### 3. Fonctions SECURITY DEFINER
- public.create_business(text,text) : appelée pendant l'inscription. Elle vérifie auth.uid(), valide le nom du commerce, puis crée le profil, le commerce, le propriétaire et l'essai. Le search_path est vide. L'exécution authenticated est actuellement nécessaire au flux d'inscription ; ne pas la révoquer sans migrer le client.
- public.is_business_member(uuid) : utilisée par les politiques RLS. Elle est SECURITY DEFINER et exécutable par authenticated. Son exécution doit être conservée ou remplacée de façon coordonnée avec les politiques RLS.
Les deux avertissements Supabase demandent une revue des fonctions SECURITY DEFINER ; ils ne prouvent pas à eux seuls une vulnérabilité.

### 4. Protection des mots de passe compromis
L'option Supabase Auth « Leaked Password Protection » est désactivée. À activer dans le tableau de bord après vérification des exigences de mot de passe et des impacts utilisateur.

### 5. Fonctionnement hors connexion et isolation locale
L'application utilise une seule base IndexedDB nommée sama_business_v1 et des magasins products, sales, expenses et sync_queue avec des clés id. Les données locales ne sont pas isolées par commerce au niveau du schéma IndexedDB observé. Avant toute migration, il faut inventorier les champs business_id réellement enregistrés dans chaque magasin et prévoir une migration non destructive ; ne pas changer le nom de base ou les clés sans migration et tests de récupération.
La file sync_queue doit également être vérifiée pour s'assurer que chaque opération conserve le business_id d'origine et ne soit jamais rejouée dans le contexte d'un autre commerce.

### 6. Flux PIN
Le parcours actuel présente le choix du profil après la connexion email/mot de passe. authenticateSelectedProfile déclenche ensuite la vérification ou la création du PIN pour owner/manager/cashier, tandis que viewer ouvre une session sans PIN. Cela correspond au parcours attendu dans le code inspecté. ensureOwnerSession contient encore un ancien parcours prompt PIN ; vérifier ses appels et le retirer seulement s'il est réellement inutilisé.

## Plan de correction recommandé

1. Cartographier toutes les lectures/écritures directes Supabase du navigateur et les comparer aux actions Gateway.
2. Faire passer les opérations métier des profils employés par le Gateway ; empêcher les appels PostgREST directs avec le JWT propriétaire quand un profil employé est actif.
3. Établir une matrice d'autorisations serveur owner / manager / cashier / viewer pour chaque action.
4. Concevoir une migration IndexedDB non destructive avec business_id obligatoire sur les nouvelles lignes et traitement prudent des anciennes lignes non attribuables.
5. Ajouter business_id et contrôle de cohérence à chaque entrée sync_queue ; ne jamais rejouer une opération si son commerce ne correspond pas à la session d'origine.
6. Tester les parcours PIN, révocation, expiration, changement de rôle et utilisation multi-commerce.
7. Activer la protection des mots de passe compromis dans Supabase Auth.
8. Ne déployer les migrations Supabase qu'après validation en environnement de test et sauvegarde vérifiée.

## Précautions
- Ne pas ajouter de politiques RLS aux tables PIN/session pour faire disparaître l'avertissement du linter.
- Ne pas révoquer create_business ou is_business_member avant une migration coordonnée.
- Ne pas modifier les données existantes, les ventes, les comptes ou les historiques pendant la première étape.
- La branche est isolée de main ; aucune modification de production n'a été appliquée.

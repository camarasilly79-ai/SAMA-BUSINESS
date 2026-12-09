# Authentification des fonctions de rapports

## État de cette branche

Les deux fonctions conservent `verify_jwt=true`. Chaque appel doit donc présenter :
- le JWT Supabase de l'utilisateur dans `Authorization` (géré par `supabase-js`) ;
- le jeton de session PIN métier dans `x-sama-session`.

Le jeton métier est haché en SHA-256 côté serveur puis comparé à `business_staff_sessions.token_hash`. Les sessions révoquées ou expirées sont refusées. Aucun jeton brut n'est journalisé.

## send-cash-report

- Le propriétaire, le manager ou le caissier qui a réellement clôturé la caisse peuvent transmettre son rapport.
- Le rôle doit être `owner`, `manager` ou `cashier`; le profil employé doit toujours être actif et son rôle doit correspondre à la session.
- `owner_user_id` doit correspondre à l'utilisateur du JWT.
- Le propriétaire doit toujours être membre actif du commerce lorsqu'il agit avec le rôle `owner`.
- Le rapport et la caisse clôturée doivent appartenir au `business_id` de la session.
- Le propriétaire actif peut transmettre le rapport de son commerce.
- Un manager ou caissier ne peut transmettre que le rapport de la caisse qu'il a lui-même clôturée.
- Les paramètres d'envoi restent modifiables uniquement par le propriétaire ; le fournisseur Resend et le marquage d'état restent inchangés.

## generate-weekly-report

- Les profils `owner`, `manager` et `cashier` peuvent déclencher l'automatisation.
- Le profil employé doit être encore actif et son rôle doit toujours correspondre à la session.
- La caisse du dimanche doit être clôturée.
- Le propriétaire actif peut générer un rapport pour une caisse du dimanche clôturée.
- Un manager ou caissier ne peut déclencher l'automatisation que pour la caisse qu'il a lui-même clôturée.
- Le profil `viewer` est refusé.
- L'archivage, les destinataires, le contenu et l'envoi hebdomadaire ne sont pas modifiés.

## Vérifications statiques effectuées

- Présence du contrôle `x-sama-session` dans les deux fonctions.
- Validation SHA-256 et lecture de `business_staff_sessions`.
- Liaison du rapport quotidien/hebdomadaire au commerce de la session.
- Conservation du contrôle JWT plateforme ; aucun réglage `verify_jwt=false`.
- Les appels frontend transmettent le jeton métier sans remplacer le JWT Supabase.

## Tests à effectuer avant tout déploiement

1. Propriétaire actif : envoi du rapport journalier autorisé.
2. Caissier/manager avec JWT propriétaire mais session métier active : envoi journalier refusé (403).
3. Session PIN expirée ou révoquée : les deux fonctions refusent (401).
4. Caissier clôturant la caisse du dimanche : rapport hebdomadaire archivé/généré.
5. Caissier tentant de générer le rapport d'une caisse clôturée par un autre profil : refus (403).
6. Viewer : génération hebdomadaire refusée (403).
7. JWT Supabase absent/invalide : rejet plateforme attendu, car `verify_jwt=true`.

Aucun déploiement Supabase, changement RLS, changement SQL, merge vers `main` ou modification des données de production n'a été effectué.

# Revue des accès directs — 9 décembre 2026

Branche : `audit/securite-permissions-pin`

## Modifications réalisées dans cette étape

- `features.js` : `checkBusinessOwner()` n'effectue plus une lecture directe de `business_members` avec le JWT Supabase du propriétaire. Le contrôle utilise désormais le rôle de la session métier active via `SamaStaffSession.hasRole("owner")`.
- Les lectures des rapports hebdomadaires, la gestion des destinataires et la lecture des paramètres de transmission passent par `sama-data-gateway` (voir les modifications précédentes).

## Accès directs conservés volontairement

Ces accès interviennent avant l'ouverture d'une session métier ou font partie du cycle d'authentification :

| Emplacement | Accès | Motif |
|---|---|---|
| `app.js` inscription | `auth.signUp` | Création du compte |
| `app.js` connexion | `auth.signInWithPassword` | Authentification email/mot de passe |
| `app.js` onboarding | RPC `create_business` | Création initiale du commerce |
| `app.js` chargement du compte | Lecture `business_members` et `businesses` | Identifier le commerce avant le choix du profil |
| `app.js` abonnement | Lecture `subscriptions` | Afficher le plan avant l'ouverture de la session métier |
| `app.js` récupération de session | `auth.getSession` | Restaurer la session Auth |
| `app.js` déconnexion | `auth.signOut` | Fermer la session Auth |

Ces chemins devront être réévalués avec les politiques RLS, mais ne doivent pas être supprimés sans remplacer le flux de connexion et d'inscription.

## Fonctions Edge à traiter avant toute modification RLS

### `send-cash-report` — version déployée 7

- La fonction vérifie un JWT Supabase valide puis vérifie que son utilisateur est propriétaire du commerce du rapport.
- Elle ne vérifie pas la session métier personnalisée (jeton haché, expiration, révocation, rôle actif).
- Dans un contexte où un appareil conserve la session Auth du propriétaire alors qu'un employé utilise un profil métier, le contrôle basé uniquement sur le JWT ne prouve pas que l'utilisateur actif dans l'application est le propriétaire.
- Le frontend appelle cette fonction directement depuis `app.js` et `features.js`.

**Action requise :** concevoir une authentification de cette fonction fondée sur la session métier personnalisée, ou déplacer l'envoi derrière une action Gateway owner-only. Ne pas considérer un simple contrôle JavaScript comme une protection serveur.

### `generate-weekly-report` — version déployée 2

- La fonction vérifie que le JWT correspond à un membre du commerce, mais ne vérifie pas que son rôle est `owner`.
- Elle utilise ensuite le service role pour lire et archiver les données hebdomadaires et envoyer le rapport.
- Le déclenchement est lié à la clôture du dimanche ; le modifier en owner-only sans revoir le déclenchement pourrait empêcher la génération automatique lorsqu'un caissier clôture la caisse.

**Action requise :** concevoir un déclenchement serveur fiable et vérifier la session métier/autorisation avant de générer le rapport. Préserver l'automatisation du dimanche.

## Hors périmètre de cette branche

- Aucune politique RLS ou permission PostgreSQL n'a été modifiée.
- Aucune fonction Edge n'a été déployée.
- Aucune donnée de production n'a été modifiée.
- Aucun changement n'a été fusionné dans `main`.

## Tests restant à effectuer

- Exécuter une vérification TypeScript/Deno et des tests d'intégration du Gateway.
- Tester chaque action avec owner, manager, cashier et viewer.
- Tester les jetons expirés/révoqués et les appels directs aux fonctions Edge.
- Vérifier les parcours inscription, connexion, choix du profil, abonnement, caisse, rapports quotidiens et rapports hebdomadaires.

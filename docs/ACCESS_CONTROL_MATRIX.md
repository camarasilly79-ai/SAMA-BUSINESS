# Matrice d'accès — Gateway SAMA BUSINESS

Cette matrice est appliquée dans `supabase/functions/sama-data-gateway/index.ts`.

| Action | Propriétaire | Gestionnaire | Caissier | Consultation |
|---|---:|---:|---:|---:|
| Lire produits / catégories | Oui | Oui | Oui | Oui |
| Créer / modifier / désactiver produits | Oui | Oui | Non | Non |
| Lire ventes | Oui | Oui | Oui | Oui |
| Créer une vente | Oui | Oui | Oui | Non |
| Lire dépenses | Oui | Oui | Non | Oui |
| Créer une dépense | Oui | Oui | Non | Non |
| Lire caisse / rapports journaliers | Oui | Oui | Caisse seulement | Oui |
| Ouvrir / clôturer caisse | Oui | Oui | Oui | Non |
| Lire les rapports hebdomadaires | Oui | Oui | Non | Oui |
| Gérer les destinataires hebdomadaires | Oui | Non | Non | Non |
| Paramètres d'envoi des rapports | Oui | Non | Non | Non |

## Règles de sécurité
- Liste blanche explicite par rôle ; tout rôle inconnu est refusé.
- Le profil consultation est strictement en lecture seule.
- Le caissier ne peut ni lire ni créer des dépenses.
- Les paramètres de transmission et la gestion des destinataires hebdomadaires restent réservés au propriétaire.
- Les lectures et modifications des rapports hebdomadaires passent désormais par le Gateway ; le profil consultation peut uniquement lire les rapports.
- Le Gateway continue d'authentifier le jeton de session métier haché et de vérifier son expiration/révocation et le rôle actif côté serveur.

## Limites de cette étape
- Cette correction ne change pas les politiques RLS ni les privilèges Postgres.
- Elle ne modifie pas la fonction déployée sur Supabase : le fichier est ajouté uniquement à la branche GitHub.
- Avant déploiement, exécuter des tests d'intégration avec les quatre rôles, y compris des tentatives d'appels directs et des sessions révoquées.

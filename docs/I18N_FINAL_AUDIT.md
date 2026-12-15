# V109.9 — Audit de validation trilingue
## Portée
Matrice synthétique 3 forfaits × 3 langues, quatre rôles, contrôles de caisse, rapports périodiques, expiration et cache. Les tests existants couvrent les ventes, synchronisation, autorisations, rapports et assistant avec données fictives. Aucun paiement ni écriture sur un commerce réel.
## Critères avant mise en production
- CI verte pour le commit exact.
- Vérifier séparément le déploiement Pages.
## Validation terrain encore requise
Pour chaque forfait et chaque langue : connexion et sélection de profil, vente autorisée, produit et stock, dépenses, ouverture/clôture, rapport PDF, changement de langue, passage hors ligne puis reconnexion, contrôle des doublons et des permissions. Tester iPhone Safari et Android. Utiliser une boutique de test.
Faire relire le wolof par des commerçants locuteurs natifs. Les tests synthétiques ne prouvent ni une couverture exhaustive des textes ni une absence de régression sur téléphone.

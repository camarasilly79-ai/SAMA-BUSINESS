# SAMA BUSINESS · Audit V112.5

Le 16 décembre 2026, les contrôles ont été réalisés avec des profils fictifs, sur le code de la passerelle déployée et sur les fonctions de l’interface. Aucune vente en production ni modification de forfait.

| Fonction | Starter | Business | Premium |
|---|---|---|---|
| Vente simple, retour et caisse | Propriétaire et gestionnaire | Idem et caissier | Idem et caissier |
| Panier multiproduit | Non | Propriétaire, gestionnaire, caissier | Propriétaire, gestionnaire, caissier |
| Produits en écriture et saisie de dépenses | Propriétaire et gestionnaire | Idem | Idem |
| Rapport journalier | Propriétaire et gestionnaire | Les quatre profils | Les quatre profils |
| Rapport hebdomadaire | Propriétaire et gestionnaire | Idem | Idem |
| Rapports mensuels et trimestriels | Non | Propriétaire et gestionnaire | Propriétaire et gestionnaire |
| Rapports semestriels et annuels | Non | Non | Propriétaire et gestionnaire |
| Achats avancés et statistiques | Non | Propriétaire et gestionnaire | Propriétaire et gestionnaire |
| Paramètres d’envoi | Propriétaire | Propriétaire | Propriétaire |
| Activité de l’équipe | Non | Propriétaire | Propriétaire |
| Changement, consolidation et transferts entre boutiques | Non | Non | Propriétaire avec plusieurs boutiques éligibles |

Le profil consultation reste en lecture seule. Starter exclut les profils caissier et consultation. Les rapports historiques peuvent rester consultables après échéance. Les règles de clôture d’une caisse déjà ouverte restent distinctes des nouvelles ventes.

## Vérification reproductible

Depuis la racine avec Node 24, exécuter `node tests/access-matrix.cjs`. Le test évalue les gardes de la passerelle pour 13 actions, trois forfaits et cinq rôles dont un inconnu. Il vérifie aussi les fonctions locales de visibilité, les promotions et l’annulation d’une vente simple en cours lors d’une perte de droits. Les opérations de stockage sont simulées.

## Avant généralisation

Sur une boutique de démonstration, confirmer les droits avec des sessions réelles par profil, en ligne et en mode avion. Vérifier le changement de forfait, la visibilité des rapports après changement de profil, le panier en cours et l’isolation des boutiques. Contrôler le solde et le stock après reconnexion. Les contrôles locaux ne valident pas les réponses SQL ni le rendu mobile. Paiement réel et WhatsApp exclus.

# SAMA BUSINESS · Contrôle du 16 décembre 2026

## Décision

Poursuivre le pilote. Avant une ouverture générale, vérifier les parcours ci-dessous sur appareils réels. Paiement réel et WhatsApp hors périmètre.

## Résultats

- Six clôtures en sept jours, six avec rapport. Aucune boutique avec deux caisses ouvertes au contrôle.
- Les 35 ventes des sept derniers jours précèdent le nouveau rattachement automatique. 34 correspondent à une seule caisse par boutique et horaire. Une vente reste à rapprocher. Conserver les écritures et contrôler le justificatif avec le propriétaire. Le déclencheur de rattachement est actif.
- Six rapports journaliers marqués envoyés en sept jours. Pour la semaine terminée le 13 décembre, un envoi et un ancien refus Resend 403 en mode test. Vérifier la réception à la prochaine clôture hebdomadaire. Aucun renvoi effectué.
- Filtrage par ligne activé sur les 34 tables publiques. Cela ne valide pas chaque permission.
- Aucun échec enregistré sur 1 059 exécutions planifiées en 24 heures. Ce compteur ne confirme pas la livraison des messages.

## Recette à effectuer avec une boutique de démonstration

1. Sur iPhone installé et Android, ouvrir chaque profil autorisé en ligne. Vérifier le délai du PIN. Passer en mode avion, fermer puis rouvrir. Contrôler le refus d’un PIN incorrect et la reprise avec le bon PIN.
2. Ouvrir avant minuit avec 10 000 FCFA, vendre pour 2 000 en espèces puis 1 000 à crédit après minuit, dépenser 500 en espèces. Vérifier 11 500 en caisse et 1 000 de créance. Reconnecter deux fois. Vérifier les stocks, un seul exemplaire de chaque vente et un rapport unique à la clôture.
3. Sur Starter vérifier le refus du profil caissier, sur Business la vente sans modification du catalogue, sur Premium l’isolation entre deux boutiques. Tester les refus côté serveur.
4. En français, wolof et anglais, vérifier sur petit écran la recherche et l’encaissement sans défilement, puis le reçu et le relevé de crédit PDF.
5. Relever appareil, profil, résultat et écart. Suspendre la généralisation en cas de perte, doublon, accès indu ou écart de caisse.

## Tests reproductibles

Depuis la racine avec Node 24

```sh
for suite in report-exports profile-privacy sync-safety credit-cash overnight-cash airplane-owner network-recovery offline-restart delivery; do
  node "tests/$suite.cjs" || exit 1
done
```

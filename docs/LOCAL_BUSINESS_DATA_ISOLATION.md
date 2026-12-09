# Isolation locale des données par commerce

## Règle
Les magasins IndexedDB `products`, `sales` et `expenses` ne doivent exposer que les lignes dont `business_id` correspond exactement au commerce actif.

## Correction sur la branche d'audit
- Le filtre local exige maintenant une correspondance exacte du `business_id`.
- Une ligne appartenant à un autre commerce est exclue.
- Une ligne historique sans `business_id` est également exclue de l'affichage et des calculs.
- Aucune ligne n'est supprimée ni modifiée par ce filtre.
- Les opérations de synchronisation restent filtrées par `business_id` avant tout appel Gateway.

## Attention aux anciennes données
Des enregistrements locaux créés par d'anciennes versions peuvent ne pas contenir `business_id`. Ils restent dans IndexedDB mais deviennent invisibles à l'application après cette correction. Il faudra prévoir une procédure de récupération contrôlée, avec vérification du commerce par le propriétaire, avant tout rattachement. Ne jamais attribuer automatiquement ces lignes au commerce actuellement connecté : le téléphone peut être utilisé pour plusieurs commerces.

## Validation
Les tests unitaires couvrent :
- même commerce : visible ;
- commerce différent : invisible ;
- commerce absent ou non défini : invisible ;
- le filtre strict est effectivement utilisé dans `all()`.

Ces tests valident la règle de filtrage, mais ne remplacent pas un test d'intégration navigateur sur IndexedDB.

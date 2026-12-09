# Isolation locale des données par commerce

## Règle
Les magasins IndexedDB `products`, `sales` et `expenses` ne doivent exposer que les lignes dont `business_id` correspond exactement au commerce actif.

## Correction sur la branche d'audit
- Le filtre local exige maintenant une correspondance exacte du `business_id`.
- Une ligne appartenant à un autre commerce est exclue.
- Une ligne historique sans `business_id` est également exclue de l'affichage et des calculs.
- Aucune ligne n'est supprimée ni modifiée par ce filtre.
- Les opérations de synchronisation restent filtrées par `business_id` avant tout appel Gateway.

## Récupération des anciennes données
Un panneau apparaît sur l'accueil uniquement pour le profil propriétaire lorsqu'il détecte des lignes sans `business_id`.

Procédure :
1. Lire le nombre de produits, ventes et dépenses historiques non attribués.
2. Télécharger la sauvegarde JSON locale. Elle contient les données du commerce actif et les lignes orphelines associées, mais exclut les enregistrements déjà attribués à d'autres commerces.
3. Confirmer explicitement que toutes les lignes orphelines affichées appartiennent au commerce actif.
4. Le rattachement se fait dans une transaction IndexedDB atomique.
5. Les opérations de file d'attente ne sont rattachées que si leur identifiant référence un produit, une vente ou une dépense locale du commerce actif ou une ligne orpheline confirmée.

Protections :
- Le profil doit être `owner`.
- Une sauvegarde doit être téléchargée avant le rattachement.
- La transaction est annulée si le commerce actif change.
- La transaction est annulée si le contenu local a changé depuis la sauvegarde : il faut alors refaire une sauvegarde.
- Les lignes déjà attribuées à un autre commerce ne sont jamais modifiées ni incluses dans la sauvegarde.
- Les opérations sans enregistrement local correspondant restent non attribuées et ne sont pas envoyées au serveur.
- Aucune donnée n'est supprimée.

## Validation
Les tests unitaires couvrent :
- même commerce : visible ;
- commerce différent : invisible ;
- commerce absent ou non défini : invisible ;
- sauvegarde excluant les données d'autres commerces ;
- sauvegarde obligatoire et contrôle de son empreinte avant transaction ;
- rattachement des seules opérations de file liées à un enregistrement local.

Ces tests ne remplacent pas le test navigateur réel avec IndexedDB sur l'application.

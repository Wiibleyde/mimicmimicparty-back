# 0014 - Boutique de packs gratuite, sans paiement

- Statut : accepté
- Date : 2026-12-19
- Ticket : SCRUM-234 (décision SCRUM-280)

## Contexte

`Pack.accessType` distingue les packs `FREE` des packs `SHOP`, et un pack `SHOP` est refusé en partie (`PACK_LOCKED`) tant qu'on ne sait pas si l'hôte l'a obtenu. Il faut une boutique (SCRUM-279 pour le back, SCRUM-281 pour le front). Le projet est un projet de formation : un vrai paiement imposerait un prestataire, des obligations légales et des données bancaires, sans valeur pour le sujet.

## Décision

- Aucun paiement réel ni monnaie virtuelle. Un pack `SHOP` s'obtient gratuitement, avec un compte.
- Une seule table, `PackOwnership` (pack, compte, date), avec une clé primaire composite : obtenir deux fois, ou deux requêtes simultanées, ne crée qu'une ligne (`INSERT ... ON CONFLICT DO NOTHING`).
- Pas de champ prix, pas de table `shop_items`, pas d'abstraction de moyen de paiement.
- Le pack reste un `Pack` avec `accessType = SHOP` : la boutique est une vue sur les packs officiels publiés.

## Alternatives écartées

- **Paiement réel (Stripe ou autre)** : coût de mise en place et de conformité disproportionné.
- **Monnaie virtuelle gagnée en jouant** : demande un modèle d'économie (gains, équilibrage, anti-abus) que personne n'a demandé.
- **Table `shop_items` avec un prix** : prépare un futur paiement qui n'est pas prévu ; à ajouter le jour où il le sera.

## Conséquences

- L'hôte d'une partie doit avoir un compte pour jouer un pack `SHOP` : sans compte, `PACK_LOCKED`.
- Un pack dépublié disparaît de la boutique et n'est plus jouable, même par ceux qui l'avaient obtenu. Leur possession est gardée : republier le rend à nouveau jouable.
- Ajouter un paiement plus tard demandera un champ prix et un état de transaction ; la possession actuelle deviendrait le résultat d'un achat réussi.

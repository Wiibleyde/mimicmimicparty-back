# Boutique de packs (SCRUM-234)

Un pack officiel de type `SHOP` s'obtient gratuitement avec un compte, sans paiement ni monnaie (voir [ADR 0014](../adr/0014-boutique-gratuite-sans-paiement.md)).

## Code

`src/modules/packs/` : `shop-repository.ts` (Prisma), `shop-service.ts`, `shop-routes.ts`, `shop-route-definitions.ts` et `shop-schemas.ts` (OpenAPI). La possession est la table `PackOwnership` (`packId`, `userId`, `createdAt`, clé primaire `(packId, userId)`), supprimée en cascade avec le pack ou le compte.

## Routes

| Route                      | Compte     | Rôle                                                                                                                                                                                               |
| -------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /shop/packs`          | facultatif | Packs `SHOP` officiels publiés, par nom : `id`, `name`, `soundCount` (sons actifs), `coverUrl`, `previewUrl` (MP3 du premier son actif), `owned` (toujours `false` sans session)                   |
| `POST /me/shop/packs/{id}` | exigé      | Obtient le pack. Idempotent : répond `200` avec le pack, qu'il soit nouveau ou déjà obtenu. `404 PACK_NOT_FOUND` si le pack n'existe pas, n'est pas publié, n'est pas `SHOP` ou n'est pas officiel |
| `GET /me/shop/packs`       | exigé      | Packs `SHOP` publiés que le compte a obtenus                                                                                                                                                       |

Limite de débit : 60 requêtes par minute, par IP sur `/shop/*` et par compte sur `/me/shop/*` (`limits.shopRate`).

## Obtention

`INSERT ... ON CONFLICT DO NOTHING` (`createMany` avec `skipDuplicates`) : deux requêtes simultanées du même compte ne créent qu'une ligne et répondent toutes deux `200`.

## En partie

`soundPool.resolve` accepte un pack `SHOP` si l'hôte (`userId` de la salle) a une possession, sinon `PACK_LOCKED`. Un hôte sans compte reçoit `PACK_LOCKED`. Un pack dépublié reste `PACK_UNAVAILABLE`, obtenu ou non : sa possession est gardée, republier le rend jouable. Une salle déjà lancée garde ses sons.

## Limites

- La liste n'est pas paginée : le catalogue officiel est petit.
- Obtenir un pack concurremment à sa dépublication peut enregistrer la possession d'un pack qui vient d'être retiré : sans effet, il reste injouable.

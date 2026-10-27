# 0007 - Branches develop et main, release par workflow manuel

- Statut : proposé
- Date : 2026-10-27

## Contexte

Jusqu'ici, les pull requests étaient mergées sur `main`, et chaque merge publiait une image `edge` sur GHCR. Les versions `vX.Y.Z` étaient des tags posés à la main, sans version dans `package.json`. On veut séparer le développement courant des versions publiées, et rendre la publication d'une version explicite et répétable.

## Décision

- **`develop`** est la branche par défaut : les pull requests la ciblent. La CI tourne sur les pull requests et les push sur `develop`, construit et scanne l'image, sans la publier.
- **`main`** ne reçoit que des releases. Personne n'y merge à la main.
- **Workflow `Release`** (`.github/workflows/release.yml`), lancé à la main depuis `develop` avec le type de version (`patch`, `minor`, `major`) :
  1. monte la version de `package.json` (`npm version`) et commite `chore(release): vX.Y.Z` sur `develop` ;
  2. merge `develop` dans `main` avec `--no-ff` (commit de merge, pas de squash) ;
  3. pose le tag `vX.Y.Z` sur ce merge ;
  4. pousse `develop`, `main` et le tag en une seule opération atomique ;
  5. appelle la CI sur le tag, qui publie l'image `X.Y.Z`, `X.Y` et `latest`.
- La version de départ est `0.1.0`.

## Alternatives écartées

- **Déclencher la CI par le push sur `main`** : un push fait avec le `GITHUB_TOKEN` ne déclenche aucun autre workflow. Il faudrait un jeton personnel en secret ; la CI réutilisable (`workflow_call`) l'évite.
- **Protection de branche sur `main`** : indisponible sur un dépôt privé en plan gratuit. L'interdiction de merger à la main reste une convention.

## Conséquences

- `edge` et `sha-<commit>` ne sont plus publiés : seules les versions le sont. Remplace la partie versionnage de l'ADR 0004.
- La CI est relancée au complet sur le tag avant la publication. Si elle échoue, `main` et le tag existent déjà sans image : corriger sur `develop` et publier une nouvelle version.
- Un merge manuel dans `main` ou un tag poussé à la main ne publie rien.

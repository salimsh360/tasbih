# Contribuer à Tasbih

Merci de ton intérêt ! Ce guide explique comment lancer le projet, les règles du code et comment proposer un changement. Pour comprendre comment l'app est construite, lis d'abord [docs/architecture.md](docs/architecture.md).

## Prérequis

- **Node 22.12** ou plus récent (voir `.nvmrc`).
- Aucun compte ni service externe : tout tourne en local.

## Démarrer

```bash
npm ci
npm start          # développement : http://localhost:5173
```

## Commandes

| Commande | Rôle |
|---|---|
| `npm run verify` | **Vérification complète** : types, tests unitaires, construction, tests de bout en bout. C'est la définition de « terminé ». |
| `node scripts/verify.mjs --fast` | Types et tests unitaires seulement. |
| `npm test` | Tests unitaires en continu (Vitest). |
| `npm run e2e` | Construction puis tests de bout en bout (Playwright). |
| `npm run build` | `dist/` (le site) et `dist-artifact/index.html` (la version claude.ai). |
| `npm run icons` | Régénère les icônes et les écrans de lancement. |
| `node scripts/screenshots.mjs` | Régénère les captures (après `npm run build`). |

## Règles du code

- **Langues** : code et identifiants en anglais ; textes de l'interface, documentation et messages de commit en français, avec un vocabulaire simple.
- **Logique métier** dans `src/core/`, en fonctions pures et testées. La date du jour est toujours passée en paramètre, jamais lue dans la fonction.
- **Aucune requête vers un autre domaine** : pas de police, de script, de bibliothèque ni de mesure d'audience externes. C'est une promesse faite aux utilisateurs. La seule exception est GitHub (`api.github.com` et `gist.githubusercontent.com`), quand l'utilisateur active la synchronisation.
- **Sécurité** : la CSP stricte et les Trusted Types doivent rester actifs. Aucun script ni style en ligne.
- **Pas de nouvelle dépendance** d'exécution : l'app n'en a aucune, et c'est voulu.
- **Animations** : seulement `transform` et `opacity`, et toutes coupées quand l'appareil demande moins d'animations.

## Tests

- **Unitaires** (`tests/`, Vitest) : toute la logique de `src/core/` et de la synchronisation.
- **De bout en bout** (`e2e/`, Playwright) : iPhone (440 × 956), PC et Android (Pixel 7, petit écran de 360 px).
- **WebKit** (le moteur de Safari) tourne en CI (`TASBIH_WEBKIT=1`), en plus de Chromium.
- Les noms de tests décrivent le comportement attendu, en français.
- Un test existant ne se modifie pas pour obtenir du vert. Si son attente est fausse, explique pourquoi dans la demande de fusion.

## Proposer un changement

1. Ouvre une *issue* pour décrire le problème ou l'idée, surtout pour un changement visible.
2. Crée une branche depuis `main`.
3. Écris d'abord le test qui montre le comportement voulu, puis le code.
4. Lance `npm run verify` : il doit être vert.
5. Ouvre une demande de fusion (*pull request*) qui explique le pourquoi du changement.

## Intégration et publication

- `.github/workflows/ci.yml` lance la vérification complète (Chromium et WebKit) à chaque envoi.
- Sur `main`, `.github/workflows/pages.yml` vérifie, construit `dist/` et le publie sur GitHub Pages : https://salimsh360.github.io/tasbih/. Un changement qui ne touche que la documentation ne republie pas l'app.
- Le numéro de version vaut `1.<nombre de commits + 20>`. Il augmente donc à chaque commit, sans rien à faire.

Pour héberger l'app ailleurs, copie `dist/` sur n'importe quel hébergement statique en **HTTPS** (obligatoire pour l'installation et le mode hors ligne). Toutes les adresses sont relatives, un sous-dossier convient donc aussi.

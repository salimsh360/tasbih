# Architecture de Tasbih

Ce document décrit comment Tasbih est construit : les choix techniques, le modèle de données, la synchronisation et la sécurité. Pour installer et utiliser l'app, voir le [README](../README.md). Pour travailler sur le code, voir [CONTRIBUTING.md](../CONTRIBUTING.md).

## Vue d'ensemble

- **Application web installable (PWA)**, une seule base de code pour iPhone, Android et PC. Elle s'installe sans App Store ni Play Store et marche hors ligne. Un tasbih coûte moins d'une milliseconde de calcul : une app native n'apporterait rien ici.
- **TypeScript sans framework**, construit avec Vite. Il n'y a qu'un écran principal : environ 115 Ko de JavaScript (40 Ko compressés), et le démarrage est instantané.
- **Aucun serveur.** Les données vivent sur l'appareil. La synchronisation, optionnelle, passe par le compte de l'utilisateur : un gist GitHub secret ou claude.ai.
- **Deux cibles de construction** à partir du même code :
  - le site (`dist/`), publié sur GitHub Pages ;
  - la version claude.ai (`dist-artifact/index.html`), un seul fichier autonome construit par `scripts/build-artifact.mjs`.

## Organisation du code

| Dossier ou fichier | Rôle |
|---|---|
| `src/core/` | Logique métier en **fonctions pures**, testées : journal CRDT et fusion, plan, statistiques, séries, phrases de l'assistant, dates. La date du jour est toujours passée en paramètre. |
| `src/platform/` | Ce qui touche au navigateur : stockage, retours (vibration, son, écran allumé), synchronisation GitHub et claude.ai, codes de transfert, installation. |
| `src/ui/` | Le DOM : petit assistant `h()`, chapelet SVG, compteur à molettes, panneaux et vues. |
| `src/app.ts` | L'application : l'état et les événements (toucher, clavier, retour au premier plan). |
| `src/sw-template.js` | Le service worker (hors ligne), complété à la construction avec la liste exacte des fichiers. |
| `tests/` | Tests unitaires (Vitest). |
| `e2e/` | Tests de bout en bout (Playwright) : iPhone (440 × 956), PC, Android (Pixel 7 et petit écran de 360 px). En CI, l'iPhone est aussi testé avec WebKit, le moteur de Safari. |
| `scripts/` | Vérification complète, version claude.ai, icônes, captures d'écran. |

## Données : un journal CRDT

Tout est enregistré dans `localStorage` à chaque tasbih, avec une copie de secours et une récupération automatique. L'app demande aussi au navigateur de garder ses données durablement (`navigator.storage.persist()`).

Le journal (`src/core/ledger.ts`) est un **CRDT** : plusieurs appareils peuvent compter chacun de leur côté, hors ligne, puis tout fusionner dans n'importe quel ordre, sans perte ni doublon.

- Chaque appareil tient **son propre compteur** pour chaque dhikr et chaque jour. Le total est la somme des compteurs des appareils.
- Quand deux appareils se rencontrent, on garde pour chacun la version la plus récente. Il n'y a jamais d'addition aveugle : fusionner deux fois le même code ou le même fichier ne change rien.
- Une annulation est enregistrée comme un retrait, pas comme une suppression.

Les autres cas :

- **Recommencer un dhikr à zéro.** Il passe à un nouveau cycle ; l'ancien reste dans l'historique. La remise à zéro vaut pour tous les appareils, même si l'un d'eux modifie le dhikr au même moment. Deux remises à zéro faites en même temps n'en font qu'une.
- **Corriger le total.** La correction la plus récente remplace la précédente. Les tasbih faits après elle, sur n'importe quel appareil, s'y ajoutent normalement.
- **Compteur de séance (le grand chiffre).** Il est propre à chaque appareil et n'est pas synchronisé ; c'est le total qui l'est.
- **Deux fenêtres de l'app sur le même appareil.** Chacune compte sous son propre identifiant d'appareil, donc rien ne s'écrase.

## Séries

Une série (`src/core/series.ts`) enchaîne plusieurs dhikr : « Après la prière » (33, 33, 33, puis 1) et « Avant de dormir » (33, 33, 34).

- Chaque tasbih va dans le total de son propre dhikr : objectifs et statistiques n'ont rien de particulier à gérer.
- L'état d'une série en cours (étape, dhikr de chaque étape, dhikr à retrouver à la fin) est propre à l'appareil, gardé dans `localStorage` et jamais synchronisé.
- Une série dont un dhikr disparaît (supprimé ici ou sur un autre appareil) s'arrête.

## Synchronisation

Trois moyens, au choix, dans **Réglages › Synchroniser mes appareils** et **Sauvegarde** :

1. **Gist GitHub secret** (version installée).
   - Un jeton GitHub « classic » avec **uniquement** la permission `gist`. Il reste sur l'appareil ; « Déconnecter cet appareil » l'efface.
   - L'app crée un gist secret « Tasbih — synchronisation », avec un fichier par appareil.
   - Rythme : à l'ouverture, au retour au premier plan, toutes les 45 s pendant le dhikr, et à la fermeture.
   - Limite d'appels de GitHub : l'app attend le temps indiqué. En cas d'erreur, l'attente double à chaque échec (30 s, 1 min, 2 min… jusqu'à 15 min). Les tasbih restent sur l'appareil en attendant.
   - Jeton refusé (expiré ou révoqué) : l'app arrête d'essayer et le dit.
   - Deux appareils connectés pour la première fois au même moment peuvent créer deux gists : ils se retrouvent seuls dans le plus ancien, sans perte.
2. **Compte Claude** (version claude.ai) : automatique. claude.ai ne garde rien sur l'appareil : chaque visite où l'on compte écrit son propre document privé. Une visite range ensuite les documents des visites de plus de 24 h dont elle a déjà repris le contenu ; l'app prévient au-delà de 180 Ko.
3. **Code de transfert ou fichier de sauvegarde** : sans compte. Un même code peut être fusionné plusieurs fois sans rien compter en double.

## Hors ligne et mises à jour

- Le service worker garde la liste exacte des fichiers de la version et sert l'app sans réseau. Un fichier ouvert directement (autre qu'une page) passe par le réseau.
- Le numéro de version vaut `1.<nombre de commits + 20>`. Il est calculé à la construction (`vite.config.ts`) et affiché dans **Réglages › À propos**.
- L'app cherche une nouvelle version à l'ouverture et à chaque retour au premier plan. Si elle arrive juste après l'ouverture, avant le premier tasbih, l'app redémarre aussitôt dessus. Sinon, elle démarre dessus au retour suivant dans l'app. Les compteurs étant enregistrés à chaque tasbih, une mise à jour n'en perd aucun.

## Sécurité et vie privée

- **CSP stricte** et **Trusted Types** : aucun script ni style en ligne.
- **Aucune requête vers un autre domaine** que GitHub (`api.github.com`, et `gist.githubusercontent.com` pour lire un gist volumineux), et seulement quand la synchronisation GitHub est activée. Ni police, ni script, ni mesure d'audience externes.
- **Aucune donnée personnelle** : l'app ne connaît que des compteurs. Un gist secret n'apparaît nulle part publiquement, mais il reste lisible par quelqu'un qui connaîtrait son adresse.

# Tasbih: compteur de dhikr pour iPhone et PC

Tasbih est une application web installable (PWA). Elle marche hors ligne, sur l'iPhone comme sur le PC, et elle est faite pour tenir sur de grands objectifs comme **70 000 tasbih et au-delà**.

- **Compter sans regarder.** Tout l'écran sous la barre du haut est une zone de comptage. Un tasbih compte dès que le doigt touche l'écran, sans attendre qu'il se relève. Un rebond du doigt ne compte pas deux fois (réglable).
- **Le chapelet à l'écran.** 33 perles, l'imam et le pompon. Un tour se termine à 33 (ou 99, 100…), avec un signal discret.
- **Des dhikr prêts.** Taḥmīd (Al-ḥamdu li-llāh), takbīr (Allāhu akbar) et istighfār (Astaghfiru-llāh) sont dans « Mes dhikr » dès le départ, à côté du tien. Un dhikr d'office que tu supprimes ne revient pas.
- **Un compteur qu'on remet à 0, comme un compteur à la main.** Le grand chiffre, marqué « Séance » (et le chapelet), compte ta séance sur cet appareil : le bouton ↺ en haut le remet à 0 (touche N sur PC). Le total vers 70 000 est dans la carte en dessous : il continue et reste synchronisé. La différence entre les deux, c'est ce que tu avais compté avant ton dernier ↺.
- **Ne rien perdre.**
  - Chaque tasbih est enregistré tout de suite, avec une copie de secours.
  - Le bouton annuler retire le dernier tasbih.
  - Le total et l'historique restent même après une remise à zéro.
- **Le même total sur l'iPhone et le PC.** La synchronisation passe par un gist secret de ton compte GitHub, par ton compte Claude (version claude.ai), ou par un simple code à copier-coller. Elle n'ajoute jamais deux fois les mêmes tasbih.
- **Un assistant de plan.** Il calcule tout sur l'appareil, sans IA externe et sans réseau :
  - la part du jour pour finir à la date choisie, et le temps que cela prend à ton rythme réel ;
  - la date de fin prévue avec ta moyenne récente ;
  - ta série de jours ;
  - le meilleur créneau de ta journée.
- **Confort.**
  - Mode concentration : écran noir, seul le compteur reste.
  - Thème sombre en noir pur, qui économise l'écran OLED.
  - Chiffres latins ou arabes, police arabe Amiri intégrée.
  - Son de perle optionnel ; vibration sur Android, et sur iPhone quand iOS le permet.
  - Écran gardé allumé pendant le dhikr.
  - Le geste du misbaha : à chaque tasbih, une perle glisse le long du fil jusqu'à sa place et vient taper la précédente ; les chiffres roulent comme un compteur mécanique, même en rafale ; en fin de tour, une onde de lumière remonte jusqu'à l'imam. Le chapelet se forme perle après perle à l'ouverture ; étincelles aux paliers, confettis à l'objectif. Tout s'arrête si « Réduire les animations » est activé sur l'appareil.
  - Raccourcis clavier et pédale USB sur PC.

## 70 000 tasbih, c'est réaliste ?

Oui. À 30 à 60 tasbih par minute, 70 000 représentent **environ 19 à 39 heures** de dhikr au total. Par exemple, 1 000 par jour pendant 70 jours, soit 17 à 33 minutes par jour.

Le plus dur est de ne pas perdre le compte, et c'est le rôle de l'app. Elle ajuste la part de chaque jour si tu prends de l'avance ou du retard.

## Utiliser l'app

### Sur iPhone (Safari)

1. Ouvre **https://salimsh360.github.io/tasbih/** dans **Safari**.
2. Touche **Partager**, puis **Sur l'écran d'accueil**, puis **Ajouter**.
3. Ouvre ensuite Tasbih **depuis son icône**. L'app est alors en plein écran et marche hors ligne. Surtout, iOS y garde tes données durablement.

> Une page web ouverte seulement dans Safari peut perdre ses données si tu ne l'ouvres pas pendant quelques jours. C'est une règle de Safari. Installe l'app sur l'écran d'accueil, ou active la synchronisation : l'app te prévient si tes données ne sont pas gardées durablement.

Astuce : glisse l'icône dans le Dock pour l'avoir toujours sous le pouce.

### Sur Android (Chrome)

L'app installée depuis Chrome est la version Android : icône dans le tiroir d'applications, plein écran, hors ligne, vibration à chaque tasbih, mises à jour automatiques. Pas de Play Store ni de fichier à télécharger.

1. Ouvre **https://salimsh360.github.io/tasbih/** dans **Chrome**.
2. Touche **Installer** sur la carte « Installer Tasbih » en bas de l'écran. Sinon : menu **⋮** › **Installer l'application** (ou « Ajouter à l'écran d'accueil »). Le même bouton est dans **Réglages › Installer l'application**.
3. Ouvre Tasbih depuis son icône. Un **appui long sur l'icône** ouvre directement **Progrès** ou **Mes dhikr**.

Samsung Internet : menu ☰ › « Ajouter la page à » › « Écran d'accueil ».

### Sur PC (Chrome ou Edge)

1. Ouvre **https://salimsh360.github.io/tasbih/**.
2. Clique sur l'icône d'installation à droite de la barre d'adresse, ou sur menu › « Installer Tasbih ».
3. L'app s'ouvre dans sa propre fenêtre. Épingle-la à la barre des tâches.

| Raccourci | Action |
|---|---|
| Espace, Entrée, ↑, →, + | compter |
| Retour arrière, Suppr, ↓, ←, −, Ctrl+Z | annuler le dernier |
| F, puis Échap | entrer dans le mode concentration, puis en sortir |
| N | remettre le compteur à 0 (le total continue) |
| 1 … 9 | choisir le dhikr à cette place dans « Mes dhikr » |
| P | ouvrir les progrès |
| D | ouvrir mes dhikr |

Une pédale USB ou une télécommande de présentation qui envoie Espace ou → compte aussi.

### Quelle version ?

Le numéro de version est dans **Réglages › À propos**, par exemple « Version 1.12 du 4 déc. 2026 (7160fca) ». Il augmente à chaque mise à jour (1.<nombre de commits>).

Les mises à jour s'installent seules, sans rien faire :

- l'app vérifie s'il y a du nouveau à chaque ouverture et à chaque retour au premier plan ;
- si la nouvelle version arrive juste après l'ouverture, avant le premier tasbih, l'app redémarre aussitôt dessus ;
- sinon elle l'annonce (« Nouvelle version … prête ») et démarre dessus au prochain retour dans l'app ;
- au premier lancement d'une nouvelle version, elle affiche « Tasbih est à jour : version … ».

Tes compteurs sont enregistrés à chaque tasbih : une mise à jour n'en perd aucun.

> Une app installée avant la version 1.12 ne connaît pas encore ce démarrage automatique. Pour l'amener à jour une première fois, ferme-la complètement (sur iPhone, balaye-la vers le haut dans le sélecteur d'apps), puis rouvre-la, deux fois si besoin. Ensuite tout est automatique.

### Partager l'app

Envoie simplement le lien **https://salimsh360.github.io/tasbih/**. Dans l'app, **Réglages › Partager › Partager Tasbih** ouvre la feuille de partage de l'iPhone (Messages, WhatsApp, AirDrop…) ; sur PC, le lien est copié.

Chacun a ses propres compteurs, sur son propre appareil : seul le lien est partagé, jamais tes tasbih.

### Version claude.ai (sans installation)

La même app existe en **page claude.ai**, un seul fichier construit par `npm run build`. Ouvre cette page avec le même compte Claude sur l'iPhone (app Claude) et sur le PC. Les comptes s'y synchronisent tout seuls.

Elle a besoin d'internet. Pour compter hors ligne, utilise la version installée.

Ce qu'il faut savoir sur cette version :

- claude.ai ne garde rien sur l'appareil. À l'ouverture, l'app attend donc les compteurs de ton compte, au plus 10 secondes, avant de proposer l'accueil. Elle ne crée pas de deuxième copie de ton dhikr.
- Chaque visite où tu comptes laisse un petit document dans ton compte. L'app range seule les anciens documents (plus de 24 h et déjà repris), mais l'historique grossit un peu à chaque visite. Elle te prévient au-delà de 180 Ko.
- Pour un usage quotidien sur des mois, préfère la version installée. Tu y passes tes compteurs avec **Sauvegarde › Copier mon code**, puis « Fusionner ce code » sur la version installée.

## Synchroniser l'iPhone et le PC

Au choix, dans **Réglages › Synchroniser iPhone et PC** :

1. **GitHub (recommandé avec la version installée)**
   - Crée un jeton GitHub « classic » avec **uniquement** la case `gist` cochée. Le lien est dans l'app.
   - Colle-le dans l'app, puis fais la même chose sur l'autre appareil.
   - L'app crée un **gist secret** « Tasbih — synchronisation », avec un fichier par appareil.
   - Rythme : à l'ouverture, au retour au premier plan, toutes les 45 s pendant le dhikr, et à la fermeture.
   - Le jeton reste sur l'appareil. « Déconnecter cet appareil » l'efface pour de bon, même si un envoi était en cours.
   - Si GitHub demande d'attendre (limite d'appels), l'app attend le temps indiqué, puis réessaie seule. En cas d'erreur de GitHub, l'attente double à chaque échec (30 s, 1 min, 2 min… jusqu'à 15 min). Tes tasbih restent sur l'appareil en attendant.
   - Si le jeton est refusé (expiré ou révoqué), l'app arrête d'essayer et te le dit. Touche « Synchroniser maintenant » ou reconnecte-toi avec un nouveau jeton.
   - Deux appareils connectés pour la première fois au même moment peuvent créer deux gists. Ils se retrouvent seuls dans le plus ancien, sans perte.
2. **Code de transfert (sans compte)**
   - Dans **Sauvegarde**, touche « Copier mon code » sur un appareil.
   - Colle ce code sur l'autre appareil, puis touche « Fusionner ce code ».
   - Tu peux fusionner plusieurs fois le même code sans rien compter en double.
3. **Fichier de sauvegarde**
   - Touche « Exporter une sauvegarde » pour créer un fichier `.json`. Sur iPhone, il passe par Enregistrer dans Fichiers ou AirDrop.
   - Sur l'autre appareil, touche « Importer un fichier ».

### Pourquoi on ne compte jamais en double

Chaque appareil tient **son propre compteur** pour chaque dhikr et chaque jour. Le total est la somme des compteurs des appareils.

Quand deux appareils se rencontrent, on garde pour chacun la version la plus récente. Il n'y a jamais d'addition aveugle. Un même code ou un même fichier fusionné deux fois ne change donc rien.

Une annulation est enregistrée comme un retrait, pas comme une suppression. C'est le principe des CRDT : ça marche hors ligne et dans n'importe quel ordre.

Les autres cas :

- **Remise à zéro.** Elle vaut pour tous les appareils, même si l'un d'eux modifie le dhikr au même moment. Deux remises à zéro faites en même temps sur deux appareils n'en font qu'une.
- **Corriger le total.** La correction la plus récente remplace la précédente. Les tasbih faits après elle, sur n'importe quel appareil, s'y ajoutent normalement.
- **Le grand chiffre (compteur de séance).** Il reste propre à chaque appareil et n'est pas synchronisé : c'est le total, affiché en dessous, qui l'est.
- **Deux fenêtres de l'app sur le même PC.** Chacune compte sous son propre identifiant d'appareil, donc rien ne s'écrase.

## Pour le développeur

Tu viens de Java, Spring Boot et Angular. Voici les choix et leurs raisons.

| Question | Choix | Pourquoi |
|---|---|---|
| Natif, Rust, Flutter ? | **PWA** (une seule base de code) | Le goulot, c'est le doigt : un tasbih coûte moins d'une milliseconde de calcul. Une PWA tourne sur iPhone et PC, s'installe sans App Store et marche hors ligne. Rust ou WebAssembly ajouteraient du poids sans rien gagner. |
| Angular ? | **TypeScript sans framework**, avec Vite | Un seul écran principal : environ 100 Ko de JavaScript (36 Ko compressés) et un démarrage instantané. La structure reste familière (voir le tableau suivant). |
| Données | **Journal CRDT** dans `localStorage`, avec une copie de secours | Écriture synchrone à chaque tasbih, et récupération automatique si la copie principale est abîmée. L'app demande aussi `navigator.storage.persist()`. |
| Serveur ? | **Aucun** | La synchronisation passe par GitHub (gist secret) ou par claude.ai. Il n'y a rien à héberger ni à payer, et aucune donnée chez un tiers sans ton accord. |
| Sécurité | CSP stricte, Trusted Types | Aucun script, aucun style en ligne et aucun autre domaine, sauf l'API GitHub si tu l'actives. Pas de police ni de mesure d'audience externes. |

Organisation du code :

| Dossier ou fichier | Rôle |
|---|---|
| `src/core/` | Logique métier en **fonctions pures**, testées : journal CRDT et fusion, plan, statistiques, phrases de l'assistant, dates. La date du jour est toujours passée en paramètre. |
| `src/platform/` | Le navigateur : stockage, retours (vibration, son, écran allumé), synchronisation GitHub et claude.ai, codes de transfert, service worker. |
| `src/ui/` | Le DOM : petit assistant `h()`, l'anneau SVG, les panneaux et les vues. |
| `src/app.ts` | L'application : l'état et les événements (toucher, clavier, retour au premier plan). |
| `tests/` | Tests unitaires (Vitest). |
| `e2e/` | Tests de bout en bout (Playwright) : iPhone (440 × 956), PC, et Android (Pixel 7 et petit écran de 360 px, `e2e/android.spec.ts`). En CI, l'iPhone est aussi testé avec **WebKit**, le moteur de Safari. |
| `scripts/` | Vérification, version claude.ai et génération des icônes. |

### Commandes

Il faut Node 22.12 ou plus récent (voir `.nvmrc`).

```bash
npm ci
npm start                      # développement : http://localhost:5173
npm run verify                 # vérification complète : types, unitaires, construction, bout en bout
node scripts/verify.mjs --fast # types et unitaires seulement
npm run build                  # dist/ (site) et dist-artifact/index.html (version claude.ai)
npm run icons                  # régénère les icônes et les écrans de lancement
node scripts/screenshots.mjs   # captures de la fenêtre d'installation Android (après npm run build)
```

L'app est publiée sur **GitHub Pages** : https://salimsh360.github.io/tasbih/. Le workflow `.github/workflows/pages.yml` construit `dist/` et le publie à chaque envoi sur `main`, après la vérification complète.

Pour héberger l'app ailleurs, copie `dist/` sur n'importe quel hébergement statique en **HTTPS** (Cloudflare Pages, Netlify…). Le HTTPS est obligatoire pour l'installation et le mode hors ligne. Toutes les adresses sont relatives, donc un sous-dossier fonctionne.

La CI (`.github/workflows/ci.yml`) lance `scripts/verify.mjs` à chaque envoi, avec Chromium et WebKit.

## Limites connues

- **Vibration sur iPhone.** Safari n'a pas d'API de vibration. L'app utilise l'interrupteur natif d'iOS, que ton propre toucher bascule, et iOS joue alors son retour haptique.
  - Cela marche selon les versions d'iOS : les rapports publics parlent de 17.4 à 26.4.
  - Ce n'est pas garanti, et Apple peut le retirer.
  - Si iOS l'ignore, rien ne casse : l'anneau, le compteur et le son restent.
- **Pas de test sur un vrai iPhone.**
  - Les tests tournent dans un iPhone émulé : Chromium ici, plus WebKit en CI. C'est proche de Safari, mais ce n'est pas iOS.
  - Restent à vérifier sur l'appareil : le retour haptique, l'écran de lancement et la couleur de la barre d'état sous iOS 26.
- **Écran allumé.** Sur iPhone, il faut iOS 18.4 ou plus récent, avec l'app installée sur l'écran d'accueil. Avant, Safari ignorait la demande dans les apps installées.
- **Synchronisation GitHub.** Un gist secret n'apparaît nulle part publiquement. Il reste lisible par quelqu'un qui connaîtrait son adresse, et il ne contient que tes compteurs.
  - Un appareil resté ouvert sur un gist en double ne rejoint le bon gist qu'à sa prochaine ouverture. Rien n'est perdu, la mise en commun attend juste ce moment.
- **Version claude.ai.** Elle ne garde rien sur l'appareil. Chaque visite où tu comptes ajoute un document à ton compte, et l'historique grossit un peu à chaque fois. Pour un usage de tous les jours, préfère la version installée (voir plus haut).

## Licence

- Code : MIT (`LICENSE`).
- Police Amiri : SIL Open Font License 1.1 (`public/fonts/OFL-Amiri.txt`).

<div align="center">

<img src="public/icons/icon.svg" alt="" width="88" height="88">

# Tasbih

**Compteur de dhikr hors ligne pour iPhone, Android et PC.**<br>
Pensé pour les grands objectifs, comme 70 000 tasbih et au-delà. Sans compte, sans publicité.

[![Publication](https://github.com/salimsh360/tasbih/actions/workflows/pages.yml/badge.svg)](https://github.com/salimsh360/tasbih/actions/workflows/pages.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-0b7a6a)](LICENSE)
![Hors ligne](https://img.shields.io/badge/hors%20ligne-oui-0b7a6a)

**[Ouvrir Tasbih](https://salimsh360.github.io/tasbih/)** · [Installer](#installation) · [Documentation technique](docs/architecture.md) · [Contribuer](CONTRIBUTING.md)

<img src="public/screenshots/compteur-clair.jpg" alt="Le compteur et son chapelet, thème clair" width="27%">&nbsp;&nbsp;
<img src="public/screenshots/compteur-sombre.jpg" alt="Le compteur en thème sombre" width="27%">&nbsp;&nbsp;
<img src="public/screenshots/progres.jpg" alt="Les progrès vers l'objectif" width="27%">

<img src="docs/images/pc.jpg" alt="Tasbih sur PC, avec le panneau des progrès" width="84%">

</div>

## Sommaire

- [Points forts](#points-forts)
- [Fonctionnalités](#fonctionnalités)
- [Installation](#installation)
- [Questions fréquentes](#questions-fréquentes)
- [Vie privée](#vie-privée)
- [Limites connues](#limites-connues)
- [Développement](#développement)
- [Feuille de route](#feuille-de-route)
- [Contribuer](#contribuer)
- [Licence](#licence)

## Points forts

- **Ne jamais perdre le compte.** Chaque tasbih est enregistré tout de suite, avec une copie de secours. Une mise à jour ou une coupure n'en perd aucun.
- **Un plan pour les grands objectifs.** La part du jour pour finir à la date choisie, le temps que ça prend à ton rythme réel, la date de fin prévue.
- **Le même total sur tous tes appareils**, sans serveur : la synchronisation passe par ton propre compte, et ne compte jamais deux fois le même tasbih.
- **Rien à installer depuis un magasin d'apps**, et rien ne part chez un tiers sans ton accord : ni compte, ni publicité, ni mesure d'audience.

## Fonctionnalités

### Compter

- Tout l'écran sous la barre du haut compte, dès que le doigt touche. Un rebond du doigt ne compte pas deux fois (réglable).
- Un chapelet de 33 perles à l'écran, avec l'imam et le pompon. Un tour se termine à 33, 99 ou 100, avec un signal discret.
- Le grand chiffre est le **compteur de séance** : ↺ le remet à 0, comme un compteur à la main. Le **total** vers l'objectif continue, lui, et reste synchronisé.
- Annuler le dernier tasbih, à tout moment.
- Des dhikr prêts (taḥmīd, takbīr, istighfār, et une douzaine de modèles), ou le tien, en arabe, translittération et traduction.

### Séries

Dans **Mes dhikr › Séries**, l'app enchaîne les dhikr toute seule :

| Série | Étapes |
|---|---|
| Après la prière | 33 Subḥāna-llāh, 33 Al-ḥamdu li-llāh, 33 Allāhu akbar, puis 1 « Lā ilāha illā-llāhu waḥdahu… » (100) |
| Avant de dormir | 33 Subḥāna-llāh, 33 Al-ḥamdu li-llāh, 34 Allāhu akbar (100) |

- Au passage au dhikr suivant, le dhikr affiché change et un point avance sous ses mots. Sur Android, une vibration plus marquée le fait sentir sans regarder ; partout, un carillon le fait entendre si « Son des perles » est activé (sur iPhone, hors mode silencieux).
- Chaque tasbih compte dans le total de son propre dhikr.
- Annuler au début d'une étape revient à la précédente ; ↺ recommence la série ; choisir un autre dhikr l'arrête.

### Objectif et plan

- Un objectif (1 000, 70 000, 100 000…), avec une date de fin, une part fixe par jour, ou à ton rythme.
- La part du jour, ajustée si tu prends de l'avance ou du retard, et le temps qu'elle demande à ton rythme mesuré.
- Des statistiques : les 7 derniers jours, la carte des dernières semaines, tes jours d’affilée, ton meilleur créneau.

### Confort

- Mode concentration : écran noir, seul le compteur reste.
- Thème sombre en noir pur, qui économise les écrans OLED.
- Chiffres latins ou arabes, police arabe Amiri intégrée.
- Vibration (Android, et iPhone quand iOS le permet), son de perle optionnel, écran gardé allumé pendant le dhikr.
- Des animations soignées : la perle glisse jusqu'à sa place, les chiffres roulent comme un compteur mécanique. Elles s'arrêtent si l'appareil demande moins d'animations.
- Sur PC : clavier et pédale USB.

### Synchronisation et sauvegarde

Au choix, dans **Réglages › Synchroniser mes appareils** et **Sauvegarde** :

- un **gist GitHub secret**, sur ton compte ;
- ton **compte Claude**, pour la version claude.ai ;
- un **code** à copier-coller, ou un **fichier** de sauvegarde, sans aucun compte.

La fusion ne perd et ne double aucun tasbih, même après avoir compté hors ligne sur deux appareils. Le détail est dans [docs/architecture.md](docs/architecture.md#données--un-journal-crdt).

## Installation

Tasbih est une application web installable (PWA) : on l'installe depuis le navigateur, sans App Store ni Play Store. Elle marche ensuite hors ligne et se met à jour toute seule.

### iPhone (Safari)

1. Ouvre **https://salimsh360.github.io/tasbih/** dans **Safari**.
2. Touche **Partager**, puis **Sur l'écran d'accueil**, puis **Ajouter**.
3. Ouvre Tasbih **depuis son icône** : plein écran, hors ligne, et iOS garde tes données durablement.

> Une page ouverte seulement dans Safari peut perdre ses données si tu ne l'ouvres pas pendant quelques jours (règle de Safari). Installe l'app sur l'écran d'accueil, ou active la synchronisation : l'app te prévient si tes données ne sont pas gardées durablement.

### Android (Chrome)

1. Ouvre **https://salimsh360.github.io/tasbih/** dans **Chrome**.
2. Touche **Installer** sur la carte « Installer Tasbih » en bas de l'écran, ou menu **⋮** › **Installer l'application**.
3. Ouvre Tasbih depuis son icône. Un appui long sur l'icône ouvre directement **Progrès** ou **Mes dhikr**.

Avec Samsung Internet : menu ☰ › « Ajouter la page à » › « Écran d'accueil ».

### PC (Chrome ou Edge)

1. Ouvre **https://salimsh360.github.io/tasbih/**.
2. Clique sur l'icône d'installation dans la barre d'adresse, ou menu › « Installer Tasbih ».
3. L'app s'ouvre dans sa propre fenêtre ; épingle-la à la barre des tâches.

| Raccourci | Action |
|---|---|
| Espace, Entrée, ↑, →, + | compter |
| Retour arrière, Suppr, ↓, ←, −, Ctrl+Z | annuler le dernier |
| N | remettre le compteur à 0 (le total continue) |
| F, puis Échap | entrer dans le mode concentration, puis en sortir |
| 1 … 9 | choisir le dhikr à cette place dans « Mes dhikr » |
| P | ouvrir les progrès |
| D | ouvrir « Mes dhikr » |

Une pédale USB ou une télécommande de présentation qui envoie Espace ou → compte aussi.

## Questions fréquentes

**70 000 tasbih, c'est réaliste ?**
Oui. À 30 à 60 tasbih par minute, 70 000 représentent environ 19 à 39 heures au total : par exemple 1 000 par jour pendant 70 jours, soit 17 à 33 minutes par jour. Le plus dur est de ne pas perdre le compte, et c'est le rôle de l'app.

**Comment savoir quelle version j'ai ?**
Dans **Réglages › À propos**, par exemple « Version 1.26 du 10 déc. 2026 (a1b2c3d) ». Les mises à jour s'installent seules : l'app vérifie à chaque ouverture et à chaque retour au premier plan, puis démarre sur la nouvelle version au moment où ça ne dérange pas.

**Je change de téléphone, je perds tout ?**
Non, si la synchronisation est active ou si tu as une sauvegarde : sur le nouvel appareil, connecte la même synchronisation, ou fusionne ton code ou ton fichier.

**Pourquoi pas dans l'App Store ou le Play Store ?**
Une app web installable suffit ici : une seule base de code pour iPhone, Android et PC, des mises à jour immédiates pour tout le monde, et aucun intermédiaire.

**Existe-t-il une version claude.ai ?**
Oui : le même code se construit aussi en une seule page pour claude.ai (`npm run build`). Ouverte avec le même compte Claude sur le téléphone et sur le PC, elle synchronise les compteurs toute seule. Elle a besoin d'internet ; pour compter hors ligne, préfère la version installée.

**Comment partager l'app ?**
Envoie le lien https://salimsh360.github.io/tasbih/, ou utilise **Réglages › Partager** (feuille de partage du téléphone, ou lien copié sur PC). Seul le lien est partagé, jamais tes compteurs.

## Vie privée

- **Aucun compte, aucune publicité, aucune mesure d'audience.** L'app ne connaît que tes compteurs : ni nom, ni adresse e-mail, ni position.
- **Tes données restent sur ton appareil.** Rien ne part ailleurs tant que tu n'actives pas une synchronisation.
- **La synchronisation passe par ton propre compte** (gist GitHub secret ou compte Claude), jamais par un serveur de Tasbih : il n'y en a pas.
- **Aucune ressource externe** : ni police, ni script, ni image venant d'un autre site. Seul GitHub est contacté, et seulement si tu actives sa synchronisation.

## Limites connues

- **Vibration sur iPhone** : Safari n'a pas d'API de vibration. L'app utilise un retour haptique d'iOS qui marche selon les versions (rapports publics : iOS 17.4 à 26.4). S'il manque, le son et l'écran restent.
- **Écran allumé sur iPhone** : il faut iOS 18.4 ou plus récent, avec l'app installée sur l'écran d'accueil.
- **Tests** : les tests tournent sur des appareils émulés (Chromium, et WebKit en CI), pas sur un vrai iPhone.
- **Version claude.ai** : elle ne garde rien sur l'appareil et a besoin d'internet. Chaque visite où tu comptes laisse un petit document dans ton compte ; l'app range seule les anciens, mais l'historique grossit un peu à chaque visite (elle prévient au-delà de 180 Ko). Pour un usage quotidien, préfère la version installée.

## Développement

TypeScript sans framework, Vite, Vitest et Playwright. Aucune dépendance d'exécution, aucun serveur.

```bash
npm ci
npm start          # http://localhost:5173
npm run verify     # types, tests unitaires, construction, tests de bout en bout
```

- [docs/architecture.md](docs/architecture.md) : organisation du code, journal CRDT, synchronisation, hors ligne, sécurité.
- [CONTRIBUTING.md](CONTRIBUTING.md) : commandes, règles du code, tests, comment proposer un changement.

L'app est publiée sur GitHub Pages à chaque envoi sur `main`, après la vérification complète (Chromium et WebKit).

## Feuille de route

- [x] Séries « Après la prière » et « Avant de dormir »
- [ ] Rappel quotidien par le calendrier du téléphone (à l'essai)
- Pas prévu pour l'instant : le dhikr à plusieurs et la montre ou les widgets. Ils demanderaient un serveur ou une app native.

## Contribuer

Les idées, les signalements de problème et les propositions de changement sont les bienvenus : ouvre une *issue* pour en parler. Le guide [CONTRIBUTING.md](CONTRIBUTING.md) explique comment lancer le projet, les règles du code et la façon de proposer un changement.

## Licence

- Code : [MIT](LICENSE).
- Police Amiri : SIL Open Font License 1.1 (`public/fonts/OFL-Amiri.txt`).

# Evolanders

Jeu d'écosystème évolutif dans le navigateur : une mare, des créatures autonomes, une évolution lente qui continue **même page fermée**. Vous n'influencez que ponctuellement (nourriture, température, protection d'une lignée, décisions face aux catastrophes).

Jouer : <https://chaotic110698.github.io/evolanders/>

## Principes

- **Rythme** : environ 1 génération par heure réelle ; 3 actions par jour (une se recharge toutes les 8 générations).
- **Hors ligne** : au retour, le temps écoulé (plafonné à 24 h) est rattrapé génération par génération, de façon statistique.
- **Catastrophes** : annoncées, elles n'agissent qu'après votre décision, même après une longue absence.
- **Sans serveur** : tout reste dans le navigateur (IndexedDB). Une seule fenêtre enregistre à la fois.

## Développement

```bash
npm install
npm run dev        # serveur de développement
npm test           # tests (Vitest, sans navigateur)
npm run typecheck
npm run build      # produit dist/
```

Paramètres d'URL, **actifs uniquement en développement** (absents du build) :

| Paramètre | Effet |
|---|---|
| `?graine=42` | graine du hasard imposée (reproduire un bug) |
| `?neuf` | ignore la sauvegarde |
| `?generation=10` | une génération dure 10 s au lieu d'une heure |
| `?vitesse=5` | simulation ×5 |

En développement, `window.evolanders` expose le monde, `catchUp(secondes)` et `announce(type)`.

## Architecture

```
src/core/      PRNG à graine (état sérialisable), horloge de jeu, fenêtre unique
src/sim/       simulation pure, sans DOM : gènes, résolveur de génération, rattrapage,
               actions, catastrophes, journal
src/storage/   sauvegarde versionnée (migrations), IndexedDB, enregistrement automatique
src/render/    Canvas 2D (lit l'état, ne le modifie jamais)
src/ui/        panneaux, journal, graphiques SVG
```

La simulation ne touche ni au DOM ni à l'horloge : le même résolveur sert en direct et pour le rattrapage, ce qui rend le jeu testable et reproductible.

## Déploiement

Chaque push sur `main` déclenche `.github/workflows/pages.yml` (tests, build, publication sur GitHub Pages). Les pull requests passent par `.github/workflows/ci.yml`.

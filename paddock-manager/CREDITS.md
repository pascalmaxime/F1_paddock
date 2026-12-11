# Crédits

- **Données de course** : [Jolpica-F1](https://github.com/jolpica/jolpica-f1) (successeur d'Ergast), figées dans `public/data/` par `npm run data`.
- **Tracés des circuits** : jeu de données [f1-circuits](https://github.com/bacinger/f1-circuits) de Tomislav Bacinger, licence MIT (copie dans `scripts/sources/f1-circuits-LICENSE.md`). Converti par `scripts/build-tracks.mjs` en `src/data/tracks.json`.
- **Carte du monde** (planification du calendrier) : terres de [Natural Earth](https://www.naturalearthdata.com) (domaine public) via le paquet [world-atlas](https://github.com/topojson/world-atlas) (licence ISC), simplifiées par `scripts/build-world.mjs` en `src/data/world.json`.
- **3D** : [three.js](https://threejs.org) (licence MIT).

Projet perso, non officiel, sans lien avec la Formule 1 ni la FIA.

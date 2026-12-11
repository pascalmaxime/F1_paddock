# Paddock Manager

Jeu de gestion F1 — modes **Directeur de course**, **Manager** (écurie de F1, F2 ou F3, avec marché des postes)
et **Pilote** (carrière F3 → F2 → F1 : réglages, choix en piste, contrats, votes internes, FIA),
les championnats F2 / F3 se courant en parallèle de la F1. Vite + Svelte 5 + TypeScript.

## Lancer en local (Mac)

```bash
npm install
npm run data     # télécharge les saisons 2000 → 2026 depuis Jolpica-F1 (≈ 2 min, une seule fois)
npm run dev      # ouvre http://localhost:5173
```

En local, les parties sont sauvegardées dans le navigateur (localStorage).

## Autres commandes

| Commande | Rôle |
|---|---|
| `npm test` | tests du moteur, de la carrière et des traductions |
| `npm run check` | vérification des types |
| `npm run build` | build de production dans `dist/` |
| `npm run portail` | build + dossier `release/paddock/` (et `paddock.zip`) prêt pour le NUC |

## Mise en ligne sur le portail (plus tard, après validation)

1. `npm run data` puis `npm run portail` sur le Mac.
2. Copier `release/paddock.zip` sur le NUC, le dézipper dans `~/portail/app/paddock/`.
3. Jouer `sql/migration_paddock.sql` dans `portail_db` (base `suivi_conges`, client `mariadb`) :
   table `paddock_saves` + tuile `apps.cle = 'paddock'`.
4. La page `paddock/index.php` vérifie la session du portail et injecte `window.PADDOCK`
   (API de sauvegarde + jeton CSRF) : les parties sont alors stockées en base, par utilisateur.

## Organisation

- `src/engine/` — moteur de séance (simulation pure, graine reproductible)
- `src/world/` — carrière, saisons réelles / fictives, réputations, plaintes, réglementation
  - `feeder.ts` / `support.ts` — championnats F2 / F3 (écuries, pilotes, points, programme des courses support)
  - `manager.ts` / `market.ts` — mode manager (budget, atelier, conseil) et marché des postes (offres, candidatures, chasseur de têtes, négociation)
  - `pilot.ts` — mode pilote : création, qualités et XP, contrat et objectifs, semaine, réglages, cote, fin de saison
  - `pilotMarket.ts` — marché des volants (cote requise, super licence, offres, candidatures, agente, prolongations)
  - `teamVotes.ts` — décisions internes de l'écurie (toi, ton coéquipier, le team principal, l'usine) : consignes, concept aéro, fiabilité, voiture suivante, évolutions…
  - `fiaAi.ts` — la FIA vivante hors mode Directeur : projets de règlement votés par les écuries (avis des pilotes via la GPDA), calendrier qui change
- `src/ui/` — écrans Svelte (menu, hub, week-end, séance) ; `src/ui/pilot/` — écrans du mode Pilote (accueil, équipe et votes, pilote, carrière, FIA, séance avec moments clés)
- `src/i18n/` — français et anglais (mêmes clés, vérifié par les tests)
- `scripts/fetch-jolpica.mjs` — génération de `public/data/`
- `portail/` — intégration PHP (index, API de sauvegarde, migration SQL)
- `src/ui/three/` — vue 3D (three.js) : circuit, voitures, caméras ; `src/engine/scenario.ts` construit le replay 3D d'un incident à partir de ses preuves
- `src/data/tracks.json` — vrais tracés (voir CREDITS.md)
- `tests/e2e/` — parcours complets dans Chrome headless (Playwright, optionnel)

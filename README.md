<div align="center">

# 🏁 Paddock Manager

**Un jeu de gestion de Formule 1 dans le navigateur : dirige la course, une écurie… ou deviens pilote.**

![Svelte](https://img.shields.io/badge/Svelte-5-FF3E00?style=for-the-badge&logo=svelte&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D-000000?style=for-the-badge&logo=threedotjs&logoColor=white)

![Vitest](https://img.shields.io/badge/tests-Vitest-6E9F18?logo=vitest&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)
![Données](https://img.shields.io/badge/données-Jolpica--F1-E10600)
![Saisons](https://img.shields.io/badge/saisons-2000%20→%202026-E10600)
![Langues](https://img.shields.io/badge/langues-FR%20%7C%20EN-blue)
![Statut](https://img.shields.io/badge/statut-en%20développement-orange)

![Dernier commit](https://img.shields.io/github/last-commit/pascalmaxime/F1_paddock)
![Taille du dépôt](https://img.shields.io/github/repo-size/pascalmaxime/F1_paddock)
![Langage principal](https://img.shields.io/github/languages/top/pascalmaxime/F1_paddock)

</div>

---

![Course sprint F3 en 3D](docs/course-f3.jpg)

## 📋 Sommaire

- [Les trois modes de jeu](#-les-trois-modes-de-jeu)
- [Le monde du jeu](#-le-monde-du-jeu)
- [Captures](#-captures)
- [Lancer le jeu](#-lancer-le-jeu)
- [Commandes](#-commandes)
- [Organisation du code](#-organisation-du-code)
- [Crédits](#-crédits)

## 🎮 Les trois modes de jeu

| | Mode | Ce que tu fais |
|---|---|---|
| 🚩 | **Directeur de course** | Tu juges les incidents (replay 3D, jauges, barème), tu gères drapeaux et voiture de sécurité, et tu composes les calendriers avec les promoteurs. Tu dois rester crédible face aux écuries, aux pilotes, aux fans et à la FIA. |
| 🧑‍💼 | **Manager** | Tu diriges une écurie de F1, F2 ou F3 : budget, R&D, réglages, stratégie en course, plaidoiries devant les commissaires, et marché des postes (offres, candidatures, chasseur de têtes, négociation). |
| 🏎️ | **Pilote** | Tu fais carrière de la F3 jusqu'à la F1. Tu règles ta voiture, tu prends les décisions en piste (départ, dépassements, défense, arrêts, pluie, consignes d'équipe…), tu négocies tes contrats avec leurs objectifs, et tu votes dans ton écurie avec le team principal, l'usine et ton coéquipier. |

## 🌍 Le monde du jeu

- 📅 **Les vraies saisons, de 2000 à 2026** : pilotes, écuries, calendriers et règlements réels. Après 2026, le monde continue tout seul.
- 🏆 **F2 et F3** se courent en parallèle de la F1, avec leurs propres écuries, transferts et promotions.
- 🔧 **Réglages façon F1 Manager** : 5 curseurs, un schéma de la voiture et 5 comportements (équilibre, freinage, adhérence, motricité, vitesse de pointe). Le retour du pilote précise les zones idéales.
- 🏛️ **Une FIA vivante** : les écuries votent les projets de règlement (avec l'avis des pilotes via la GPDA), et le calendrier évolue d'une saison à l'autre.
- 🌧️ **Moteur de course simulé** : météo, usure des pneus, hybride, incidents, commissaires, voiture de sécurité. Les simulations sont reproductibles à partir d'une graine.
- 💾 Les **sauvegardes** sont faites dans le navigateur.

## 📸 Captures

| Essais libres en 3D | Réglages de la voiture |
|---|---|
| ![Essais libres](docs/essais-3d.jpg) | ![Réglages](docs/reglages.jpg) |

## 🚀 Lancer le jeu

Il faut [Node.js](https://nodejs.org) 20 ou plus.

```bash
git clone https://github.com/pascalmaxime/F1_paddock.git
cd F1_paddock/paddock-manager
npm install
npm run data   # télécharge les saisons 2000 → 2026 depuis Jolpica-F1 (≈ 2 min, une seule fois)
npm run dev    # puis ouvre http://localhost:5173
```

## 🛠️ Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement |
| `npm test` | tests du moteur, de la carrière, des modes et des traductions |
| `npm run check` | vérification des types (Svelte + TypeScript) |
| `npm run build` | build de production dans `dist/` |
| `npm run data` | (re)télécharge les données de course |

## 🗂️ Organisation du code

```
paddock-manager/
├── src/
│   ├── engine/     # moteur de séance : simulation pure, graine reproductible
│   ├── world/      # carrière, saisons, F2/F3, manager, pilote, marché, votes, FIA
│   ├── ui/         # écrans Svelte (menu, hub, week-end, séances, mode pilote)
│   ├── i18n/       # traductions FR / EN
│   └── data/       # tracés des circuits, carte du monde
├── tests/          # Vitest + scénarios Playwright (tests/e2e)
├── scripts/        # récupération et préparation des données
└── public/         # données de course générées (non versionnées)
```

## 🙏 Crédits

- **Données de course** : [Jolpica-F1](https://github.com/jolpica/jolpica-f1), le successeur d'Ergast.
- **Tracés des circuits** : [f1-circuits](https://github.com/bacinger/f1-circuits) de Tomislav Bacinger (licence MIT).
- **Carte du monde** : [Natural Earth](https://www.naturalearthdata.com) via [world-atlas](https://github.com/topojson/world-atlas).
- **3D** : [three.js](https://threejs.org).

Le détail est dans [`paddock-manager/CREDITS.md`](paddock-manager/CREDITS.md).

> ⚠️ Projet personnel et non officiel, sans lien avec la Formule 1, la FIA ou les écuries citées.

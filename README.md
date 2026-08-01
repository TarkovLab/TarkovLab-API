## Overview

**TarkovLab API** is the public GraphQL API behind [tarkovlab.org](https://tarkovlab.org). It serves structured **Escape From Tarkov** game data — achievements, quests, items, traders, hideout crafts, and more — powered by the community-maintained [tarkovdata](https://github.com/TarkovLab/tarkovdata) dataset.

```
https://api.tarkovlab.org/graphql
```

Zero auth. Open CORS. Introspection enabled.

## Local Development

```bash
git clone https://github.com/TarkovLab/tarkovlab.git
cd tarkovlab/tarkovlab-api
npm install
npm start
```

The API starts on `http://localhost:3000` (or `$PORT`).

By default data is fetched from `https://data.tarkovlab.org`; point `DATA_ORIGIN` at a local
tarkovdata instance to develop against local data files:

```bash
DATA_ORIGIN=http://localhost:3101 npm start
```

## Queries

- `achievements`, `achievement(id)`, `achievementsByRarity(rarity)`, `achievementsMeta`
- `maps` — map catalog (SVG files served by tarkovdata)
- `mapData(name)` — full map payload: objectives, extracts, zones, interactables and lights
  projected onto the map SVG (see `data/lighthouse.json` in tarkovdata, produced by
  `npm run build:lighthouse`). Objectives carry `questSlug` linking to the quest page.
- `quests(map, trader)` — all quests (optionally filtered by map/trader)
- `quest(id)` — single quest by its slug id (`shooting-cans`), used by `/quests/:id` pages
- `questByGameId(gameId)` — single quest by its game object id

```graphql
query {
  mapData(name: "Lighthouse") {
    name
    objectiveCount
    objectives { quest questSlug type description zoneId xPct yPct }
    extracts { name faction xPct yPct }
    zones { zoneId xPct yPct outline }
    interactables { label kind }
    lights { name type xPct yPct }
  }
  quest(id: "shooting-cans") {
    id gameId name trader map minPlayerLevel kappa lightkeeper faction experience wiki
    objectives { id type description optional locations { map zoneId xPct yPct world { x y z } outline } }
  }
}
```

## License

MIT &copy; 2026 [TarkovLab](https://github.com/TarkovLab). See [LICENSE](LICENSE).

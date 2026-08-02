const { ApolloServer } = require('@apollo/server');
const { expressMiddleware } = require('@as-integrations/express4');
const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const { tarkovLandingPagePlugin } = require('./tarkovLandingPage');

const DATA_ORIGIN = process.env.DATA_ORIGIN || 'https://data.tarkovlab.org';

// ---------------------
// Data loading (fetched from data.tarkovlab.org, cached in memory)
// ---------------------
let cachedAchievements = null;
let cachedAchievementsGlobal = null;
let cachedMaps = null;
let cachedQuests = null;
let cachedItems = null;
let cachedTraders = null;
let cachedHideout = null;
let cachedItemsById = null;
const cachedMapData = new Map(); // map name -> { data, ts }

function parseAchievements(raw) {
  const parsed = JSON.parse(raw);
  if (parsed?.data?.global) cachedAchievementsGlobal = parsed.data.global;
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.achievements)) return parsed.achievements;
  if (Array.isArray(parsed?.data?.achievements)) return parsed.data.achievements;
  return [];
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

async function loadAchievements() {
  if (cachedAchievements) return cachedAchievements;
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/achievements.json`);
    cachedAchievements = parseAchievements(raw);
    return cachedAchievements;
  } catch {
    cachedAchievements = [];
    return [];
  }
}

async function loadMaps() {
  if (cachedMaps) return cachedMaps;
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/api/maps`);
    cachedMaps = JSON.parse(raw);
    return cachedMaps;
  } catch {
    cachedMaps = { maps: [], attribution: '' };
    return cachedMaps;
  }
}

async function loadQuests() {
  if (cachedQuests) return cachedQuests;
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/quests.json`);
    const parsed = JSON.parse(raw);
    cachedQuests = Array.isArray(parsed) ? parsed : parsed.quests || [];
    return cachedQuests;
  } catch {
    cachedQuests = [];
    return [];
  }
}

async function loadItems() {
  if (cachedItems) return cachedItems;
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/items.json`);
    const parsed = JSON.parse(raw);
    cachedItems = Array.isArray(parsed) ? parsed : parsed.items || [];
    cachedItemsById = new Map(cachedItems.map((i) => [i.id, i]));
    return cachedItems;
  } catch {
    cachedItems = [];
    cachedItemsById = new Map();
    return [];
  }
}

async function withItemDimensions(item) {
  if (!item || !item.id) return item;
  if (!cachedItemsById) await loadItems();
  const full = cachedItemsById.get(item.id);
  if (!full) return item;
  return {
    ...item,
    gameId: item.gameId || full.gameId || null,
    name: item.name || full.name || null,
    shortName: item.shortName || full.shortName || null,
    backgroundColor: item.backgroundColor || full.backgroundColor || null,
    width: item.width != null ? item.width : full.width,
    height: item.height != null ? item.height : full.height,
    imageLink: item.imageLink || full.imageLink || null,
    fallbackIconLink: item.fallbackIconLink || full.fallbackIconLink || null,
    gridImageLink: item.gridImageLink || full.gridImageLink || null,
    image512pxLink: item.image512pxLink || full.image512pxLink || null,
  };
}

async function loadTraders() {
  if (cachedTraders) return cachedTraders;
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/traders.json`);
    const parsed = JSON.parse(raw);
    cachedTraders = Array.isArray(parsed) ? parsed : parsed.traders || [];
    return cachedTraders;
  } catch {
    cachedTraders = [];
    return [];
  }
}

async function loadHideout() {
  if (cachedHideout) return cachedHideout;
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/hideout.json`);
    const parsed = JSON.parse(raw);
    cachedHideout = Array.isArray(parsed) ? parsed : parsed.stations || [];
    return cachedHideout;
  } catch {
    cachedHideout = [];
    return [];
  }
}

const MAP_DATA_TTL = 5 * 60 * 1000;

async function loadMapData(name) {
  const cached = cachedMapData.get(name);
  if (cached && Date.now() - cached.ts < MAP_DATA_TTL) return cached.data;
  try {
    const slug = name.toLowerCase();
    const raw = await fetchJson(`${DATA_ORIGIN}/${slug}.json`);
    const data = JSON.parse(raw);
    cachedMapData.set(name, { data, ts: Date.now() });
    return data;
  } catch {
    const cached = cachedMapData.get(name);
    return cached ? cached.data : null;
  }
}

async function refreshData() {
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/achievements.json`);
    cachedAchievements = parseAchievements(raw);
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Failed to refresh data:`, err.message);
  }
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/api/maps`);
    cachedMaps = JSON.parse(raw);
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Failed to refresh maps:`, err.message);
  }
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/quests.json`);
    const parsed = JSON.parse(raw);
    cachedQuests = Array.isArray(parsed) ? parsed : parsed.quests || [];
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Failed to refresh quests:`, err.message);
  }
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/items.json`);
    const parsed = JSON.parse(raw);
    cachedItems = Array.isArray(parsed) ? parsed : parsed.items || [];
    cachedItemsById = new Map(cachedItems.map((i) => [i.id, i]));
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Failed to refresh items:`, err.message);
  }
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/traders.json`);
    const parsed = JSON.parse(raw);
    cachedTraders = Array.isArray(parsed) ? parsed : parsed.traders || [];
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Failed to refresh traders:`, err.message);
  }
  try {
    const raw = await fetchJson(`${DATA_ORIGIN}/hideout.json`);
    const parsed = JSON.parse(raw);
    cachedHideout = Array.isArray(parsed) ? parsed : parsed.stations || [];
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Failed to refresh hideout:`, err.message);
  }
  for (const [name, entry] of cachedMapData) {
    if (Date.now() - entry.ts >= MAP_DATA_TTL) cachedMapData.delete(name);
  }
}

function startDataRefresh() {
  refreshData();
  setInterval(refreshData, 60_000);
  console.log(`Data will be refreshed every 60 seconds from ${DATA_ORIGIN}`);
}

// ---------------------
// GraphQL Schema
// ---------------------
const typeDefs = `#graphql
  type Achievement {
    id: String!
    name: String!
    description: String
    rarity: String
    normalizedRarity: String
    hidden: Boolean
    imageLink: String
    gameId: String
    category: String
    PvPOnly: Boolean
  }

  type Map {
    name: String!
    file: String!
    url: String!
    credit: String!
    license: String!
    licenseUrl: String!
  }

  type WorldPoint {
    x: Float!
    y: Float!
    z: Float!
  }

  type MapObjective {
    quest: String!
    questId: String
    questSlug: String
    objectiveId: String
    type: String
    description: String
    zoneId: String
    x: Float
    y: Float
    xPct: Float
    yPct: Float
    world: WorldPoint
    level: String
    outline: [[Float!]]
  }

  type MapExtract {
    name: String!
    faction: String
    x: Float
    y: Float
    xPct: Float
    yPct: Float
    world: WorldPoint
    outline: [[Float!]]
  }

  type MapZone {
    zoneId: String!
    x: Float
    y: Float
    xPct: Float
    yPct: Float
    world: WorldPoint
    outline: [[Float!]]
  }

  type MapInteractable {
    id: String!
    label: String
    kind: String
    trigger: String
    x: Float
    y: Float
    xPct: Float
    yPct: Float
    world: WorldPoint
  }

  type MapLight {
    name: String
    type: String
    on: Boolean
    x: Float
    y: Float
    xPct: Float
    yPct: Float
    world: WorldPoint
    color: [Float!]
    intensity: Float
    range: Float
  }

  type MapData {
    map: String!
    name: String!
    svg: String!
    viewBox: [Float!]!
    levels: [String!]!
    objectiveCount: Int!
    objectives: [MapObjective!]!
    extracts: [MapExtract!]!
    zones: [MapZone!]!
    interactables: [MapInteractable!]!
    lights: [MapLight!]!
  }

  type AchievementsMeta {
    wikilink: String
    antifandomLink: String
  }

  type QuestLocation {
    map: String
    zoneId: String
    x: Float
    y: Float
    xPct: Float
    yPct: Float
    world: WorldPoint
    level: String
    outline: [[Float!]]
  }

  type QuestObjective {
    id: String
    type: String
    description: String
    optional: Boolean!
    locations: [QuestLocation!]!
  }

  type QuestNeededItem {
    item: BarterItem!
    count: Float!
    objectiveId: String
    objectiveType: String
    objectiveDescription: String
    foundInRaid: Boolean
  }

  type QuestRewardItem {
    item: BarterItem!
    count: Float!
  }

  type QuestTraderStanding {
    trader: String!
    standing: Float!
    imageLink: String
  }

  type QuestRewardSet {
    items: [QuestRewardItem!]!
    traderStanding: [QuestTraderStanding!]!
    craftUnlocks: [QuestCraftUnlock!]!
    traderUnlocks: [QuestTraderUnlock!]!
    skillLevelRewards: [QuestSkillLevelReward!]!
  }

  type QuestCraftUnlock {
    station: String
    level: Int!
    item: Item!
    count: Int!
  }

  type QuestTraderUnlock {
    id: String
    level: Int!
    item: Item!
    count: Int!
    trader: String
    traderName: String
    traderImageLink: String
  }

  type QuestSkillLevelReward {
    skill: String!
    level: Int!
  }

  type Quest {
    id: String!
    gameId: String
    name: String
    normalizedName: String
    trader: String
    map: String
    minPlayerLevel: Int
    kappa: Boolean!
    lightkeeper: Boolean!
    experience: Int
    wiki: String
    antifandomLink: String
    imageLink: String
    objectives: [QuestObjective!]!
    neededItems: [QuestNeededItem!]!
    startRewards: QuestRewardSet!
    finishRewards: QuestRewardSet!
  }

  type ItemOffer {
    trader: String
    price: Int
    minTraderLevel: Int
    taskUnlock: String
  }

  type NeededForQuest {
    quest: String
    questName: String
    objectiveId: String
    objectiveType: String
    objectiveDescription: String
    count: Float
  }

  type NeededForBarter {
    barter: String
    trader: String
    traderName: String
    minTraderLevel: Int
    count: Float
  }

  type NeededForCraft {
    craft: String
    station: String
    level: Int
    duration: Int
    count: Float
  }

  type ItemNeeds {
    quests: [NeededForQuest!]!
    barters: [NeededForBarter!]!
    crafts: [NeededForCraft!]!
  }

  type ItemVariant {
    id: String!
    name: String
    shortName: String
    isDefault: Boolean!
    isBase: Boolean!
  }

  type Item {
    id: String!
    gameId: String
    name: String
    shortName: String
    backgroundColor: String
    types: [String!]!
    weight: Float
    width: Int
    height: Int
    basePrice: Int
    wikiLink: String
    antifandomLink: String
    imageLink: String
    fallbackIconLink: String
    gridImageLink: String
    image512pxLink: String
    defaultPresetId: String
    baseItemId: String
    variants: [ItemVariant!]!
    sellToTrader: [ItemOffer!]!
    buyFromTrader: [ItemOffer!]!
    neededFor: ItemNeeds!
  }

  type ItemPage {
    total: Int!
    items: [Item!]!
  }

  type BarterItem {
    id: String
    gameId: String
    name: String
    shortName: String
    backgroundColor: String
    imageLink: String
    fallbackIconLink: String
    gridImageLink: String
    image512pxLink: String
    width: Int
    height: Int
    count: Float
  }

  type Barter {
    id: String!
    taskUnlock: String
    minTraderLevel: Int
    restockAmount: Int
    buyLimit: Int
    offeredItem: BarterItem!
    requiredItems: [BarterItem!]!
  }

  type TraderLevel {
    level: Int
    requiredPlayerLevel: Int
    requiredReputation: Float
    payRate: Float
    insuranceRate: Float
  }

  type Trader {
    id: String!
    gameId: String
    name: String!
    imageLink: String
    currency: String
    resetTime: String
    levels: [TraderLevel!]!
    barters: [Barter!]!
  }

  type HideoutItemRequirement {
    item: BarterItem
    count: Float
    foundInRaid: Boolean
  }

  type HideoutStationRequirement {
    station: String
    level: Int
  }

  type HideoutTraderRequirement {
    trader: String
    value: Int
  }

  type HideoutSkillRequirement {
    name: String
    level: Int
  }

  type HideoutLevel {
    level: Int
    constructionTime: Int
    itemRequirements: [HideoutItemRequirement!]!
    stationLevelRequirements: [HideoutStationRequirement!]!
    traderRequirements: [HideoutTraderRequirement!]!
    skillRequirements: [HideoutSkillRequirement!]!
  }

  type HideoutCraft {
    id: String!
    duration: Int
    level: Int
    productItem: BarterItem!
    requiredItems: [BarterItem!]!
  }

  type HideoutStation {
    id: String!
    gameId: String
    name: String!
    imageLink: String
    levels: [HideoutLevel!]!
    crafts: [HideoutCraft!]!
  }

  type Query {
    """Get all achievements"""
    achievements: [Achievement!]!

    """Get a single achievement by its id"""
    achievement(id: String!): Achievement

    """Get achievements filtered by rarity (e.g. \"common\", \"rare\", \"legendary\")"""
    achievementsByRarity(rarity: String!): [Achievement!]!

    """Get achievements metadata (wikilinks, etc.)"""
    achievementsMeta: AchievementsMeta

    """Get all maps"""
    maps: [Map!]!

    """Get full map data (objectives, extracts, zones, interactables, lights) for a map by name"""
    mapData(name: String!): MapData

    """Get all quests, optionally filtered by map or trader"""
    quests(map: String, trader: String): [Quest!]!

    """Get a single quest by its slug id (e.g. \"shooting-cans\")"""
    quest(id: String!): Quest

    """Get a single quest by its game object id"""
    questByGameId(gameId: String!): Quest

    """Get all items, paginated and optionally searched by name/shortName/id"""
    items(search: String, limit: Int = 200, offset: Int = 0): ItemPage!

    """Get a single item by its slug id"""
    item(id: String!): Item

    """Get all traders"""
    traders: [Trader!]!

    """Get a single trader by its slug id (e.g. \"prapor\")"""
    trader(id: String!): Trader

    """Get all hideout stations"""
    hideout: [HideoutStation!]!

    """Get a single hideout station by its slug id (e.g. \"workbench\")"""
    hideoutStation(id: String!): HideoutStation
  }
`;

// ---------------------
// Resolvers
// ---------------------
async function resolveQuestRewardSet(set) {
  if (!set) return { items: [], traderStanding: [], craftUnlocks: [], traderUnlocks: [], skillLevelRewards: [] };
  const items = await Promise.all(
    (set.items || []).map(async (r) => ({
      item: await withItemDimensions(typeof r.item === 'string' ? { id: r.item } : r.item),
      count: r.count,
    })),
  );
  const traders = await loadTraders();
  const traderById = new Map(traders.map((t) => [t.id, t]));
  const stations = await loadHideout();
  const stationsById = new Map(
    (Array.isArray(stations) ? stations : stations.stations || []).map((s) => [s.id, s]),
  );
  const traderStanding = (set.traderStanding || []).map((s) => ({
    trader: s.trader,
    standing: s.standing,
    imageLink: (traderById.get(s.trader) || {}).imageLink || null,
  }));
  const craftUnlocks = await Promise.all(
    (set.craftUnlocks || []).map(async (c) => ({
      station: c.station,
      level: c.level,
      item: await withItemDimensions(typeof c.item === 'string' ? { id: c.item } : c.item),
      count: c.count,
    })),
  );
  const traderUnlocks = await Promise.all(
    (set.traderUnlocks || []).map(async (u) => {
      const trader = traderById.get(u.trader) || {};
      return {
        id: u.id,
        level: u.level,
        item: await withItemDimensions(typeof u.item === 'string' ? { id: u.item } : u.item),
        count: u.count,
        trader: u.trader,
        traderName: trader.name || null,
        traderImageLink: trader.imageLink || null,
      };
    }),
  );
  const skillLevelRewards = (set.skillLevelRewards || []).map((s) => ({
    skill: s.skill,
    level: s.level,
  }));
  return { items, traderStanding, craftUnlocks, traderUnlocks, skillLevelRewards };
}

const resolvers = {
  Query: {
    achievements: async () => await loadAchievements(),
    achievement: async (_, { id }) => {
      const achievements = await loadAchievements();
      return achievements.find((a) => a.id === id) || null;
    },
    achievementsByRarity: async (_, { rarity }) => {
      const achievements = await loadAchievements();
      const target = String(rarity).toLowerCase();
      return achievements.filter(
        (a) => (a.normalizedRarity || String(a.rarity || '').toLowerCase()) === target,
      );
    },
    achievementsMeta: async () => {
      await loadAchievements();
      return cachedAchievementsGlobal || null;
    },
    maps: async () => {
      const data = await loadMaps();
      return data.maps || [];
    },
    mapData: async (_, { name }) => {
      return await loadMapData(name);
    },
    quests: async (_, { map, trader }) => {
      const quests = await loadQuests();
      return quests.filter(
        (q) => (!map || q.map === map) && (!trader || q.trader === trader),
      );
    },
    quest: async (_, { id }) => {
      const quests = await loadQuests();
      return quests.find((q) => q.id === id) || null;
    },
    questByGameId: async (_, { gameId }) => {
      const quests = await loadQuests();
      return quests.find((q) => q.gameId === gameId) || null;
    },
    items: async (_, { search, limit, offset }) => {
      const items = await loadItems();
      const q = String(search || '').toLowerCase().trim();
      const base = items.filter((i) => !i.baseItemId);
      const filtered = q
        ? base.filter(
            (i) =>
              (i.name || '').toLowerCase().includes(q) ||
              (i.shortName || '').toLowerCase().includes(q) ||
              (i.id || '').toLowerCase().includes(q),
          )
        : base;
      return {
        total: filtered.length,
        items: filtered.slice(offset || 0, (offset || 0) + limit),
      };
    },
    item: async (_, { id }) => {
      const items = await loadItems();
      return items.find((i) => i.id === id) || null;
    },
    traders: async () => await loadTraders(),    trader: async (_, { id }) => {
      const traders = await loadTraders();
      return traders.find((t) => t.id === id) || null;
    },
    hideout: async () => await loadHideout(),
    hideoutStation: async (_, { id }) => {
      const stations = await loadHideout();
      return stations.find((s) => s.id === id) || null;
    },
  },
  Item: {
    variants: async (item) => {
      const items = await loadItems();
      const byId = new Map(items.map((i) => [i.id, i]));
      const base = item.baseItemId ? byId.get(item.baseItemId) || item : item;
      const presetIds = Array.isArray(base.variants) ? base.variants : [];
      const list = [];
      for (const pid of presetIds) {
        const p = byId.get(pid);
        if (!p) continue;
        list.push({
          id: p.id,
          name: p.name || null,
          shortName: p.shortName || null,
          isDefault: p.id === base.defaultPresetId,
          isBase: false,
        });
      }
      list.push({
        id: base.id,
        name: base.name || null,
        shortName: base.shortName || null,
        isDefault: false,
        isBase: true,
      });
      return list;
    },
  },
  Quest: {
    neededItems: async (quest) => {
      const items = await loadItems();
      const result = [];
      for (const item of items) {
        const entries = (item.neededFor && item.neededFor.quests) || [];
        for (const entry of entries) {
          if (entry.quest !== quest.id) continue;
          const desc = String(entry.objectiveDescription || '');
          if (entry.objectiveType === 'sellItem') continue;
          if (/\bany\b/i.test(desc)) continue;
          const fir = entry.foundInRaid != null 
            ? !!entry.foundInRaid 
            : (entry.objectiveType === 'findItem' || entry.objectiveType === 'handoverItem' || /found in raid|in raid/i.test(desc));
          result.push({
            item: {
              id: item.id,
              gameId: item.gameId,
              name: item.name,
              shortName: item.shortName,
              backgroundColor: item.backgroundColor,
              imageLink: item.imageLink,
              fallbackIconLink: item.fallbackIconLink,
              gridImageLink: item.gridImageLink,
              image512pxLink: item.image512pxLink,
              width: item.width,
              height: item.height,
            },
            count: entry.count,
            objectiveId: entry.objectiveId,
            objectiveType: entry.objectiveType,
            objectiveDescription: entry.objectiveDescription,
            foundInRaid: fir,
          });
        }
      }
      return result;
    },
    startRewards: async (quest) => resolveQuestRewardSet(quest.startRewards),
    finishRewards: async (quest) => resolveQuestRewardSet(quest.finishRewards),
  },
  Barter: {
    offeredItem: (barter) => withItemDimensions(barter.offeredItem),
    requiredItems: (barter) =>
      Promise.all((barter.requiredItems || []).map(withItemDimensions)),
  },
  HideoutLevel: {
    itemRequirements: (level) =>
      Promise.all(
        (level.itemRequirements || []).map(async (req) => ({
          ...req,
          item: await withItemDimensions(req.item),
        })),
      ),
  },
  HideoutCraft: {
    productItem: (craft) => withItemDimensions(craft.productItem),
    requiredItems: (craft) =>
      Promise.all((craft.requiredItems || []).map(withItemDimensions)),
  },
};

// ---------------------
// Server bootstrap
// ---------------------
async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  const server = new ApolloServer({
    typeDefs,
    resolvers,
    introspection: true,
    plugins: [tarkovLandingPagePlugin],
  });

  await server.start();

  app.use(express.static(path.join(__dirname)));

  // Proxy /achievements.json to data.tarkovlab.org
  app.get('/achievements.json', async (_req, res) => {
    try {
      const raw = await fetchJson(`${DATA_ORIGIN}/achievements.json`);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(200).send(raw);
    } catch {
      res.status(502).json({ error: 'Failed to fetch from data.tarkovlab.org' });
    }
  });

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'OK' });
  });

  app.use(
    '/graphql',
    cors(),
    express.json(),
    expressMiddleware(server),
  );

  app.get('/', (_req, res) => {
    res.redirect('/graphql');
  });

  startDataRefresh();

  const PORT = process.env.PORT || 3000;
  httpServer.listen(PORT, () => {
    console.log(`Server ready at http://localhost:${PORT}/graphql`);
    console.log(`Proxy /achievements.json -> ${DATA_ORIGIN}/achievements.json`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

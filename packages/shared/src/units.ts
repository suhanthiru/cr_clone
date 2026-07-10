import type { BehaviorFlags } from './modifiers.js';
import { DECK_SIZE } from './constants.js';

export type Archetype =
  | 'tank'
  | 'swarm'
  | 'ranged'
  | 'flying'
  | 'splash'
  | 'siege'
  | 'building'
  | 'spell';

export type TargetingRule = 'ground' | 'air' | 'buildings-only' | 'any';

export interface VisualDescriptor {
  shape: 'circle' | 'square' | 'triangle' | 'diamond';
  color: string;
  icon: string; // emoji, rendered on the canvas token
}

export interface SpellEffect {
  radius: number; // arena units
  damage: number; // full damage to units in radius
  towerDamageFactor?: number; // spells hit towers softer, CR-style (default 0.35)
  slowMs?: number; // if set, slows affected enemy units for this long
}

export interface SpawnerConfig {
  unitDefId: string;
  count: number;
  intervalMs: number;
}

export interface UnitDefinition {
  id: string;
  name: string;
  archetype: Archetype;
  cost: number;
  hp: number;
  damage: number;
  attackSpeed: number; // attacks per second
  moveSpeed: number; // arena units per second (0 for buildings)
  range: number; // arena units
  targeting: TargetingRule; // what this unit is *allowed to attack*
  flying: boolean;
  spawnCount: number; // >1 for swarm units
  splashRadius?: number; // arena units; presence implies AoE damage
  innate?: BehaviorFlags; // built-in behaviors (frost units slow, etc.); modifiers stack on top
  building?: boolean; // stationary structure; valid target for buildings-only units
  lifetimeMs?: number; // buildings decay to death over this duration
  spawns?: SpawnerConfig; // spawner buildings produce units on an interval
  spell?: SpellEffect; // spell cards resolve instantly and spawn nothing
  visual: VisualDescriptor;
}

/**
 * The full elemental roster. Five elements color the theme: Ember (red),
 * Frost (blue), Storm (violet), Stone (brown), Shadow (dark green).
 * All balance is expressed relative to: side tower 1000 HP / king 1700 HP,
 * and the anchor stat-lines of the original Phase 1 eight.
 */
export const UNITS: readonly UnitDefinition[] = [
  // ── Tanks / bruisers ──────────────────────────────────────────────
  {
    id: 'brawler', name: 'Brawler', archetype: 'tank', cost: 4,
    hp: 620, damage: 55, attackSpeed: 1.1, moveSpeed: 1.4, range: 0.8,
    targeting: 'ground', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#c0463e', icon: '🛡️' },
  },
  {
    id: 'juggernaut', name: 'Juggernaut', archetype: 'tank', cost: 6,
    hp: 1450, damage: 90, attackSpeed: 0.8, moveSpeed: 1.0, range: 0.9,
    targeting: 'ground', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#7a2f2a', icon: '🗿' },
  },
  {
    id: 'stone_colossus', name: 'Stone Colossus', archetype: 'tank', cost: 7,
    hp: 2100, damage: 120, attackSpeed: 0.7, moveSpeed: 0.8, range: 1.0,
    targeting: 'ground', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#8a6f4d', icon: '⛰️' },
  },
  {
    id: 'frost_golem', name: 'Frost Golem', archetype: 'tank', cost: 5,
    hp: 1100, damage: 60, attackSpeed: 0.9, moveSpeed: 1.1, range: 0.9,
    targeting: 'ground', flying: false, spawnCount: 1,
    innate: { slowOnHit: 0.3 },
    visual: { shape: 'square', color: '#5b9bd5', icon: '🧊' },
  },
  {
    id: 'ember_bruiser', name: 'Ember Bruiser', archetype: 'tank', cost: 4,
    hp: 700, damage: 70, attackSpeed: 1.2, moveSpeed: 1.5, range: 0.8,
    targeting: 'ground', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#e06636', icon: '🔥' },
  },
  {
    id: 'thorn_beast', name: 'Thorn Beast', archetype: 'tank', cost: 5,
    hp: 950, damage: 75, attackSpeed: 1.0, moveSpeed: 1.2, range: 0.9,
    targeting: 'any', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#5c8a4d', icon: '🌵' },
  },

  // ── Swarms ────────────────────────────────────────────────────────
  {
    id: 'pixies', name: 'Pixies', archetype: 'swarm', cost: 3,
    hp: 85, damage: 40, attackSpeed: 1.8, moveSpeed: 2.2, range: 0.6,
    targeting: 'ground', flying: false, spawnCount: 3,
    visual: { shape: 'circle', color: '#6fbf73', icon: '🐜' },
  },
  {
    id: 'skirmishers', name: 'Skirmishers', archetype: 'swarm', cost: 3,
    hp: 70, damage: 45, attackSpeed: 1.5, moveSpeed: 1.8, range: 3.5,
    targeting: 'any', flying: false, spawnCount: 2,
    visual: { shape: 'circle', color: '#4f9e5c', icon: '🏹' },
  },
  {
    id: 'ember_imps', name: 'Ember Imps', archetype: 'swarm', cost: 2,
    hp: 60, damage: 32, attackSpeed: 1.8, moveSpeed: 2.4, range: 0.6,
    targeting: 'ground', flying: false, spawnCount: 3,
    visual: { shape: 'circle', color: '#e06636', icon: '👺' },
  },
  {
    id: 'frost_sprites', name: 'Frost Sprites', archetype: 'swarm', cost: 3,
    hp: 55, damage: 25, attackSpeed: 1.6, moveSpeed: 2.0, range: 1.8,
    targeting: 'any', flying: false, spawnCount: 4,
    innate: { slowOnHit: 0.3 },
    visual: { shape: 'circle', color: '#8fc7ee', icon: '❄️' },
  },
  {
    id: 'stone_pups', name: 'Stone Pups', archetype: 'swarm', cost: 4,
    hp: 170, damage: 45, attackSpeed: 1.3, moveSpeed: 1.7, range: 0.7,
    targeting: 'ground', flying: false, spawnCount: 3,
    visual: { shape: 'circle', color: '#8a6f4d', icon: '🐗' },
  },
  {
    id: 'storm_rats', name: 'Storm Rats', archetype: 'swarm', cost: 5,
    hp: 70, damage: 38, attackSpeed: 2.0, moveSpeed: 2.6, range: 0.6,
    targeting: 'ground', flying: false, spawnCount: 6,
    visual: { shape: 'circle', color: '#8a5fc0', icon: '🐭' },
  },

  // ── Ranged / support ─────────────────────────────────────────────
  {
    id: 'longbow', name: 'Longbow', archetype: 'ranged', cost: 4,
    hp: 250, damage: 95, attackSpeed: 1.0, moveSpeed: 1.2, range: 5.5,
    targeting: 'any', flying: false, spawnCount: 1,
    visual: { shape: 'triangle', color: '#3f7fbf', icon: '🎯' },
  },
  {
    id: 'ember_archer', name: 'Ember Archer', archetype: 'ranged', cost: 3,
    hp: 180, damage: 70, attackSpeed: 1.1, moveSpeed: 1.3, range: 5.0,
    targeting: 'any', flying: false, spawnCount: 1,
    visual: { shape: 'triangle', color: '#e06636', icon: '🏹' },
  },
  {
    id: 'frost_marksman', name: 'Frost Marksman', archetype: 'ranged', cost: 4,
    hp: 200, damage: 80, attackSpeed: 0.9, moveSpeed: 1.2, range: 6.0,
    targeting: 'any', flying: false, spawnCount: 1,
    innate: { slowOnHit: 0.3 },
    visual: { shape: 'triangle', color: '#5b9bd5', icon: '🧣' },
  },
  {
    id: 'storm_javelin', name: 'Storm Javelin', archetype: 'ranged', cost: 5,
    hp: 260, damage: 130, attackSpeed: 0.7, moveSpeed: 1.1, range: 6.5,
    targeting: 'any', flying: false, spawnCount: 1,
    visual: { shape: 'triangle', color: '#8a5fc0', icon: '🔱' },
  },
  {
    id: 'shadow_dart', name: 'Shadow Dart', archetype: 'ranged', cost: 2,
    hp: 120, damage: 55, attackSpeed: 1.4, moveSpeed: 1.6, range: 4.5,
    targeting: 'any', flying: false, spawnCount: 1,
    visual: { shape: 'triangle', color: '#3d5c45', icon: '🗡️' },
  },
  {
    id: 'crystal_sage', name: 'Crystal Sage', archetype: 'ranged', cost: 6,
    hp: 300, damage: 105, attackSpeed: 1.0, moveSpeed: 1.0, range: 5.5,
    targeting: 'any', flying: false, spawnCount: 1,
    visual: { shape: 'triangle', color: '#b085d8', icon: '🔮' },
  },

  // ── Flying ────────────────────────────────────────────────────────
  {
    id: 'wisp', name: 'Wisp', archetype: 'flying', cost: 2,
    hp: 110, damage: 35, attackSpeed: 1.6, moveSpeed: 2.6, range: 1.5,
    targeting: 'any', flying: true, spawnCount: 1,
    visual: { shape: 'circle', color: '#e0d060', icon: '✨' },
  },
  {
    id: 'griffin', name: 'Griffin', archetype: 'flying', cost: 5,
    hp: 480, damage: 70, attackSpeed: 1.0, moveSpeed: 1.6, range: 1.2,
    targeting: 'any', flying: true, spawnCount: 1,
    visual: { shape: 'triangle', color: '#d0a030', icon: '🦅' },
  },
  {
    id: 'ember_drake', name: 'Ember Drake', archetype: 'flying', cost: 4,
    hp: 380, damage: 55, attackSpeed: 1.0, moveSpeed: 1.7, range: 2.0,
    targeting: 'any', flying: true, spawnCount: 1, splashRadius: 1.5,
    visual: { shape: 'triangle', color: '#e06636', icon: '🐉' },
  },
  {
    id: 'frost_owl', name: 'Frost Owl', archetype: 'flying', cost: 3,
    hp: 240, damage: 45, attackSpeed: 1.2, moveSpeed: 2.0, range: 1.8,
    targeting: 'any', flying: true, spawnCount: 1,
    innate: { slowOnHit: 0.3 },
    visual: { shape: 'circle', color: '#8fc7ee', icon: '🦉' },
  },
  {
    id: 'storm_wyvern', name: 'Storm Wyvern', archetype: 'flying', cost: 6,
    hp: 650, damage: 95, attackSpeed: 0.9, moveSpeed: 1.5, range: 1.4,
    targeting: 'any', flying: true, spawnCount: 1,
    visual: { shape: 'triangle', color: '#8a5fc0', icon: '🌩️' },
  },
  {
    id: 'shade_wraith', name: 'Shade Wraith', archetype: 'flying', cost: 5,
    hp: 420, damage: 90, attackSpeed: 1.1, moveSpeed: 2.2, range: 1.0,
    targeting: 'ground', flying: true, spawnCount: 1,
    visual: { shape: 'circle', color: '#3d5c45', icon: '👻' },
  },

  // ── Splash / area damage ─────────────────────────────────────────
  {
    id: 'stormcaller', name: 'Stormcaller', archetype: 'splash', cost: 5,
    hp: 300, damage: 60, attackSpeed: 1.2, moveSpeed: 1.1, range: 4.5,
    targeting: 'any', flying: false, spawnCount: 1, splashRadius: 2.2,
    visual: { shape: 'diamond', color: '#8a5fc0', icon: '⚡' },
  },
  {
    id: 'ember_mage', name: 'Ember Mage', archetype: 'splash', cost: 4,
    hp: 260, damage: 55, attackSpeed: 1.1, moveSpeed: 1.2, range: 4.0,
    targeting: 'any', flying: false, spawnCount: 1, splashRadius: 1.8,
    visual: { shape: 'diamond', color: '#e06636', icon: '🧙' },
  },
  {
    id: 'frost_witch', name: 'Frost Witch', archetype: 'splash', cost: 5,
    hp: 300, damage: 50, attackSpeed: 1.0, moveSpeed: 1.1, range: 4.5,
    targeting: 'any', flying: false, spawnCount: 1, splashRadius: 2.0,
    innate: { slowOnHit: 0.3 },
    visual: { shape: 'diamond', color: '#5b9bd5', icon: '🧝' },
  },
  {
    id: 'magma_brute', name: 'Magma Brute', archetype: 'splash', cost: 6,
    hp: 900, damage: 80, attackSpeed: 0.9, moveSpeed: 1.1, range: 1.0,
    targeting: 'ground', flying: false, spawnCount: 1, splashRadius: 1.6,
    visual: { shape: 'diamond', color: '#c0463e', icon: '🌋' },
  },
  {
    id: 'storm_herald', name: 'Storm Herald', archetype: 'splash', cost: 7,
    hp: 500, damage: 90, attackSpeed: 0.8, moveSpeed: 1.0, range: 5.0,
    targeting: 'any', flying: false, spawnCount: 1, splashRadius: 2.5,
    visual: { shape: 'diamond', color: '#6a3fa0', icon: '🌀' },
  },
  {
    id: 'grove_druid', name: 'Grove Druid', archetype: 'splash', cost: 5,
    hp: 350, damage: 45, attackSpeed: 1.2, moveSpeed: 1.2, range: 3.5,
    targeting: 'any', flying: false, spawnCount: 1, splashRadius: 2.0,
    innate: { lifesteal: 0.15 },
    visual: { shape: 'diamond', color: '#5c8a4d', icon: '🌿' },
  },

  // ── Siege / win conditions (buildings-only targeting) ────────────
  {
    id: 'battering_ram', name: 'Battering Ram', archetype: 'siege', cost: 4,
    hp: 800, damage: 140, attackSpeed: 0.9, moveSpeed: 1.6, range: 0.8,
    targeting: 'buildings-only', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#a0783c', icon: '🐏' },
  },
  {
    id: 'ember_bomber', name: 'Ember Bomber', archetype: 'siege', cost: 3,
    hp: 350, damage: 100, attackSpeed: 1.0, moveSpeed: 1.4, range: 0.8,
    targeting: 'buildings-only', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#e06636', icon: '💣' },
  },
  {
    id: 'stone_ballista', name: 'Stone Ballista', archetype: 'siege', cost: 6,
    hp: 550, damage: 90, attackSpeed: 0.8, moveSpeed: 0.7, range: 6.0,
    targeting: 'buildings-only', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#8a6f4d', icon: '🏯' },
  },
  {
    id: 'shadow_saboteur', name: 'Shadow Saboteur', archetype: 'siege', cost: 2,
    hp: 200, damage: 70, attackSpeed: 1.2, moveSpeed: 2.2, range: 0.7,
    targeting: 'buildings-only', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#3d5c45', icon: '🥷' },
  },
  {
    id: 'war_mammoth', name: 'War Mammoth', archetype: 'siege', cost: 7,
    hp: 1900, damage: 180, attackSpeed: 0.6, moveSpeed: 0.9, range: 1.0,
    targeting: 'buildings-only', flying: false, spawnCount: 1,
    visual: { shape: 'square', color: '#7a5c3a', icon: '🦣' },
  },

  // ── Defensive buildings (stationary, decay over lifetime) ────────
  {
    id: 'watch_pylon', name: 'Watch Pylon', archetype: 'building', cost: 3,
    hp: 600, damage: 70, attackSpeed: 1.2, moveSpeed: 0, range: 5.5,
    targeting: 'any', flying: false, spawnCount: 1,
    building: true, lifetimeMs: 30_000,
    visual: { shape: 'square', color: '#d0a030', icon: '🗼' },
  },
  {
    id: 'ember_brazier', name: 'Ember Brazier', archetype: 'building', cost: 4,
    hp: 500, damage: 0, attackSpeed: 0, moveSpeed: 0, range: 0,
    targeting: 'ground', flying: false, spawnCount: 1,
    building: true, lifetimeMs: 40_000,
    spawns: { unitDefId: 'ember_imps', count: 2, intervalMs: 10_000 },
    visual: { shape: 'square', color: '#e06636', icon: '🕯️' },
  },
  {
    id: 'frost_obelisk', name: 'Frost Obelisk', archetype: 'building', cost: 4,
    hp: 550, damage: 45, attackSpeed: 1.0, moveSpeed: 0, range: 5.0,
    targeting: 'any', flying: false, spawnCount: 1,
    building: true, lifetimeMs: 30_000,
    innate: { slowOnHit: 0.3 },
    visual: { shape: 'square', color: '#5b9bd5', icon: '🧊' },
  },
  {
    id: 'stone_bastion', name: 'Stone Bastion', archetype: 'building', cost: 5,
    hp: 1400, damage: 0, attackSpeed: 0, moveSpeed: 0, range: 0,
    targeting: 'ground', flying: false, spawnCount: 1,
    building: true, lifetimeMs: 30_000,
    visual: { shape: 'square', color: '#8a6f4d', icon: '🧱' },
  },
  {
    id: 'storm_spire', name: 'Storm Spire', archetype: 'building', cost: 6,
    hp: 500, damage: 110, attackSpeed: 0.8, moveSpeed: 0, range: 6.5,
    targeting: 'any', flying: false, spawnCount: 1,
    building: true, lifetimeMs: 35_000,
    visual: { shape: 'square', color: '#8a5fc0', icon: '⛩️' },
  },

  // ── Spells (instant, castable anywhere) ──────────────────────────
  {
    id: 'ember_burst', name: 'Ember Burst', archetype: 'spell', cost: 4,
    hp: 0, damage: 0, attackSpeed: 0, moveSpeed: 0, range: 0,
    targeting: 'any', flying: false, spawnCount: 0,
    spell: { radius: 2.5, damage: 320 },
    visual: { shape: 'circle', color: '#e06636', icon: '☄️' },
  },
  {
    id: 'static_snap', name: 'Static Snap', archetype: 'spell', cost: 2,
    hp: 0, damage: 0, attackSpeed: 0, moveSpeed: 0, range: 0,
    targeting: 'any', flying: false, spawnCount: 0,
    spell: { radius: 1.8, damage: 120, slowMs: 1_500 },
    visual: { shape: 'circle', color: '#8a5fc0', icon: '⚡' },
  },
  {
    id: 'frost_nova', name: 'Frost Nova', archetype: 'spell', cost: 3,
    hp: 0, damage: 0, attackSpeed: 0, moveSpeed: 0, range: 0,
    targeting: 'any', flying: false, spawnCount: 0,
    spell: { radius: 3.0, damage: 60, slowMs: 4_000 },
    visual: { shape: 'circle', color: '#8fc7ee', icon: '❄️' },
  },
  {
    id: 'meteor', name: 'Meteor', archetype: 'spell', cost: 6,
    hp: 0, damage: 0, attackSpeed: 0, moveSpeed: 0, range: 0,
    targeting: 'any', flying: false, spawnCount: 0,
    spell: { radius: 2.2, damage: 550, towerDamageFactor: 0.4 },
    visual: { shape: 'circle', color: '#c0463e', icon: '🌠' },
  },
  {
    id: 'shadow_hex', name: 'Shadow Hex', archetype: 'spell', cost: 3,
    hp: 0, damage: 0, attackSpeed: 0, moveSpeed: 0, range: 0,
    targeting: 'any', flying: false, spawnCount: 0,
    spell: { radius: 2.5, damage: 180 },
    visual: { shape: 'circle', color: '#3d5c45', icon: '🕸️' },
  },
];

export function getUnitDefinition(id: string): UnitDefinition {
  const def = UNITS.find((u) => u.id === id);
  if (!def) throw new Error(`Unknown unit id: ${id}`);
  return def;
}

export const STARTER_DECK: readonly string[] = [
  'brawler',
  'pixies',
  'longbow',
  'wisp',
  'stormcaller',
  'skirmishers',
  'juggernaut',
  'griffin',
];

/** Validates a player-submitted deck: exactly DECK_SIZE distinct, known unit ids. */
export function validateDeck(deck: readonly string[]): { ok: true } | { ok: false; error: string } {
  if (deck.length !== DECK_SIZE) return { ok: false, error: `Deck must have exactly ${DECK_SIZE} cards.` };
  if (new Set(deck).size !== deck.length) return { ok: false, error: 'Deck cannot contain duplicates.' };
  for (const id of deck) {
    if (!UNITS.some((u) => u.id === id)) return { ok: false, error: `Unknown card: ${id}` };
  }
  return { ok: true };
}

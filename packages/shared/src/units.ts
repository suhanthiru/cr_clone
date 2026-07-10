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

export interface UnitDefinition {
  id: string;
  name: string;
  archetype: Archetype;
  cost: number;
  hp: number;
  damage: number;
  attackSpeed: number; // attacks per second
  moveSpeed: number; // arena units per second
  range: number; // arena units
  targeting: TargetingRule; // what this unit is *allowed to attack*
  flying: boolean;
  spawnCount: number; // >1 for swarm units
  splashRadius?: number; // arena units; presence implies AoE damage
  visual: VisualDescriptor;
}

export const UNITS: readonly UnitDefinition[] = [
  {
    id: 'brawler',
    name: 'Brawler',
    archetype: 'tank',
    cost: 4,
    hp: 620,
    damage: 55,
    attackSpeed: 1.1,
    moveSpeed: 1.4,
    range: 0.8,
    targeting: 'ground',
    flying: false,
    spawnCount: 1,
    visual: { shape: 'square', color: '#c0463e', icon: '🛡️' },
  },
  {
    id: 'juggernaut',
    name: 'Juggernaut',
    archetype: 'tank',
    cost: 6,
    hp: 1450,
    damage: 90,
    attackSpeed: 0.8,
    moveSpeed: 1.0,
    range: 0.9,
    targeting: 'ground',
    flying: false,
    spawnCount: 1,
    visual: { shape: 'square', color: '#7a2f2a', icon: '🗿' },
  },
  {
    id: 'pixies',
    name: 'Pixies',
    archetype: 'swarm',
    cost: 3,
    hp: 85,
    damage: 40,
    attackSpeed: 1.8,
    moveSpeed: 2.2,
    range: 0.6,
    targeting: 'ground',
    flying: false,
    spawnCount: 3,
    visual: { shape: 'circle', color: '#6fbf73', icon: '🐜' },
  },
  {
    id: 'skirmishers',
    name: 'Skirmishers',
    archetype: 'swarm',
    cost: 3,
    hp: 70,
    damage: 45,
    attackSpeed: 1.5,
    moveSpeed: 1.8,
    range: 3.5,
    targeting: 'any',
    flying: false,
    spawnCount: 2,
    visual: { shape: 'circle', color: '#4f9e5c', icon: '🏹' },
  },
  {
    id: 'longbow',
    name: 'Longbow',
    archetype: 'ranged',
    cost: 4,
    hp: 250,
    damage: 95,
    attackSpeed: 1.0,
    moveSpeed: 1.2,
    range: 5.5,
    targeting: 'any',
    flying: false,
    spawnCount: 1,
    visual: { shape: 'triangle', color: '#3f7fbf', icon: '🎯' },
  },
  {
    id: 'stormcaller',
    name: 'Stormcaller',
    archetype: 'splash',
    cost: 5,
    hp: 300,
    damage: 60,
    attackSpeed: 1.2,
    moveSpeed: 1.1,
    range: 4.5,
    targeting: 'any',
    flying: false,
    spawnCount: 1,
    splashRadius: 2.2,
    visual: { shape: 'diamond', color: '#8a5fc0', icon: '⚡' },
  },
  {
    id: 'wisp',
    name: 'Wisp',
    archetype: 'flying',
    cost: 2,
    hp: 110,
    damage: 35,
    attackSpeed: 1.6,
    moveSpeed: 2.6,
    range: 1.5,
    targeting: 'any',
    flying: true,
    spawnCount: 1,
    visual: { shape: 'circle', color: '#e0d060', icon: '✨' },
  },
  {
    id: 'griffin',
    name: 'Griffin',
    archetype: 'flying',
    cost: 5,
    hp: 480,
    damage: 70,
    attackSpeed: 1.0,
    moveSpeed: 1.6,
    range: 1.2,
    targeting: 'any',
    flying: true,
    spawnCount: 1,
    visual: { shape: 'triangle', color: '#d0a030', icon: '🦅' },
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

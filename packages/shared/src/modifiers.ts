import type { UnitDefinition, Archetype } from './units.js';

export type ModifierTarget = 'all' | `archetype:${Archetype}` | `unit:${string}`;

export type ModifierTransform =
  | {
      type: 'stat_multiplier';
      target: ModifierTarget;
      stat: 'damage' | 'hp' | 'moveSpeed' | 'attackSpeed' | 'range';
      op: 'multiply' | 'add';
      value: number;
    }
  | {
      type: 'add_behavior';
      target: ModifierTarget;
      behavior: 'splash' | 'lifesteal' | 'shield' | 'slow_on_hit';
      magnitude?: number;
    }
  | {
      type: 'economy';
      effect: 'elixir_regen_multiplier' | 'starting_bonus';
      value: number;
    };

export interface ModifierDefinition {
  id: string;
  name: string;
  description: string;
  rarity: 'common' | 'rare' | 'epic';
  transform: ModifierTransform;
}

/** Behavior flags a unit can accumulate from stacked modifiers. */
export interface BehaviorFlags {
  splash?: number; // radius
  lifesteal?: number; // fraction of damage dealt healed
  shield?: number; // flat shield hp, refills are out of scope for v1
  slowOnHit?: number; // fraction moveSpeed reduction applied to target on hit
}

export interface EffectiveUnitStats {
  hp: number;
  damage: number;
  attackSpeed: number;
  moveSpeed: number;
  range: number;
  behaviors: BehaviorFlags;
}

function matchesTarget(unit: UnitDefinition, target: ModifierTarget): boolean {
  if (target === 'all') return true;
  if (target.startsWith('archetype:')) return unit.archetype === target.slice('archetype:'.length);
  if (target.startsWith('unit:')) return unit.id === target.slice('unit:'.length);
  return false;
}

/**
 * Folds a unit's base stats through a player's active modifier stack.
 * This is the single mechanism that lets the roster scale without per-unit
 * special-case code: authoring a modifier is normally just a data entry here.
 */
export function computeEffectiveStats(
  unit: UnitDefinition,
  activeModifiers: readonly ModifierDefinition[]
): EffectiveUnitStats {
  const stats: EffectiveUnitStats = {
    hp: unit.hp,
    damage: unit.damage,
    attackSpeed: unit.attackSpeed,
    moveSpeed: unit.moveSpeed,
    range: unit.range,
    // Innate behaviors (e.g. a frost unit's natural slow-on-hit) seed the flags;
    // modifiers stack on top through the same mechanism.
    behaviors: {
      ...(unit.splashRadius ? { splash: unit.splashRadius } : {}),
      ...(unit.innate ?? {}),
    },
  };

  for (const modifier of activeModifiers) {
    const t = modifier.transform;
    if (t.type === 'stat_multiplier') {
      if (!matchesTarget(unit, t.target)) continue;
      const current = stats[t.stat];
      stats[t.stat] = t.op === 'multiply' ? current * t.value : current + t.value;
    } else if (t.type === 'add_behavior') {
      if (!matchesTarget(unit, t.target)) continue;
      switch (t.behavior) {
        case 'splash':
          stats.behaviors.splash = Math.max(stats.behaviors.splash ?? 0, t.magnitude ?? 1.5);
          break;
        case 'lifesteal':
          stats.behaviors.lifesteal = (stats.behaviors.lifesteal ?? 0) + (t.magnitude ?? 0.2);
          break;
        case 'shield':
          stats.behaviors.shield = (stats.behaviors.shield ?? 0) + (t.magnitude ?? 100);
          break;
        case 'slow_on_hit':
          stats.behaviors.slowOnHit = Math.max(stats.behaviors.slowOnHit ?? 0, t.magnitude ?? 0.3);
          break;
      }
    }
    // 'economy' transforms are applied at the player level (elixir regen), not per-unit; see match.ts.
  }

  return stats;
}

export const MODIFIERS: readonly ModifierDefinition[] = [
  {
    id: 'iron_hide',
    name: 'Iron Hide',
    description: 'All units +25% HP.',
    rarity: 'common',
    transform: { type: 'stat_multiplier', target: 'all', stat: 'hp', op: 'multiply', value: 1.25 },
  },
  {
    id: 'sharpened_edges',
    name: 'Sharpened Edges',
    description: 'All units +20% damage.',
    rarity: 'common',
    transform: { type: 'stat_multiplier', target: 'all', stat: 'damage', op: 'multiply', value: 1.2 },
  },
  {
    id: 'swarm_frenzy',
    name: 'Swarm Frenzy',
    description: 'Swarm units +35% attack speed.',
    rarity: 'rare',
    transform: {
      type: 'stat_multiplier',
      target: 'archetype:swarm',
      stat: 'attackSpeed',
      op: 'multiply',
      value: 1.35,
    },
  },
  {
    id: 'tank_bulwark',
    name: 'Bulwark',
    description: 'Tanks gain a 250 HP shield.',
    rarity: 'rare',
    transform: { type: 'add_behavior', target: 'archetype:tank', behavior: 'shield', magnitude: 250 },
  },
  {
    id: 'ranged_overcharge',
    name: 'Overcharge',
    description: 'Ranged units +30% range.',
    rarity: 'rare',
    transform: { type: 'stat_multiplier', target: 'archetype:ranged', stat: 'range', op: 'multiply', value: 1.3 },
  },
  {
    id: 'vampiric_touch',
    name: 'Vampiric Touch',
    description: 'All units heal 20% of damage dealt.',
    rarity: 'epic',
    transform: { type: 'add_behavior', target: 'all', behavior: 'lifesteal', magnitude: 0.2 },
  },
  {
    id: 'blast_wave',
    name: 'Blast Wave',
    description: 'Splash units deal splash damage to a wider radius.',
    rarity: 'epic',
    transform: { type: 'add_behavior', target: 'archetype:splash', behavior: 'splash', magnitude: 3.2 },
  },
  {
    id: 'frost_touch',
    name: 'Frost Touch',
    description: 'All units slow their target on hit.',
    rarity: 'epic',
    transform: { type: 'add_behavior', target: 'all', behavior: 'slow_on_hit', magnitude: 0.3 },
  },
  {
    id: 'elixir_surge',
    name: 'Elixir Surge',
    description: 'Elixir regenerates 25% faster.',
    rarity: 'rare',
    transform: { type: 'economy', effect: 'elixir_regen_multiplier', value: 1.25 },
  },
  {
    id: 'flight_school',
    name: 'Flight School',
    description: 'Flying units +25% move speed.',
    rarity: 'common',
    transform: { type: 'stat_multiplier', target: 'archetype:flying', stat: 'moveSpeed', op: 'multiply', value: 1.25 },
  },
];

export function getModifierDefinition(id: string): ModifierDefinition {
  const def = MODIFIERS.find((m) => m.id === id);
  if (!def) throw new Error(`Unknown modifier id: ${id}`);
  return def;
}

/**
 * Rolls `count` distinct modifier options for a player. Modifiers the player
 * already owns may be offered again — stacking the same buff twice is legal and
 * very much in the spirit of chaos. Returns [] when the player is at the cap
 * (their pick phase auto-resolves as "no offer").
 */
export function rollModifierOffers(
  activeModifiers: readonly ModifierDefinition[],
  maxActive: number,
  count = 2,
  rng: () => number = Math.random
): ModifierDefinition[] {
  if (activeModifiers.length >= maxActive) return [];
  const pool = [...MODIFIERS];
  const picked: ModifierDefinition[] = [];
  while (picked.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

import { describe, expect, it } from 'vitest';
import { computeEffectiveStats } from './modifiers.js';
import { getUnitDefinition } from './units.js';
import type { ModifierDefinition } from './modifiers.js';

describe('computeEffectiveStats', () => {
  it('returns base stats when no modifiers are active', () => {
    const def = getUnitDefinition('brawler');
    const effective = computeEffectiveStats(def, []);
    expect(effective.hp).toBe(def.hp);
    expect(effective.damage).toBe(def.damage);
    expect(effective.behaviors).toEqual({});
  });

  it('applies a stat_multiplier targeting "all"', () => {
    const def = getUnitDefinition('brawler');
    const modifier: ModifierDefinition = {
      id: 'test_hp',
      name: 'Test HP',
      description: '',
      rarity: 'common',
      transform: { type: 'stat_multiplier', target: 'all', stat: 'hp', op: 'multiply', value: 1.5 },
    };
    const effective = computeEffectiveStats(def, [modifier]);
    expect(effective.hp).toBeCloseTo(def.hp * 1.5);
  });

  it('only applies archetype-scoped modifiers to matching units', () => {
    const swarmUnit = getUnitDefinition('pixies');
    const tankUnit = getUnitDefinition('brawler');
    const modifier: ModifierDefinition = {
      id: 'test_swarm',
      name: 'Test Swarm',
      description: '',
      rarity: 'rare',
      transform: { type: 'stat_multiplier', target: 'archetype:swarm', stat: 'attackSpeed', op: 'multiply', value: 2 },
    };
    expect(computeEffectiveStats(swarmUnit, [modifier]).attackSpeed).toBeCloseTo(swarmUnit.attackSpeed * 2);
    expect(computeEffectiveStats(tankUnit, [modifier]).attackSpeed).toBe(tankUnit.attackSpeed);
  });

  it('stacks multiple modifiers in sequence', () => {
    const def = getUnitDefinition('brawler');
    const modifiers: ModifierDefinition[] = [
      {
        id: 'a',
        name: 'A',
        description: '',
        rarity: 'common',
        transform: { type: 'stat_multiplier', target: 'all', stat: 'damage', op: 'multiply', value: 1.2 },
      },
      {
        id: 'b',
        name: 'B',
        description: '',
        rarity: 'common',
        transform: { type: 'stat_multiplier', target: 'all', stat: 'damage', op: 'add', value: 10 },
      },
    ];
    const effective = computeEffectiveStats(def, modifiers);
    expect(effective.damage).toBeCloseTo(def.damage * 1.2 + 10);
  });

  it('adds behavior flags from add_behavior transforms', () => {
    const def = getUnitDefinition('brawler');
    const modifier: ModifierDefinition = {
      id: 'shield',
      name: 'Shield',
      description: '',
      rarity: 'rare',
      transform: { type: 'add_behavior', target: 'all', behavior: 'shield', magnitude: 300 },
    };
    const effective = computeEffectiveStats(def, [modifier]);
    expect(effective.behaviors.shield).toBe(300);
  });
});

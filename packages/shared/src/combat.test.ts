import { describe, expect, it } from 'vitest';
import { createMatch } from './match-factory.js';
import { deployUnit, stepSimulation, cycleHandAfterPlay } from './combat.js';
import { STARTING_ELIXIR, MATCH_DURATION_MS, TOTAL_MATCH_MS, elixirRateMultiplier } from './constants.js';
import { validateDeck } from './units.js';

describe('deployUnit', () => {
  it('deducts elixir and spawns the unit at the requested position', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    const before = state.players.bottom.elixir;
    const result = deployUnit(state, 'bottom', 'brawler', 9, 4);
    expect(result.ok).toBe(true);
    expect(state.players.bottom.elixir).toBeCloseTo(before - 4); // brawler costs 4
    expect(state.units).toHaveLength(1);
    expect(state.units[0].x).toBe(9);
    expect(state.units[0].y).toBe(4);
  });

  it('rejects deploy when the card is not in hand', () => {
    const state = createMatch('m1', 'ROOM');
    const result = deployUnit(state, 'bottom', 'griffin', 9, 4); // griffin starts outside the 4-card hand
    expect(result.ok).toBe(false);
  });

  it('rejects deploy when not enough elixir', () => {
    const state = createMatch('m1', 'ROOM');
    state.players.bottom.elixir = 1;
    const result = deployUnit(state, 'bottom', 'brawler', 9, 4); // costs 4
    expect(result.ok).toBe(false);
  });

  it('rejects deploy on the opponent half of the arena', () => {
    const state = createMatch('m1', 'ROOM');
    const result = deployUnit(state, 'bottom', 'brawler', 9, 30); // bottom player, deep in top territory
    expect(result.ok).toBe(false);
  });

  it('spawns multiple entities for swarm units', () => {
    const state = createMatch('m1', 'ROOM');
    const result = deployUnit(state, 'bottom', 'pixies', 9, 4);
    expect(result.ok).toBe(true);
    expect(state.units).toHaveLength(3);
  });
});

describe('cycleHandAfterPlay', () => {
  it('moves the played card to the back of the deck and draws the next one into hand', () => {
    const state = createMatch('m1', 'ROOM');
    const player = state.players.bottom;
    const originalHand = [...player.hand];
    const played = originalHand[0];
    cycleHandAfterPlay(player, played);
    expect(player.hand).not.toContain(played);
    expect(player.hand).toHaveLength(4);
    expect(player.deck[player.deck.length - 1]).toBe(played);
  });
});

describe('stepSimulation', () => {
  it('regenerates elixir over time, capped at max', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    expect(state.players.bottom.elixir).toBe(STARTING_ELIXIR);
    stepSimulation(state, 50_000); // 50s, far more than enough to hit the cap
    expect(state.players.bottom.elixir).toBe(10);
  });

  it('moves a deployed unit toward the enemy tower', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    deployUnit(state, 'bottom', 'brawler', 9, 4);
    const startY = state.units[0].y;
    for (let i = 0; i < 20; i++) stepSimulation(state, 50);
    expect(state.units[0].y).toBeGreaterThan(startY); // moving away from own (bottom) side toward top
  });

  it('deals damage to a tower once a unit is in range', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    const enemyLeftTower = state.players.top.towers.find((t) => t.slot === 'left')!;
    // Inject the unit already within range, isolating damage application from movement timing
    // (movement itself is covered by the "moves toward the enemy tower" test above).
    state.units.push({
      entityId: 'test-unit',
      ownerSide: 'bottom',
      unitDefId: 'longbow',
      x: enemyLeftTower.x,
      y: enemyLeftTower.y + 1, // within longbow's 5.5 range
      hp: 250,
      maxHp: 250,
      attackCooldownMs: 0,
      targetEntityId: null,
      shieldHp: 0,
      slowUntilMs: 0,
      spawnCooldownMs: 0,
    });
    const towerHpBefore = enemyLeftTower.hp;
    stepSimulation(state, 50);
    expect(enemyLeftTower.hp).toBeLessThan(towerHpBefore);
  });

  it('ends the match and declares a winner when a king tower falls', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    const topKing = state.players.top.towers.find((t) => t.slot === 'king')!;
    topKing.hp = 1;
    topKing.active = true;
    state.units.push({
      entityId: 'test-unit',
      ownerSide: 'bottom',
      unitDefId: 'brawler',
      x: topKing.x,
      y: topKing.y + 0.1, // within brawler's 0.8 range
      hp: 620,
      maxHp: 620,
      attackCooldownMs: 0,
      targetEntityId: null,
      shieldHp: 0,
      slowUntilMs: 0,
      spawnCooldownMs: 0,
    });
    stepSimulation(state, 50);
    expect(state.phase).toBe('ended');
    expect(state.winnerSide).toBe('bottom');
  });

  it('ends the match at the time limit and awards the win on crowns', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    // Bottom player has destroyed one of top's towers; top has destroyed none.
    const topLeft = state.players.top.towers.find((t) => t.slot === 'left')!;
    topLeft.hp = 0;
    topLeft.alive = false;
    // Advance to just past the match clock in one step.
    stepSimulation(state, MATCH_DURATION_MS + 50);
    expect(state.phase).toBe('ended');
    expect(state.winnerSide).toBe('bottom');
  });

  it('drives a full one-sided match to a decisive conclusion within the clock', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    let elapsed = 0;
    let lastDeploy = -Infinity;
    const maxMs = MATCH_DURATION_MS + 1000; // never loop past the clock + a margin
    while (state.phase === 'battle' && elapsed < maxMs) {
      if (elapsed - lastDeploy >= 1000 && state.players.bottom.elixir >= 2) {
        lastDeploy = elapsed;
        // Concentrate on the top-left lane, mirroring how a real push overwhelms one tower.
        deployUnit(state, 'bottom', state.players.bottom.hand[0], 3.5, 15);
      }
      stepSimulation(state, 50);
      elapsed += 50;
    }
    expect(state.phase).toBe('ended');
    expect(state.winnerSide).toBe('bottom'); // only bottom applied pressure
  });
});

describe('CR-style match timing', () => {
  it('multiplies elixir rate: 1x regulation, 2x final minute, 3x overtime', () => {
    expect(elixirRateMultiplier(0)).toBe(1);
    expect(elixirRateMultiplier(MATCH_DURATION_MS - 60_000)).toBe(2);
    expect(elixirRateMultiplier(MATCH_DURATION_MS + 1)).toBe(3);
  });

  it('enters overtime instead of ending when crowns are tied at regulation end', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    stepSimulation(state, MATCH_DURATION_MS + 50); // untouched towers -> tied 0-0
    expect(state.phase).toBe('battle');
    expect(state.overtime).toBe(true);
  });

  it('sudden death: first tower destroyed in overtime ends the match immediately', () => {
    const state = createMatch('m1', 'ROOM');
    state.phase = 'battle';
    state.overtime = true;
    state.simClockMs = MATCH_DURATION_MS + 10_000;
    const topLeft = state.players.top.towers.find((t) => t.slot === 'left')!;
    topLeft.hp = 0;
    topLeft.alive = false;
    stepSimulation(state, 50);
    expect(state.phase).toBe('ended');
    expect(state.winnerSide).toBe('bottom');
  });

  it('tiebreaks by tower damage when overtime expires, else declares a draw', () => {
    const damaged = createMatch('m1', 'ROOM');
    damaged.phase = 'battle';
    damaged.overtime = true;
    damaged.simClockMs = TOTAL_MATCH_MS - 50;
    damaged.players.top.towers.find((t) => t.slot === 'left')!.hp -= 300; // bottom dealt more damage
    stepSimulation(damaged, 100);
    expect(damaged.phase).toBe('ended');
    expect(damaged.winnerSide).toBe('bottom');

    const pristine = createMatch('m2', 'ROOM');
    pristine.phase = 'battle';
    pristine.overtime = true;
    pristine.simClockMs = TOTAL_MATCH_MS - 50;
    stepSimulation(pristine, 100);
    expect(pristine.phase).toBe('ended');
    expect(pristine.winnerSide).toBeNull(); // genuine draw
  });
});

describe('spells', () => {
  function matchWithSpellInHand(spellId: string) {
    const state = createMatch('m1', 'ROOM', {
      bottom: [spellId, 'brawler', 'pixies', 'longbow', 'wisp', 'stormcaller', 'skirmishers', 'griffin'],
    });
    state.phase = 'battle';
    state.players.bottom.elixir = 10;
    return state;
  }

  it('can be cast on the enemy half and damages towers at a reduced factor', () => {
    const state = matchWithSpellInHand('ember_burst'); // 320 dmg, 0.35 tower factor
    const topLeft = state.players.top.towers.find((t) => t.slot === 'left')!;
    const result = deployUnit(state, 'bottom', 'ember_burst', topLeft.x, topLeft.y);
    expect(result.ok).toBe(true);
    expect(state.units).toHaveLength(0); // spells spawn nothing
    expect(topLeft.hp).toBeCloseTo(topLeft.maxHp - 320 * 0.35);
  });

  it('damages and slows enemy units in radius', () => {
    const state = matchWithSpellInHand('frost_nova'); // 60 dmg + 4s slow, radius 3
    state.simClockMs = 1000;
    state.players.top.elixir = 10;
    deployUnit(state, 'top', state.players.top.hand[0], 9, 20);
    const enemy = state.units[0];
    const before = enemy.hp;
    const result = deployUnit(state, 'bottom', 'frost_nova', enemy.x, enemy.y);
    expect(result.ok).toBe(true);
    expect(enemy.hp).toBeLessThan(before);
    expect(enemy.slowUntilMs).toBe(state.simClockMs + 4000);
  });
});

describe('buildings', () => {
  function matchWithCardInHand(cardId: string) {
    const state = createMatch('m1', 'ROOM', {
      bottom: [cardId, 'brawler', 'pixies', 'longbow', 'wisp', 'stormcaller', 'skirmishers', 'griffin'],
    });
    state.phase = 'battle';
    state.players.bottom.elixir = 10;
    return state;
  }

  it('decays to death over its lifetime without being attacked', () => {
    const state = matchWithCardInHand('stone_bastion'); // 1400 hp, 30s lifetime, no attack
    deployUnit(state, 'bottom', 'stone_bastion', 9, 10);
    expect(state.units).toHaveLength(1);
    for (let i = 0; i < 31_000 / 50 && state.units.length > 0; i++) stepSimulation(state, 50);
    expect(state.units).toHaveLength(0);
  });

  it('stays put instead of chasing targets', () => {
    const state = matchWithCardInHand('watch_pylon');
    deployUnit(state, 'bottom', 'watch_pylon', 9, 10);
    const pylon = state.units[0];
    const { x, y } = pylon;
    for (let i = 0; i < 40; i++) stepSimulation(state, 50);
    expect(pylon.x).toBe(x);
    expect(pylon.y).toBe(y);
  });

  it('spawner buildings produce units on their interval', () => {
    const state = matchWithCardInHand('ember_brazier'); // spawns 2 ember_imps every 10s
    deployUnit(state, 'bottom', 'ember_brazier', 9, 10);
    expect(state.units).toHaveLength(1);
    for (let i = 0; i < 10_050 / 50; i++) stepSimulation(state, 50);
    const imps = state.units.filter((u) => u.unitDefId === 'ember_imps');
    expect(imps.length).toBeGreaterThanOrEqual(2);
    expect(imps.every((u) => u.ownerSide === 'bottom')).toBe(true);
  });
});

describe('validateDeck', () => {
  it('accepts a legal 8-card deck and rejects wrong sizes, dupes, and unknown ids', () => {
    expect(validateDeck(['brawler', 'pixies', 'longbow', 'wisp', 'stormcaller', 'skirmishers', 'juggernaut', 'griffin']).ok).toBe(true);
    expect(validateDeck(['brawler']).ok).toBe(false);
    expect(validateDeck(['brawler', 'brawler', 'longbow', 'wisp', 'stormcaller', 'skirmishers', 'juggernaut', 'griffin']).ok).toBe(false);
    expect(validateDeck(['not_a_card', 'pixies', 'longbow', 'wisp', 'stormcaller', 'skirmishers', 'juggernaut', 'griffin']).ok).toBe(false);
  });
});

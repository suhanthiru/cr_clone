import { describe, expect, it } from 'vitest';
import { createMatch } from './match-factory.js';
import { deployUnit } from './combat.js';
import {
  shouldTriggerModifierPick,
  beginModifierPick,
  commitModifierPick,
  allPicksResolved,
  autoPickRemaining,
  resolveModifierPicks,
} from './modifier-phase.js';
import { MODIFIERS, getModifierDefinition } from './modifiers.js';
import { MAX_ACTIVE_MODIFIERS, MODIFIER_PICK_INTERVAL_MS } from './constants.js';

function battleMatch() {
  const state = createMatch('m1', 'ROOM');
  state.phase = 'battle';
  return state;
}

describe('modifier pick phase', () => {
  it('triggers on the 45s schedule, only during battle', () => {
    const state = battleMatch();
    expect(shouldTriggerModifierPick(state)).toBe(false);
    state.simClockMs = MODIFIER_PICK_INTERVAL_MS;
    expect(shouldTriggerModifierPick(state)).toBe(true);
    state.phase = 'ended';
    expect(shouldTriggerModifierPick(state)).toBe(false);
  });

  it('does not trigger when both players are already at the modifier cap', () => {
    const state = battleMatch();
    state.simClockMs = MODIFIER_PICK_INTERVAL_MS;
    for (const side of ['bottom', 'top'] as const) {
      state.players[side].activeModifiers = MODIFIERS.slice(0, MAX_ACTIVE_MODIFIERS).map((m) => ({ ...m }));
    }
    expect(shouldTriggerModifierPick(state)).toBe(false);
  });

  it('rolls two distinct private options per player', () => {
    const state = battleMatch();
    beginModifierPick(state, Date.now() + 15_000);
    expect(state.phase).toBe('modifier_pick');
    for (const side of ['bottom', 'top'] as const) {
      const offer = state.players[side].pendingModifierOffer!;
      expect(offer).toHaveLength(2);
      expect(offer[0].id).not.toBe(offer[1].id);
    }
  });

  it('rejects picking a modifier that was not offered', () => {
    const state = battleMatch();
    beginModifierPick(state, Date.now() + 15_000);
    const offered = state.players.bottom.pendingModifierOffer!;
    const notOffered = MODIFIERS.find((m) => !offered.some((o) => o.id === m.id))!;
    expect(commitModifierPick(state, 'bottom', notOffered.id).ok).toBe(false);
    expect(commitModifierPick(state, 'bottom', offered[0].id).ok).toBe(true);
    expect(commitModifierPick(state, 'bottom', offered[1].id).ok).toBe(false); // already committed
  });

  it('applies both picks and resumes battle once both players commit', () => {
    const state = battleMatch();
    state.simClockMs = MODIFIER_PICK_INTERVAL_MS;
    beginModifierPick(state, Date.now() + 15_000);
    const bottomChoice = state.players.bottom.pendingModifierOffer![1];
    const topChoice = state.players.top.pendingModifierOffer![0];
    commitModifierPick(state, 'bottom', bottomChoice.id);
    expect(allPicksResolved(state)).toBe(false);
    commitModifierPick(state, 'top', topChoice.id);
    expect(allPicksResolved(state)).toBe(true);

    const reveal = resolveModifierPicks(state);
    expect(reveal.bottom?.id).toBe(bottomChoice.id);
    expect(reveal.top?.id).toBe(topChoice.id);
    expect(state.phase).toBe('battle');
    expect(state.players.bottom.activeModifiers.map((m) => m.id)).toContain(bottomChoice.id);
    expect(state.nextModifierPickAtMs).toBe(MODIFIER_PICK_INTERVAL_MS * 2);
    expect(state.players.bottom.pendingModifierOffer).toBeNull();
  });

  it('auto-picks the first option for a player who never chooses (AFK path)', () => {
    const state = battleMatch();
    beginModifierPick(state, Date.now() + 15_000);
    const bottomFirst = state.players.bottom.pendingModifierOffer![0];
    autoPickRemaining(state);
    expect(allPicksResolved(state)).toBe(true);
    const reveal = resolveModifierPicks(state);
    expect(reveal.bottom?.id).toBe(bottomFirst.id);
  });

  it('a player at the cap gets an empty offer and resolves to a null reveal', () => {
    const state = battleMatch();
    state.players.bottom.activeModifiers = MODIFIERS.slice(0, MAX_ACTIVE_MODIFIERS).map((m) => ({ ...m }));
    beginModifierPick(state, Date.now() + 15_000);
    expect(state.players.bottom.pendingModifierOffer).toHaveLength(0);
    expect(state.players.top.pendingModifierOffer).toHaveLength(2);
    commitModifierPick(state, 'top', state.players.top.pendingModifierOffer![0].id);
    expect(allPicksResolved(state)).toBe(true);
    const reveal = resolveModifierPicks(state);
    expect(reveal.bottom).toBeNull();
    expect(state.players.bottom.activeModifiers).toHaveLength(MAX_ACTIVE_MODIFIERS); // cap respected
  });

  it('stacking the same modifier twice compounds through stat folding', () => {
    const state = battleMatch();
    const ironHide = getModifierDefinition('iron_hide'); // +25% hp
    state.players.bottom.activeModifiers = [ironHide, ironHide];
    state.players.bottom.elixir = 10;
    const res = deployUnit(state, 'bottom', 'brawler', 9, 4);
    expect(res.ok).toBe(true);
    expect(state.units[0].maxHp).toBeCloseTo(620 * 1.25 * 1.25); // compounds multiplicatively
  });
});

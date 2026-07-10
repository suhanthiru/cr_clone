import { MAX_ACTIVE_MODIFIERS, MODIFIER_PICK_INTERVAL_MS, TOTAL_MATCH_MS } from './constants.js';
import { rollModifierOffers, type ModifierDefinition } from './modifiers.js';
import type { MatchState, PlayerMatchState, Side } from './match-types.js';

/**
 * Pure state transitions for the chaos pick phase. The server owns timers and
 * socket emits; everything decision-shaped lives here so it can be unit tested.
 *
 * Privacy model: offers and committed picks are stored per-player and only ever
 * serialized into that player's own snapshot (see snapshot.ts). Both picks are
 * revealed together only after resolution.
 */

const SIDES: readonly Side[] = ['bottom', 'top'];

/** Picks fire every 45s of sim time, but never so late that the match clock would end first. */
export function shouldTriggerModifierPick(state: MatchState): boolean {
  if (state.phase !== 'battle') return false;
  if (state.simClockMs < state.nextModifierPickAtMs) return false;
  if (state.nextModifierPickAtMs >= TOTAL_MATCH_MS) return false;
  return SIDES.some((s) => state.players[s].activeModifiers.length < MAX_ACTIVE_MODIFIERS);
}

/** Freezes battle and rolls private 1-of-2 offers. Players at the 5-stack cap get an empty offer (nothing to do). */
export function beginModifierPick(state: MatchState, deadlineWallClockMs: number, rng: () => number = Math.random): void {
  state.phase = 'modifier_pick';
  state.modifierPickDeadlineMs = deadlineWallClockMs;
  for (const side of SIDES) {
    const player = state.players[side];
    player.pendingModifierOffer = rollModifierOffers(player.activeModifiers, MAX_ACTIVE_MODIFIERS, 2, rng);
    player.pendingPick = null;
  }
}

export function commitModifierPick(
  state: MatchState,
  side: Side,
  modifierId: string
): { ok: true } | { ok: false; error: string } {
  if (state.phase !== 'modifier_pick') return { ok: false, error: 'Not in a pick phase.' };
  const player = state.players[side];
  if (player.pendingPick) return { ok: false, error: 'Pick already committed.' };
  const choice = player.pendingModifierOffer?.find((m) => m.id === modifierId);
  if (!choice) return { ok: false, error: 'That modifier was not offered to you.' };
  player.pendingPick = choice;
  return { ok: true };
}

function playerResolved(player: PlayerMatchState): boolean {
  const offerEmpty = !player.pendingModifierOffer || player.pendingModifierOffer.length === 0;
  return offerEmpty || player.pendingPick !== null;
}

export function allPicksResolved(state: MatchState): boolean {
  return SIDES.every((s) => playerResolved(state.players[s]));
}

/** Auto-picks the first offered option for anyone who hasn't chosen (deadline expiry path). */
export function autoPickRemaining(state: MatchState): void {
  for (const side of SIDES) {
    const player = state.players[side];
    if (!playerResolved(player) && player.pendingModifierOffer && player.pendingModifierOffer.length > 0) {
      player.pendingPick = player.pendingModifierOffer[0];
    }
  }
}

/**
 * Applies both committed picks, clears the pick state, schedules the next pick,
 * and resumes battle. Returns what each side picked (null = was at cap) so the
 * server can broadcast the now-safe reveal.
 */
export function resolveModifierPicks(state: MatchState): Record<Side, ModifierDefinition | null> {
  const reveal: Record<Side, ModifierDefinition | null> = { bottom: null, top: null };
  for (const side of SIDES) {
    const player = state.players[side];
    if (player.pendingPick && player.activeModifiers.length < MAX_ACTIVE_MODIFIERS) {
      player.activeModifiers.push(player.pendingPick);
      reveal[side] = player.pendingPick;
    }
    player.pendingModifierOffer = null;
    player.pendingPick = null;
  }
  state.modifierPickDeadlineMs = null;
  state.nextModifierPickAtMs += MODIFIER_PICK_INTERVAL_MS;
  state.phase = 'battle';
  return reveal;
}

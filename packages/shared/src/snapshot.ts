import type { MatchState, MatchSnapshot, Side } from './match-types.js';

/**
 * Builds the per-recipient snapshot. Privacy invariant: the returned object for
 * `forSide` must never contain the opponent's pendingModifierOffer or pendingPick —
 * the wire itself is the privacy boundary, not client-side UI hiding.
 */
export function buildSnapshot(state: MatchState, forSide: Side): MatchSnapshot {
  const self = state.players[forSide];
  const opponent = state.players[forSide === 'bottom' ? 'top' : 'bottom'];
  return {
    phase: state.phase,
    simClockMs: state.simClockMs,
    overtime: state.overtime,
    nextModifierPickAtMs: state.nextModifierPickAtMs,
    modifierPickDeadlineMs: state.modifierPickDeadlineMs,
    winnerSide: state.winnerSide,
    towers: [...state.players.bottom.towers, ...state.players.top.towers],
    units: state.units.map((u) => ({
      entityId: u.entityId,
      ownerSide: u.ownerSide,
      unitDefId: u.unitDefId,
      x: u.x,
      y: u.y,
      hp: u.hp,
      maxHp: u.maxHp,
      shieldHp: u.shieldHp,
    })),
    self: {
      elixir: self.elixir,
      hand: self.hand,
      activeModifiers: self.activeModifiers,
      pendingOffer: self.pendingModifierOffer,
      hasCommittedPick: self.pendingPick !== null,
    },
    opponent: {
      activeModifiers: opponent.activeModifiers,
      hasCommittedPick: opponent.pendingPick !== null,
    },
  };
}

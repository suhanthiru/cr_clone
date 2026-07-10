import type { MatchState, MatchSnapshot, Side } from './match-types.js';

export function buildSnapshot(state: MatchState, forSide: Side): MatchSnapshot {
  const self = state.players[forSide];
  return {
    phase: state.phase,
    simClockMs: state.simClockMs,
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
    })),
    self: {
      elixir: self.elixir,
      hand: self.hand,
      activeModifiers: self.activeModifiers,
    },
  };
}

import { STARTING_ELIXIR, MODIFIER_PICK_INTERVAL_MS } from './constants.js';
import { STARTER_DECK } from './units.js';
import { createTowersForSide, drawInitialHand } from './combat.js';
import type { MatchState, PlayerMatchState, Side } from './match-types.js';

function createPlayerState(side: Side): PlayerMatchState {
  const deck = [...STARTER_DECK];
  const { hand } = drawInitialHand(deck);
  return {
    side,
    socketId: null,
    elixir: STARTING_ELIXIR,
    towers: createTowersForSide(side),
    deck,
    hand,
    activeModifiers: [],
    pendingModifierOffer: null,
  };
}

export function createMatch(matchId: string, roomCode: string): MatchState {
  return {
    matchId,
    roomCode,
    phase: 'waiting',
    simClockMs: 0,
    nextModifierPickAtMs: MODIFIER_PICK_INTERVAL_MS,
    modifierPickDeadlineMs: null,
    winnerSide: null,
    players: {
      bottom: createPlayerState('bottom'),
      top: createPlayerState('top'),
    },
    units: [],
    rngSeed: Math.floor(Math.random() * 2 ** 31),
  };
}

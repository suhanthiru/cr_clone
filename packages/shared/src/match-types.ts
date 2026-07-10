import type { ModifierDefinition } from './modifiers.js';

export type Side = 'bottom' | 'top';
export type TowerSlot = 'king' | 'left' | 'right';

export interface TowerState {
  slot: TowerSlot;
  side: Side;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  active: boolean; // king tower starts inactive until provoked
  attackCooldownMs: number;
}

export interface UnitInstance {
  entityId: string;
  ownerSide: Side;
  unitDefId: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  attackCooldownMs: number;
  targetEntityId: string | null;
  shieldHp: number;
  slowUntilMs: number; // sim-clock timestamp; while sim clock < this, moveSpeed is reduced
}

export type MatchPhase = 'waiting' | 'battle' | 'modifier_pick' | 'ended';

export interface PlayerMatchState {
  side: Side;
  socketId: string | null;
  elixir: number;
  towers: TowerState[];
  deck: string[]; // unit def ids, fixed order
  hand: string[]; // HAND_SIZE unit def ids drawn from deck
  activeModifiers: ModifierDefinition[];
  pendingModifierOffer: ModifierDefinition[] | null; // set during modifier_pick, private per player
}

export interface MatchState {
  matchId: string;
  roomCode: string;
  phase: MatchPhase;
  simClockMs: number; // accumulated battle time, pauses during modifier_pick
  nextModifierPickAtMs: number;
  modifierPickDeadlineMs: number | null;
  winnerSide: Side | null;
  players: Record<Side, PlayerMatchState>;
  units: UnitInstance[];
  rngSeed: number;
}

/** Compact snapshot broadcast to clients at SNAPSHOT_INTERVAL_MS; omits server-only bookkeeping. */
export interface MatchSnapshot {
  phase: MatchPhase;
  simClockMs: number;
  nextModifierPickAtMs: number;
  modifierPickDeadlineMs: number | null;
  winnerSide: Side | null;
  towers: TowerState[];
  units: Pick<UnitInstance, 'entityId' | 'ownerSide' | 'unitDefId' | 'x' | 'y' | 'hp' | 'maxHp'>[];
  self: {
    elixir: number;
    hand: string[];
    activeModifiers: ModifierDefinition[];
  };
}

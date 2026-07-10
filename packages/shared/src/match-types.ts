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
  spawnCooldownMs: number; // spawner buildings only: ms until the next spawn wave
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
  pendingPick: ModifierDefinition | null; // committed choice, hidden from opponent until both resolve
}

export interface MatchState {
  matchId: string;
  roomCode: string;
  phase: MatchPhase;
  simClockMs: number; // accumulated battle time, pauses during modifier_pick
  overtime: boolean; // set when regulation ends with crowns tied; triple elixir + sudden death
  nextModifierPickAtMs: number;
  modifierPickDeadlineMs: number | null; // wall-clock ms (Date.now-based); sim clock is frozen during picks
  winnerSide: Side | null;
  players: Record<Side, PlayerMatchState>;
  units: UnitInstance[];
  rngSeed: number;
}

/** Compact snapshot broadcast to clients at SNAPSHOT_INTERVAL_MS; omits server-only bookkeeping. */
export interface MatchSnapshot {
  phase: MatchPhase;
  simClockMs: number;
  overtime: boolean;
  nextModifierPickAtMs: number;
  modifierPickDeadlineMs: number | null;
  winnerSide: Side | null;
  towers: TowerState[];
  units: Pick<UnitInstance, 'entityId' | 'ownerSide' | 'unitDefId' | 'x' | 'y' | 'hp' | 'maxHp' | 'shieldHp'>[];
  /** Per-recipient private data — buildSnapshot(forSide) never includes the opponent's offer or committed pick. */
  self: {
    elixir: number;
    hand: string[];
    activeModifiers: ModifierDefinition[];
    pendingOffer: ModifierDefinition[] | null;
    hasCommittedPick: boolean;
  };
  opponent: {
    activeModifiers: ModifierDefinition[]; // opponent's *applied* stack is public knowledge, like CR
    hasCommittedPick: boolean; // lets the UI show "opponent has chosen…" without leaking what
  };
}

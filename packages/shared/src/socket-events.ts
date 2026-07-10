import type { MatchSnapshot, Side } from './match-types.js';
import type { ModifierDefinition } from './modifiers.js';

type Ack<T> = (res: T) => void;
type SimpleAck = Ack<{ ok: true } | { ok: false; error: string }>;

/** Events sent from client to server. */
export interface ClientToServerEvents {
  'room:create': (
    payload: { deck?: string[] },
    callback: (res: { roomCode: string; playerToken: string; side: Side }) => void
  ) => void;
  'room:join': (
    payload: { roomCode: string; deck?: string[] },
    callback: (res: { ok: true; playerToken: string; side: Side } | { ok: false; error: string }) => void
  ) => void;
  /** Resume a live match after a dropped connection, within the grace window. */
  'room:rejoin': (
    payload: { roomCode: string; playerToken: string },
    callback: (res: { ok: true; side: Side } | { ok: false; error: string }) => void
  ) => void;
  'match:deploy': (payload: { unitDefId: string; x: number; y: number }, callback: SimpleAck) => void;
  'modifier:pick': (payload: { modifierId: string }, callback: SimpleAck) => void;
  /** Both players requesting a rematch starts a fresh match in the same room. */
  'match:rematch': (payload: { deck?: string[] }, callback: SimpleAck) => void;
}

/** Events sent from server to client. */
export interface ServerToClientEvents {
  'room:opponentJoined': () => void;
  /** Opponent's socket dropped; the sim is paused while the grace window runs. */
  'room:opponentLeft': () => void;
  'room:opponentReconnected': () => void;
  'match:snapshot': (snapshot: MatchSnapshot) => void;
  /** Sent per-socket only — this is the transport-level privacy guarantee. */
  'modifier:offer': (payload: { options: ModifierDefinition[]; deadlineMs: number }) => void;
  /** Sent to the room after both picks are committed; the safe reveal. */
  'modifier:resolved': (payload: { picks: Record<Side, ModifierDefinition | null> }) => void;
  'match:rematchRequested': () => void;
}

export interface RoomInfo {
  roomCode: string;
  playerCount: number;
}

import type { MatchSnapshot } from './match-types.js';
import type { Side } from './match-types.js';

type Ack<T> = (res: T) => void;
type DeployAck = Ack<{ ok: true } | { ok: false; error: string }>;

/** Events sent from client to server. */
export interface ClientToServerEvents {
  'room:create': (callback: (res: { roomCode: string; playerToken: string; side: Side }) => void) => void;
  'room:join': (
    payload: { roomCode: string },
    callback: (res: { ok: true; playerToken: string; side: Side } | { ok: false; error: string }) => void
  ) => void;
  'match:deploy': (payload: { unitDefId: string; x: number; y: number }, callback: DeployAck) => void;
}

/** Events sent from server to client. */
export interface ServerToClientEvents {
  'room:opponentJoined': () => void;
  'room:opponentLeft': () => void;
  'match:snapshot': (snapshot: MatchSnapshot) => void;
}

export interface RoomInfo {
  roomCode: string;
  playerCount: number;
}

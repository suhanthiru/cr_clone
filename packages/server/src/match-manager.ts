import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import {
  createMatch,
  deployUnit,
  stepSimulation,
  buildSnapshot,
  SIM_TICK_MS,
  SNAPSHOT_INTERVAL_MS,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type MatchState,
  type Side,
} from '@chaos-mode-cr/shared';
import { getRoom, type Room } from './rooms.js';

interface RunningMatch {
  state: MatchState;
  tickInterval: ReturnType<typeof setInterval>;
  snapshotInterval: ReturnType<typeof setInterval>;
}

const matchesByRoomCode = new Map<string, RunningMatch>();

export function startMatchForRoom(io: Server<ClientToServerEvents, ServerToClientEvents>, room: Room): void {
  if (matchesByRoomCode.has(room.code)) return;
  if (room.players.length < 2) return;

  const state = createMatch(randomUUID(), room.code);
  state.phase = 'battle';

  const tickInterval = setInterval(() => {
    if (state.phase !== 'battle') return;
    stepSimulation(state, SIM_TICK_MS);
    const phaseAfterTick = state.phase as MatchState['phase'];
    if (phaseAfterTick === 'ended') {
      broadcastSnapshot(io, room.code);
      stopMatchForRoom(room.code);
    }
  }, SIM_TICK_MS);

  const snapshotInterval = setInterval(() => {
    broadcastSnapshot(io, room.code);
  }, SNAPSHOT_INTERVAL_MS);

  matchesByRoomCode.set(room.code, { state, tickInterval, snapshotInterval });
  console.log(`[match] started for room ${room.code}`);
}

function broadcastSnapshot(io: Server<ClientToServerEvents, ServerToClientEvents>, roomCode: string): void {
  const match = matchesByRoomCode.get(roomCode);
  const room = getRoom(roomCode);
  if (!match || !room) return;
  for (const player of room.players) {
    if (!player.socketId) continue;
    const snapshot = buildSnapshot(match.state, player.side);
    io.to(player.socketId).emit('match:snapshot', snapshot);
  }
}

export function stopMatchForRoom(roomCode: string): void {
  const match = matchesByRoomCode.get(roomCode);
  if (!match) return;
  clearInterval(match.tickInterval);
  clearInterval(match.snapshotInterval);
  matchesByRoomCode.delete(roomCode);
  console.log(`[match] stopped for room ${roomCode}`);
}

export function handleDeploy(
  roomCode: string,
  side: Side,
  unitDefId: string,
  x: number,
  y: number
): { ok: true } | { ok: false; error: string } {
  const match = matchesByRoomCode.get(roomCode);
  if (!match) return { ok: false, error: 'No active match.' };
  if (match.state.phase !== 'battle') return { ok: false, error: 'Not in battle phase.' };
  const result = deployUnit(match.state, side, unitDefId, x, y);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true };
}

export function getMatchState(roomCode: string): MatchState | undefined {
  return matchesByRoomCode.get(roomCode)?.state;
}

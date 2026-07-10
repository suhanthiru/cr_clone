import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import {
  createMatch,
  deployUnit,
  stepSimulation,
  buildSnapshot,
  shouldTriggerModifierPick,
  beginModifierPick,
  commitModifierPick,
  allPicksResolved,
  autoPickRemaining,
  resolveModifierPicks,
  SIM_TICK_MS,
  SNAPSHOT_INTERVAL_MS,
  MODIFIER_AUTO_PICK_MS,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type MatchState,
  type Side,
} from '@chaos-mode-cr/shared';
import { bothPlayersConnected, deleteRoom, getRoom, type Room } from './rooms.js';

type IO = Server<ClientToServerEvents, ServerToClientEvents>;

const RECONNECT_GRACE_MS = 60_000;

interface RunningMatch {
  state: MatchState;
  tickInterval: ReturnType<typeof setInterval> | null;
  snapshotInterval: ReturnType<typeof setInterval> | null;
  pickTimer: ReturnType<typeof setTimeout> | null;
  graceTimers: Partial<Record<Side, ReturnType<typeof setTimeout>>>;
}

const matchesByRoomCode = new Map<string, RunningMatch>();

export function startMatchForRoom(io: IO, room: Room): void {
  const existing = matchesByRoomCode.get(room.code);
  if (existing && existing.state.phase !== 'ended') return; // never clobber a live match
  if (room.players.length < 2) return;
  if (existing) disposeMatch(room.code); // clear an ended match before a rematch

  const decks: Partial<Record<Side, readonly string[]>> = {};
  for (const p of room.players) {
    if (p.deck) decks[p.side] = p.deck;
  }
  const state = createMatch(randomUUID(), room.code, decks);
  state.phase = 'battle';

  const match: RunningMatch = { state, tickInterval: null, snapshotInterval: null, pickTimer: null, graceTimers: {} };

  match.tickInterval = setInterval(() => {
    if (state.phase !== 'battle') return;
    if (!bothPlayersConnected(room)) return; // sim pauses while someone is in the reconnect grace window
    stepSimulation(state, SIM_TICK_MS);
    const phase = state.phase as MatchState['phase'];
    if (phase === 'ended') {
      broadcastSnapshot(io, room.code);
      suspendTicking(room.code); // keep state for the rematch flow
      return;
    }
    if (shouldTriggerModifierPick(state)) enterPickPhase(io, room.code);
  }, SIM_TICK_MS);

  match.snapshotInterval = setInterval(() => broadcastSnapshot(io, room.code), SNAPSHOT_INTERVAL_MS);

  matchesByRoomCode.set(room.code, match);
  console.log(`[match] started for room ${room.code}`);
}

function enterPickPhase(io: IO, roomCode: string): void {
  const match = matchesByRoomCode.get(roomCode);
  const room = getRoom(roomCode);
  if (!match || !room) return;

  const deadlineMs = Date.now() + MODIFIER_AUTO_PICK_MS;
  beginModifierPick(match.state, deadlineMs);

  // Per-socket emit is the privacy boundary: each player only ever receives their own offer.
  for (const player of room.players) {
    if (!player.socketId) continue;
    const offer = match.state.players[player.side].pendingModifierOffer ?? [];
    if (offer.length > 0) {
      io.to(player.socketId).emit('modifier:offer', { options: offer, deadlineMs });
    }
  }
  broadcastSnapshot(io, roomCode);

  match.pickTimer = setTimeout(() => {
    autoPickRemaining(match.state);
    finishPickPhase(io, roomCode);
  }, MODIFIER_AUTO_PICK_MS);

  // Degenerate case: both players at cap -> nothing to pick, resume immediately.
  if (allPicksResolved(match.state)) finishPickPhase(io, roomCode);
}

function finishPickPhase(io: IO, roomCode: string): void {
  const match = matchesByRoomCode.get(roomCode);
  if (!match || match.state.phase !== 'modifier_pick') return;
  if (match.pickTimer) {
    clearTimeout(match.pickTimer);
    match.pickTimer = null;
  }
  const picks = resolveModifierPicks(match.state);
  io.to(roomCode).emit('modifier:resolved', { picks }); // safe now — both are committed
  broadcastSnapshot(io, roomCode);
}

export function handleModifierPick(
  io: IO,
  roomCode: string,
  side: Side,
  modifierId: string
): { ok: true } | { ok: false; error: string } {
  const match = matchesByRoomCode.get(roomCode);
  if (!match) return { ok: false, error: 'No active match.' };
  const result = commitModifierPick(match.state, side, modifierId);
  if (!result.ok) return result;
  if (allPicksResolved(match.state)) finishPickPhase(io, roomCode);
  else broadcastSnapshot(io, roomCode); // opponent sees "has chosen…" immediately
  return { ok: true };
}

function broadcastSnapshot(io: IO, roomCode: string): void {
  const match = matchesByRoomCode.get(roomCode);
  const room = getRoom(roomCode);
  if (!match || !room) return;
  for (const player of room.players) {
    if (!player.socketId) continue;
    io.to(player.socketId).emit('match:snapshot', buildSnapshot(match.state, player.side));
  }
}

/** Push one immediate snapshot to a specific socket (rejoin catch-up). */
export function sendSnapshotTo(io: IO, roomCode: string, side: Side, socketId: string): void {
  const match = matchesByRoomCode.get(roomCode);
  if (!match) return;
  io.to(socketId).emit('match:snapshot', buildSnapshot(match.state, side));
  // If they dropped mid-pick and still owe a choice, re-send their private offer.
  const offer = match.state.players[side].pendingModifierOffer;
  if (match.state.phase === 'modifier_pick' && offer && offer.length > 0 && !match.state.players[side].pendingPick) {
    io.to(socketId).emit('modifier:offer', {
      options: offer,
      deadlineMs: match.state.modifierPickDeadlineMs ?? Date.now() + MODIFIER_AUTO_PICK_MS,
    });
  }
}

/** Stops the tick/snapshot loops but keeps the ended state around for rematch. */
function suspendTicking(roomCode: string): void {
  const match = matchesByRoomCode.get(roomCode);
  if (!match) return;
  if (match.tickInterval) clearInterval(match.tickInterval);
  if (match.snapshotInterval) clearInterval(match.snapshotInterval);
  if (match.pickTimer) clearTimeout(match.pickTimer);
  match.tickInterval = null;
  match.snapshotInterval = null;
  match.pickTimer = null;
  console.log(`[match] ended for room ${roomCode} (winner: ${match.state.winnerSide ?? 'draw'})`);
}

function disposeMatch(roomCode: string): void {
  const match = matchesByRoomCode.get(roomCode);
  if (!match) return;
  suspendTicking(roomCode);
  for (const timer of Object.values(match.graceTimers)) clearTimeout(timer);
  matchesByRoomCode.delete(roomCode);
}

/** Full teardown: match record plus the room itself (last player left, or grace expired). */
export function destroyRoom(roomCode: string): void {
  disposeMatch(roomCode);
  deleteRoom(roomCode);
  console.log(`[room] destroyed ${roomCode}`);
}

export function hasLiveMatch(roomCode: string): boolean {
  const match = matchesByRoomCode.get(roomCode);
  return match !== undefined && match.state.phase !== 'ended';
}

/**
 * A player dropped mid-match: pause is implicit (tick skips while a socket is
 * null); if they don't come back within the grace window, the opponent wins.
 */
export function beginReconnectGrace(io: IO, roomCode: string, side: Side): void {
  const match = matchesByRoomCode.get(roomCode);
  if (!match || match.state.phase === 'ended') return;
  const existing = match.graceTimers[side];
  if (existing) clearTimeout(existing);
  match.graceTimers[side] = setTimeout(() => {
    const room = getRoom(roomCode);
    const player = room?.players.find((p) => p.side === side);
    if (!room || !player || player.socketId !== null) return; // reconnected in time
    if (match.state.phase !== 'ended') {
      match.state.phase = 'ended';
      match.state.winnerSide = side === 'bottom' ? 'top' : 'bottom';
      broadcastSnapshot(io, roomCode);
      suspendTicking(roomCode);
      console.log(`[match] ${side} forfeited ${roomCode} (grace window expired)`);
    }
  }, RECONNECT_GRACE_MS);
}

export function cancelReconnectGrace(roomCode: string, side: Side): void {
  const match = matchesByRoomCode.get(roomCode);
  const timer = match?.graceTimers[side];
  if (match && timer) {
    clearTimeout(timer);
    delete match.graceTimers[side];
  }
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

/** Rematch: when both players have asked, spin up a fresh match in the same room. */
export function requestRematch(io: IO, room: Room, side: Side): { ok: true } | { ok: false; error: string } {
  const match = matchesByRoomCode.get(room.code);
  if (!match || match.state.phase !== 'ended') return { ok: false, error: 'No finished match to rematch.' };
  const player = room.players.find((p) => p.side === side);
  if (!player) return { ok: false, error: 'Player not in room.' };
  player.wantsRematch = true;

  const other = room.players.find((p) => p.side !== side);
  if (other?.wantsRematch) {
    for (const p of room.players) p.wantsRematch = false;
    startMatchForRoom(io, room);
  } else if (other?.socketId) {
    io.to(other.socketId).emit('match:rematchRequested');
  }
  return { ok: true };
}

export function getMatchState(roomCode: string): MatchState | undefined {
  return matchesByRoomCode.get(roomCode)?.state;
}

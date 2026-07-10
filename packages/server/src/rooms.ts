import { randomBytes, randomUUID } from 'node:crypto';
import type { Side } from '@chaos-mode-cr/shared';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I ambiguity

export interface RoomPlayer {
  playerToken: string;
  socketId: string | null;
  side: Side;
  deck: string[] | null; // validated at submit time; null = starter deck
  wantsRematch: boolean;
}

export interface Room {
  code: string;
  players: RoomPlayer[];
  createdAt: number;
}

const rooms = new Map<string, Room>();

function generateRoomCode(): string {
  let code: string;
  do {
    const bytes = randomBytes(4);
    code = Array.from(bytes, (b) => ROOM_CODE_CHARS[b % ROOM_CODE_CHARS.length]).join('');
  } while (rooms.has(code));
  return code;
}

export function createRoom(deck: string[] | null): { room: Room; playerToken: string; side: Side } {
  const code = generateRoomCode();
  const playerToken = randomUUID();
  const room: Room = {
    code,
    players: [{ playerToken, socketId: null, side: 'bottom', deck, wantsRematch: false }],
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return { room, playerToken, side: 'bottom' };
}

export function joinRoom(
  code: string,
  deck: string[] | null
): { room: Room; playerToken: string; side: Side } | { error: string } {
  const room = rooms.get(code.toUpperCase());
  if (!room) return { error: 'Room not found.' };
  if (room.players.length >= 2) return { error: 'Room is full.' };
  const playerToken = randomUUID();
  const side: Side = 'top';
  room.players.push({ playerToken, socketId: null, side, deck, wantsRematch: false });
  return { room, playerToken, side };
}

export function getRoom(code: string): Room | undefined {
  return rooms.get(code.toUpperCase());
}

export function deleteRoom(code: string): void {
  rooms.delete(code.toUpperCase());
}

export function attachSocket(code: string, playerToken: string, socketId: string): boolean {
  const room = rooms.get(code.toUpperCase());
  if (!room) return false;
  const player = room.players.find((p) => p.playerToken === playerToken);
  if (!player) return false;
  player.socketId = socketId;
  return true;
}

/** Reattaches a returning player by token within the reconnect grace window. */
export function rejoinRoom(
  code: string,
  playerToken: string,
  socketId: string
): { room: Room; player: RoomPlayer } | { error: string } {
  const room = rooms.get(code.toUpperCase());
  if (!room) return { error: 'Room no longer exists.' };
  const player = room.players.find((p) => p.playerToken === playerToken);
  if (!player) return { error: 'Unknown player token.' };
  player.socketId = socketId;
  return { room, player };
}

export function detachSocket(socketId: string): { room: Room; player: RoomPlayer } | undefined {
  for (const room of rooms.values()) {
    const player = room.players.find((p) => p.socketId === socketId);
    if (player) {
      player.socketId = null;
      return { room, player };
    }
  }
  return undefined;
}

export function findRoomBySocket(socketId: string): { room: Room; player: RoomPlayer } | undefined {
  for (const room of rooms.values()) {
    const player = room.players.find((p) => p.socketId === socketId);
    if (player) return { room, player };
  }
  return undefined;
}

export function bothPlayersConnected(room: Room): boolean {
  return room.players.length === 2 && room.players.every((p) => p.socketId !== null);
}

export function allPlayersDisconnected(room: Room): boolean {
  return room.players.every((p) => p.socketId === null);
}

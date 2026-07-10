import { randomBytes, randomUUID } from 'node:crypto';
import type { Side } from '@chaos-mode-cr/shared';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I ambiguity

export interface RoomPlayer {
  playerToken: string;
  socketId: string | null;
  side: Side;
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

export function createRoom(): { room: Room; playerToken: string; side: Side } {
  const code = generateRoomCode();
  const playerToken = randomUUID();
  const room: Room = {
    code,
    players: [{ playerToken, socketId: null, side: 'bottom' }],
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return { room, playerToken, side: 'bottom' };
}

export function joinRoom(code: string): { room: Room; playerToken: string; side: Side } | { error: string } {
  const room = rooms.get(code.toUpperCase());
  if (!room) return { error: 'Room not found.' };
  if (room.players.length >= 2) return { error: 'Room is full.' };
  const playerToken = randomUUID();
  const side: Side = 'top';
  room.players.push({ playerToken, socketId: null, side });
  return { room, playerToken, side };
}

export function getRoom(code: string): Room | undefined {
  return rooms.get(code.toUpperCase());
}

export function attachSocket(code: string, playerToken: string, socketId: string): boolean {
  const room = rooms.get(code.toUpperCase());
  if (!room) return false;
  const player = room.players.find((p) => p.playerToken === playerToken);
  if (!player) return false;
  player.socketId = socketId;
  return true;
}

export function detachSocket(socketId: string): Room | undefined {
  for (const room of rooms.values()) {
    const player = room.players.find((p) => p.socketId === socketId);
    if (player) {
      player.socketId = null;
      return room;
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

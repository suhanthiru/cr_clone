import { createServer } from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { validateDeck, type ClientToServerEvents, type ServerToClientEvents } from '@chaos-mode-cr/shared';
import {
  attachSocket,
  createRoom,
  detachSocket,
  findRoomBySocket,
  joinRoom,
  rejoinRoom,
  allPlayersDisconnected,
} from './rooms.js';
import {
  beginReconnectGrace,
  cancelReconnectGrace,
  destroyRoom,
  handleDeploy,
  handleModifierPick,
  hasLiveMatch,
  requestRematch,
  sendSnapshotTo,
  startMatchForRoom,
} from './match-manager.js';

const PORT = Number(process.env.PORT ?? 4000);
// In production CLIENT_ORIGIN must be set to lock CORS to the real deployed frontend.
// Locally, Vite's dev port shifts around (port conflicts across sessions), so with no
// CLIENT_ORIGIN set we allow any localhost origin instead of hardcoding one port.
const CLIENT_ORIGIN: string | RegExp = process.env.CLIENT_ORIGIN ?? /^http:\/\/localhost:\d+$/;

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));
app.get('/health', (_req, res) => res.json({ ok: true }));

const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: CLIENT_ORIGIN },
});

/** Returns the validated deck or null (null = use starter deck); never trusts the client blindly. */
function sanitizeDeck(deck: string[] | undefined): { deck: string[] | null } | { error: string } {
  if (!deck) return { deck: null };
  const check = validateDeck(deck);
  if (!check.ok) return { error: check.error };
  return { deck };
}

io.on('connection', (socket) => {
  socket.on('room:create', ({ deck }, callback) => {
    const sanitized = sanitizeDeck(deck);
    if ('error' in sanitized) return; // create acks have no error channel; client pre-validates, this guards abuse
    const { room, playerToken, side } = createRoom(sanitized.deck);
    attachSocket(room.code, playerToken, socket.id);
    socket.join(room.code);
    callback({ roomCode: room.code, playerToken, side });
    console.log(`[room] created ${room.code}`);
  });

  socket.on('room:join', ({ roomCode, deck }, callback) => {
    const sanitized = sanitizeDeck(deck);
    if ('error' in sanitized) {
      callback({ ok: false, error: sanitized.error });
      return;
    }
    const result = joinRoom(roomCode, sanitized.deck);
    if ('error' in result) {
      callback({ ok: false, error: result.error });
      return;
    }
    const { room, playerToken, side } = result;
    attachSocket(room.code, playerToken, socket.id);
    socket.join(room.code);
    callback({ ok: true, playerToken, side });
    socket.to(room.code).emit('room:opponentJoined');
    console.log(`[room] ${socket.id} joined ${room.code}`);
    startMatchForRoom(io, room);
  });

  socket.on('room:rejoin', ({ roomCode, playerToken }, callback) => {
    const result = rejoinRoom(roomCode, playerToken, socket.id);
    if ('error' in result) {
      callback({ ok: false, error: result.error });
      return;
    }
    const { room, player } = result;
    socket.join(room.code);
    cancelReconnectGrace(room.code, player.side);
    callback({ ok: true, side: player.side });
    socket.to(room.code).emit('room:opponentReconnected');
    sendSnapshotTo(io, room.code, player.side, socket.id);
    console.log(`[room] ${socket.id} rejoined ${room.code} as ${player.side}`);
  });

  socket.on('match:deploy', ({ unitDefId, x, y }, callback) => {
    const found = findRoomBySocket(socket.id);
    if (!found) {
      callback({ ok: false, error: 'Not in a room.' });
      return;
    }
    callback(handleDeploy(found.room.code, found.player.side, unitDefId, x, y));
  });

  socket.on('modifier:pick', ({ modifierId }, callback) => {
    const found = findRoomBySocket(socket.id);
    if (!found) {
      callback({ ok: false, error: 'Not in a room.' });
      return;
    }
    callback(handleModifierPick(io, found.room.code, found.player.side, modifierId));
  });

  socket.on('match:rematch', ({ deck }, callback) => {
    const found = findRoomBySocket(socket.id);
    if (!found) {
      callback({ ok: false, error: 'Not in a room.' });
      return;
    }
    const sanitized = sanitizeDeck(deck);
    if ('error' in sanitized) {
      callback({ ok: false, error: sanitized.error });
      return;
    }
    if (sanitized.deck) found.player.deck = sanitized.deck;
    callback(requestRematch(io, found.room, found.player.side));
  });

  socket.on('disconnect', () => {
    const found = detachSocket(socket.id);
    if (!found) return;
    const { room, player } = found;
    console.log(`[room] ${socket.id} left ${room.code}`);
    if (hasLiveMatch(room.code)) {
      // Mid-match drop: pause the sim and give them a grace window to return.
      socket.to(room.code).emit('room:opponentLeft');
      beginReconnectGrace(io, room.code, player.side);
      if (allPlayersDisconnected(room)) destroyRoom(room.code); // nobody left to wait for
    } else {
      socket.to(room.code).emit('room:opponentLeft');
      if (allPlayersDisconnected(room)) destroyRoom(room.code);
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`[server] listening on :${PORT}`);
});

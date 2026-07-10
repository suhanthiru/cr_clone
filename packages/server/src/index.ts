import { createServer } from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@chaos-mode-cr/shared';
import { attachSocket, createRoom, detachSocket, findRoomBySocket, joinRoom } from './rooms.js';
import { handleDeploy, startMatchForRoom, stopMatchForRoom } from './match-manager.js';

const PORT = Number(process.env.PORT ?? 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN ?? 'http://localhost:5173';

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));
app.get('/health', (_req, res) => res.json({ ok: true }));

const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: CLIENT_ORIGIN },
});

io.on('connection', (socket) => {
  socket.on('room:create', (callback) => {
    const { room, playerToken, side } = createRoom();
    attachSocket(room.code, playerToken, socket.id);
    socket.join(room.code);
    callback({ roomCode: room.code, playerToken, side });
    console.log(`[room] created ${room.code}`);
  });

  socket.on('room:join', ({ roomCode }, callback) => {
    const result = joinRoom(roomCode);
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

  socket.on('match:deploy', ({ unitDefId, x, y }, callback) => {
    const found = findRoomBySocket(socket.id);
    if (!found) {
      callback({ ok: false, error: 'Not in a room.' });
      return;
    }
    const result = handleDeploy(found.room.code, found.player.side, unitDefId, x, y);
    callback(result);
  });

  socket.on('disconnect', () => {
    const room = detachSocket(socket.id);
    if (room) {
      socket.to(room.code).emit('room:opponentLeft');
      console.log(`[room] ${socket.id} left ${room.code}`);
      stopMatchForRoom(room.code);
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`[server] listening on :${PORT}`);
});

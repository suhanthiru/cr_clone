// Passive bot for UI testing: joins a room, answers chaos picks instantly,
// deploys a unit occasionally so the human side has something to shoot at.
import { io } from 'socket.io-client';

const roomCode = process.argv[2];
const socket = io('http://localhost:4000');
let lastDeploy = -Infinity;

socket.on('modifier:offer', ({ options }) => {
  socket.emit('modifier:pick', { modifierId: options[1]?.id ?? options[0].id, }, (res) => {
    console.log('[bot] picked:', res.ok ? 'ok' : res.error);
  });
});

socket.emit('room:join', { roomCode }, (res) => {
  console.log('[bot] join:', res.ok ? `ok (${res.side})` : res.error);
  if (!res.ok) process.exit(1);
});

socket.on('match:snapshot', (snap) => {
  if (snap.phase !== 'battle') return;
  if (snap.simClockMs - lastDeploy >= 6000 && snap.self.elixir >= 5) {
    lastDeploy = snap.simClockMs;
    socket.emit('match:deploy', { unitDefId: snap.self.hand[0], x: 9, y: 20 }, () => {});
  }
  if (snap.phase === 'ended') console.log('[bot] match ended, winner:', snap.winnerSide);
});

socket.on('match:rematchRequested', () => {
  console.log('[bot] rematch requested by opponent — accepting');
  socket.emit('match:rematch', {}, () => {});
});

setTimeout(() => { console.log('[bot] shutting down'); process.exit(0); }, 10 * 60 * 1000);

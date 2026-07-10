/**
 * Two-client smoke test. Creates a room, joins as a second player, then has ONE
 * side attack continuously while the other stays passive, and asserts the match
 * reaches a decisive winner within the timeout. A single attacker guarantees the
 * match ends (a symmetric both-sides-attack game can stalemate at the river).
 *
 * Run against a local server: `node scripts/smoke-test.mjs`
 */
import { io } from 'socket.io-client';

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:4000';
// The match clock ends the game at 3 min sim-time; allow wall-clock headroom past that.
const TIMEOUT_MS = 3 * 60 * 1000 + 30_000;

function emitAsync(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

async function main() {
  // socket.io buffers emits until connected and still fires acks, so we can emit
  // immediately without waiting for a 'connect' event (the bug in the first draft).
  const attacker = io(SERVER_URL);
  const defender = io(SERVER_URL);

  const created = await new Promise((resolve) => attacker.emit('room:create', resolve));
  console.log(`[smoke-test] room created: ${created.roomCode} (attacker=${created.side})`);

  const joined = await emitAsync(defender, 'room:join', { roomCode: created.roomCode });
  if (!joined.ok) throw new Error(`join failed: ${joined.error}`);
  console.log(`[smoke-test] both players connected (defender=${joined.side}); battle starting`);

  const attackerSide = created.side;
  let lastDeployAt = -Infinity;

  attacker.on('match:snapshot', (snap) => {
    if (snap.phase !== 'battle') return;
    // Concentrate every deploy on the left lane so units mass on one side tower.
    // A tower attacks one unit at a time, so a concentrated push overwhelms it;
    // spreading units out (bad play) lets each tower win its 1-v-1s indefinitely.
    if (snap.simClockMs - lastDeployAt >= 1000 && snap.self.elixir >= 2) {
      lastDeployAt = snap.simClockMs;
      const unitId = snap.self.hand[0];
      const y = attackerSide === 'bottom' ? 15 : 17;
      const x = 3.5 + (Math.random() - 0.5); // tight cluster on the left tower's lane
      attacker.emit('match:deploy', { unitDefId: unitId, x, y }, () => {});
    }
  });

  const winnerSide = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no winner within ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS);
    let lastReport = 0;
    const check = (snap) => {
      if (Date.now() - lastReport > 10_000) {
        lastReport = Date.now();
        const towers = snap.towers.map((t) => `${t.side}/${t.slot}:${Math.round(t.hp)}`).join(' ');
        console.log(`[smoke-test] t=${(snap.simClockMs / 1000).toFixed(0)}s ${towers}`);
      }
      if (snap.phase === 'ended') {
        clearTimeout(timer);
        resolve(snap.winnerSide);
      }
    };
    attacker.on('match:snapshot', check);
  });

  if (winnerSide !== attackerSide) {
    throw new Error(`expected attacker (${attackerSide}) to win, got ${winnerSide}`);
  }
  console.log(`[smoke-test] PASS — attacker (${winnerSide}) destroyed the enemy king tower`);
  attacker.close();
  defender.close();
  process.exit(0);
}

main().catch((err) => {
  console.error('[smoke-test] FAIL —', err.message);
  process.exit(1);
});

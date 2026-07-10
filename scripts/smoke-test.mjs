/**
 * Two-client smoke test. Creates a room, joins as a second player, then has ONE
 * side attack continuously while the other stays passive, and asserts the match
 * reaches a decisive winner. Both clients answer chaos picks instantly so the
 * pick phase doesn't stall the clock. A single attacker guarantees a crown lead
 * at regulation end (no overtime stalemate).
 *
 * Run against a local server: `node scripts/smoke-test.mjs`
 */
import { io } from 'socket.io-client';

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:4000';
// Regulation is 3 min of sim time; picks pause the clock briefly. Allow slack.
const TIMEOUT_MS = 4 * 60 * 1000;

function emitAsync(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function answerChaosPicks(socket, label) {
  socket.on('modifier:offer', ({ options }) => {
    socket.emit('modifier:pick', { modifierId: options[0].id }, (res) => {
      console.log(`[smoke-test] ${label} picked ${options[0].id}: ${res.ok ? 'ok' : res.error}`);
    });
  });
}

async function main() {
  const attacker = io(SERVER_URL);
  const defender = io(SERVER_URL);
  answerChaosPicks(attacker, 'attacker');
  answerChaosPicks(defender, 'defender');

  const created = await emitAsync(attacker, 'room:create', {});
  console.log(`[smoke-test] room created: ${created.roomCode} (attacker=${created.side})`);

  const joined = await emitAsync(defender, 'room:join', { roomCode: created.roomCode });
  if (!joined.ok) throw new Error(`join failed: ${joined.error}`);
  console.log(`[smoke-test] both players connected (defender=${joined.side}); battle starting`);

  const attackerSide = created.side;
  let lastDeploy = -Infinity;

  attacker.on('match:snapshot', (snap) => {
    if (snap.phase !== 'battle') return;
    // Concentrate every deploy on the left lane so units mass on one side tower.
    if (snap.simClockMs - lastDeploy >= 1000 && snap.self.elixir >= 2) {
      lastDeploy = snap.simClockMs;
      const unitId = snap.self.hand[0];
      const y = attackerSide === 'bottom' ? 15 : 17;
      const x = 3.5 + (Math.random() - 0.5);
      attacker.emit('match:deploy', { unitDefId: unitId, x, y }, () => {});
    }
  });

  const finalSnap = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no winner within ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS);
    let lastReport = 0;
    attacker.on('match:snapshot', (snap) => {
      if (Date.now() - lastReport > 10_000) {
        lastReport = Date.now();
        const towers = snap.towers.map((t) => `${t.side}/${t.slot}:${Math.round(t.hp)}`).join(' ');
        console.log(`[smoke-test] t=${(snap.simClockMs / 1000).toFixed(0)}s phase=${snap.phase}${snap.overtime ? ' OT' : ''} ${towers}`);
      }
      if (snap.phase === 'ended') {
        clearTimeout(timer);
        resolve(snap);
      }
    });
  });

  if (finalSnap.winnerSide !== attackerSide) {
    throw new Error(`expected attacker (${attackerSide}) to win, got ${finalSnap.winnerSide}`);
  }
  const mods = finalSnap.self.activeModifiers.map((m) => m.id).join(', ');
  console.log(`[smoke-test] PASS — attacker (${finalSnap.winnerSide}) won; modifiers stacked: [${mods}]`);
  attacker.close();
  defender.close();
  process.exit(0);
}

main().catch((err) => {
  console.error('[smoke-test] FAIL —', err.message);
  process.exit(1);
});

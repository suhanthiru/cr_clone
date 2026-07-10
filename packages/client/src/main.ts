import { socket } from './socket.js';
import { renderFrame, screenToArena, CANVAS_WIDTH, CANVAS_HEIGHT } from './render/canvas.js';
import { getUnitDefinition, isValidDeployPosition, type MatchSnapshot, type Side } from '@chaos-mode-cr/shared';
import './style.css';

const app = document.querySelector<HTMLDivElement>('#app')!;

app.innerHTML = `
  <main class="lobby" id="lobby-view">
    <h1>Chaos Mode CR</h1>
    <p id="status">Connecting to server…</p>
    <div id="controls" class="controls" hidden>
      <button id="create-btn">Create Match</button>
      <div class="join-row">
        <input id="room-input" maxlength="4" placeholder="ROOM CODE" autocapitalize="characters" />
        <button id="join-btn">Join</button>
      </div>
    </div>
    <div id="room-info" class="room-info" hidden>
      <p>Room code: <strong id="room-code"></strong></p>
      <p id="opponent-status">Waiting for opponent…</p>
    </div>
  </main>
  <main class="battle" id="battle-view" hidden>
    <div class="battle-header">
      <div class="elixir-bar"><div class="elixir-fill" id="elixir-fill"></div><span id="elixir-label">0</span></div>
      <div id="match-status"></div>
    </div>
    <canvas id="arena" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}"></canvas>
    <div class="hand" id="hand"></div>
  </main>
`;

const statusEl = document.querySelector<HTMLParagraphElement>('#status')!;
const controlsEl = document.querySelector<HTMLDivElement>('#controls')!;
const createBtn = document.querySelector<HTMLButtonElement>('#create-btn')!;
const joinBtn = document.querySelector<HTMLButtonElement>('#join-btn')!;
const roomInput = document.querySelector<HTMLInputElement>('#room-input')!;
const roomInfoEl = document.querySelector<HTMLDivElement>('#room-info')!;
const roomCodeEl = document.querySelector<HTMLElement>('#room-code')!;
const opponentStatusEl = document.querySelector<HTMLParagraphElement>('#opponent-status')!;

const lobbyView = document.querySelector<HTMLElement>('#lobby-view')!;
const battleView = document.querySelector<HTMLElement>('#battle-view')!;
const canvas = document.querySelector<HTMLCanvasElement>('#arena')!;
const ctx = canvas.getContext('2d')!;
const handEl = document.querySelector<HTMLDivElement>('#hand')!;
const elixirFillEl = document.querySelector<HTMLDivElement>('#elixir-fill')!;
const elixirLabelEl = document.querySelector<HTMLSpanElement>('#elixir-label')!;
const matchStatusEl = document.querySelector<HTMLDivElement>('#match-status')!;

let mySide: Side | null = null;
let latestSnapshot: MatchSnapshot | null = null;
let selectedCard: string | null = null;
let hoverArena: { x: number; y: number } | null = null;

socket.on('connect', () => {
  statusEl.textContent = 'Connected. Create a match or join one.';
  controlsEl.hidden = false;
});

socket.on('disconnect', () => {
  statusEl.textContent = 'Disconnected — attempting to reconnect…';
  controlsEl.hidden = true;
});

socket.on('room:opponentJoined', () => {
  opponentStatusEl.textContent = 'Opponent connected! Starting battle…';
});

socket.on('room:opponentLeft', () => {
  opponentStatusEl.textContent = 'Opponent disconnected.';
});

socket.on('match:snapshot', (snapshot) => {
  latestSnapshot = snapshot;
  if (lobbyView.hidden === false && snapshot.phase !== 'waiting') {
    lobbyView.hidden = true;
    battleView.hidden = false;
  }
  renderHand(snapshot);
  renderElixir(snapshot);
  renderMatchStatus(snapshot);
});

createBtn.addEventListener('click', () => {
  socket.emit('room:create', ({ roomCode, side }) => {
    mySide = side;
    roomCodeEl.textContent = roomCode;
    controlsEl.hidden = true;
    roomInfoEl.hidden = false;
  });
});

joinBtn.addEventListener('click', () => {
  const roomCode = roomInput.value.trim().toUpperCase();
  if (!roomCode) return;
  socket.emit('room:join', { roomCode }, (res) => {
    if (!res.ok) {
      statusEl.textContent = `Join failed: ${res.error}`;
      return;
    }
    mySide = res.side;
    roomCodeEl.textContent = roomCode;
    controlsEl.hidden = true;
    roomInfoEl.hidden = false;
    opponentStatusEl.textContent = 'Joined! Starting battle…';
  });
});

function renderHand(snapshot: MatchSnapshot): void {
  handEl.innerHTML = '';
  for (const unitId of snapshot.self.hand) {
    const def = getUnitDefinition(unitId);
    const card = document.createElement('button');
    card.className = 'card';
    card.dataset.unitId = unitId;
    const affordable = snapshot.self.elixir >= def.cost;
    card.disabled = !affordable;
    if (selectedCard === unitId) card.classList.add('selected');
    card.innerHTML = `<span class="card-icon">${def.visual.icon}</span><span class="card-name">${def.name}</span><span class="card-cost">${def.cost}</span>`;
    card.addEventListener('click', () => {
      selectedCard = selectedCard === unitId ? null : unitId;
      renderHand(snapshot);
    });
    handEl.appendChild(card);
  }
}

function renderElixir(snapshot: MatchSnapshot): void {
  const pct = (snapshot.self.elixir / 10) * 100;
  elixirFillEl.style.width = `${pct}%`;
  elixirLabelEl.textContent = snapshot.self.elixir.toFixed(1);
}

function renderMatchStatus(snapshot: MatchSnapshot): void {
  if (snapshot.phase === 'ended') {
    const won = snapshot.winnerSide === mySide;
    matchStatusEl.textContent = won ? 'Victory!' : 'Defeat.';
  } else {
    matchStatusEl.textContent = '';
  }
}

canvas.addEventListener('mousemove', (e) => {
  if (!selectedCard || !mySide) return;
  const rect = canvas.getBoundingClientRect();
  const sx = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
  const sy = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
  hoverArena = screenToArena(mySide, sx, sy);
});

canvas.addEventListener('mouseleave', () => {
  hoverArena = null;
});

canvas.addEventListener('click', (e) => {
  if (!selectedCard || !mySide) return;
  const rect = canvas.getBoundingClientRect();
  const sx = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
  const sy = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
  const { x, y } = screenToArena(mySide, sx, sy);
  if (!isValidDeployPosition(mySide, x, y)) return;

  const unitId = selectedCard;
  socket.emit('match:deploy', { unitDefId: unitId, x, y }, (res) => {
    if (!res.ok) {
      matchStatusEl.textContent = res.error;
    }
  });
  selectedCard = null;
  hoverArena = null;
  if (latestSnapshot) renderHand(latestSnapshot);
});

function frame(): void {
  if (mySide) {
    const preview =
      hoverArena && selectedCard
        ? { x: hoverArena.x, y: hoverArena.y, valid: isValidDeployPosition(mySide, hoverArena.x, hoverArena.y) }
        : null;
    renderFrame(ctx, latestSnapshot, mySide, preview);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

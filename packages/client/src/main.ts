import { socket } from './socket.js';
import {
  renderFrame,
  screenToArena,
  ingestSnapshot,
  addBlast,
  resetRenderState,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  type DeployPreview,
} from './render/canvas.js';
import { loadSavedDeck, renderDeckBuilder } from './deck.js';
import {
  getUnitDefinition,
  isValidDeployPosition,
  MATCH_DURATION_MS,
  TOTAL_MATCH_MS,
  elixirRateMultiplier,
  type MatchSnapshot,
  type ModifierDefinition,
  type Side,
} from '@chaos-mode-cr/shared';
import './style.css';

// ── Session persistence (per-tab, so two windows can test locally) ──
const SESSION_KEY = 'chaos-arena.session.v1';
interface Session {
  roomCode: string;
  playerToken: string;
  side: Side;
}
function saveSession(s: Session): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
}
function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}
function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY);
}

// ── DOM scaffold ────────────────────────────────────────────────────
const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <main class="lobby" id="lobby-view">
    <h1>⚡ Chaos Arena</h1>
    <p class="tagline">Real-time elemental battles with a twist every 45 seconds</p>
    <p id="status">Connecting to server…</p>
    <div id="controls" class="controls" hidden>
      <button id="create-btn" class="primary">Create Match</button>
      <div class="join-row">
        <input id="room-input" maxlength="4" placeholder="ROOM CODE" autocapitalize="characters" />
        <button id="join-btn">Join</button>
      </div>
      <button id="deck-btn">🃏 Edit Deck</button>
    </div>
    <div id="room-info" class="room-info" hidden>
      <p>Room code: <strong id="room-code"></strong></p>
      <p class="share-hint">Share this code with your opponent</p>
      <p id="opponent-status">Waiting for opponent…</p>
    </div>
  </main>

  <main class="deck-view" id="deck-view" hidden></main>

  <main class="battle" id="battle-view" hidden>
    <div class="battle-header">
      <div class="hud-left">
        <span id="crowns-mine" class="crowns">👑 0</span>
        <span id="match-timer" class="timer">3:00</span>
        <span id="crowns-theirs" class="crowns">0 👑</span>
      </div>
      <div id="match-status"></div>
    </div>
    <div id="banner" class="banner" hidden></div>
    <div class="arena-wrap">
      <canvas id="arena" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}"></canvas>
      <div id="modifier-overlay" class="overlay" hidden></div>
      <div id="end-overlay" class="overlay" hidden></div>
    </div>
    <div class="modifier-chips" id="modifier-chips"></div>
    <div class="elixir-row">
      <div class="elixir-bar"><div class="elixir-fill" id="elixir-fill"></div><span id="elixir-label">0</span></div>
      <span id="elixir-mult" class="elixir-mult" hidden>x2</span>
    </div>
    <div class="hand" id="hand"></div>
  </main>
`;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const statusEl = $('#status');
const controlsEl = $('#controls');
const roomInfoEl = $('#room-info');
const roomCodeEl = $('#room-code');
const opponentStatusEl = $('#opponent-status');
const lobbyView = $('#lobby-view');
const deckView = $('#deck-view');
const battleView = $('#battle-view');
const canvas = $('#arena') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const handEl = $('#hand');
const elixirFillEl = $('#elixir-fill');
const elixirLabelEl = $('#elixir-label');
const elixirMultEl = $('#elixir-mult');
const matchStatusEl = $('#match-status');
const timerEl = $('#match-timer');
const crownsMineEl = $('#crowns-mine');
const crownsTheirsEl = $('#crowns-theirs');
const bannerEl = $('#banner');
const modifierOverlayEl = $('#modifier-overlay');
const endOverlayEl = $('#end-overlay');
const modifierChipsEl = $('#modifier-chips');

// ── Client state ────────────────────────────────────────────────────
let mySide: Side | null = null;
let latestSnapshot: MatchSnapshot | null = null;
let selectedCard: string | null = null;
let hoverArena: { x: number; y: number } | null = null;
let currentDeck: string[] = loadSavedDeck();
let offerDeadline = 0;
let matchEnded = false;

function showView(view: 'lobby' | 'deck' | 'battle'): void {
  lobbyView.hidden = view !== 'lobby';
  deckView.hidden = view !== 'deck';
  battleView.hidden = view !== 'battle';
}

function resetToLobby(): void {
  clearSession();
  mySide = null;
  latestSnapshot = null;
  selectedCard = null;
  matchEnded = false;
  resetRenderState();
  endOverlayEl.hidden = true;
  modifierOverlayEl.hidden = true;
  bannerEl.hidden = true;
  roomInfoEl.hidden = true;
  controlsEl.hidden = false;
  showView('lobby');
}

// ── Socket lifecycle & reconnect ────────────────────────────────────
socket.on('connect', () => {
  const session = loadSession();
  if (session) {
    socket.emit('room:rejoin', { roomCode: session.roomCode, playerToken: session.playerToken }, (res) => {
      if (res.ok) {
        mySide = res.side;
        showBanner('Reconnected!', 2000);
        showView('battle');
      } else {
        resetToLobby();
        statusEl.textContent = 'Previous match is gone. Start a new one!';
      }
    });
    return;
  }
  statusEl.textContent = 'Connected. Create a match or join one.';
  controlsEl.hidden = false;
});

socket.on('disconnect', () => {
  if (loadSession() && !matchEnded) {
    showBanner('Connection lost — reconnecting…');
  } else {
    statusEl.textContent = 'Disconnected — attempting to reconnect…';
    controlsEl.hidden = true;
  }
});

socket.on('room:opponentJoined', () => {
  opponentStatusEl.textContent = 'Opponent connected! Starting battle…';
});

socket.on('room:opponentLeft', () => {
  opponentStatusEl.textContent = 'Opponent disconnected.';
  if (!matchEnded && latestSnapshot) {
    showBanner('Opponent disconnected — match paused while they reconnect…');
  }
});

socket.on('room:opponentReconnected', () => {
  showBanner('Opponent is back!', 2000);
});

// ── Lobby actions ───────────────────────────────────────────────────
$('#create-btn').addEventListener('click', () => {
  socket.emit('room:create', { deck: currentDeck }, ({ roomCode, playerToken, side }) => {
    mySide = side;
    saveSession({ roomCode, playerToken, side });
    roomCodeEl.textContent = roomCode;
    controlsEl.hidden = true;
    roomInfoEl.hidden = false;
  });
});

$('#join-btn').addEventListener('click', () => {
  const roomCode = ($('#room-input') as HTMLInputElement).value.trim().toUpperCase();
  if (!roomCode) return;
  socket.emit('room:join', { roomCode, deck: currentDeck }, (res) => {
    if (!res.ok) {
      statusEl.textContent = `Join failed: ${res.error}`;
      return;
    }
    mySide = res.side;
    saveSession({ roomCode, playerToken: res.playerToken, side: res.side });
    roomCodeEl.textContent = roomCode;
    controlsEl.hidden = true;
    roomInfoEl.hidden = false;
    opponentStatusEl.textContent = 'Joined! Starting battle…';
  });
});

$('#deck-btn').addEventListener('click', () => {
  showView('deck');
  renderDeckBuilder(deckView, currentDeck, (deck) => {
    currentDeck = deck;
    showView('lobby');
  });
});

// ── Snapshot-driven rendering ───────────────────────────────────────
socket.on('match:snapshot', (snapshot) => {
  latestSnapshot = snapshot;
  ingestSnapshot(snapshot);
  if (battleView.hidden && snapshot.phase !== 'waiting') {
    showView('battle');
  }
  // A fresh battle snapshot after an ended match means the rematch started.
  if (matchEnded && (snapshot.phase === 'battle' || snapshot.phase === 'modifier_pick')) {
    matchEnded = false;
    endOverlayEl.hidden = true;
    selectedCard = null;
  }
  renderHand(snapshot);
  renderElixir(snapshot);
  renderHud(snapshot);
  renderModifierChips(snapshot);
  syncModifierOverlay(snapshot);
  if (snapshot.phase === 'ended' && !matchEnded) {
    matchEnded = true;
    bannerEl.hidden = true;
    showEndScreen(snapshot);
  }
});

socket.on('modifier:offer', ({ options, deadlineMs }) => {
  offerDeadline = deadlineMs;
  renderModifierOffer(options);
});

socket.on('modifier:resolved', ({ picks }) => {
  modifierOverlayEl.hidden = true;
  if (!mySide) return;
  const theirSide: Side = mySide === 'bottom' ? 'top' : 'bottom';
  const mine = picks[mySide];
  const theirs = picks[theirSide];
  const parts: string[] = [];
  if (mine) parts.push(`You: ${mine.name}`);
  if (theirs) parts.push(`Opponent: ${theirs.name}`);
  if (parts.length) showBanner(`⚡ Chaos strikes! ${parts.join(' · ')}`, 3500);
});

socket.on('match:rematchRequested', () => {
  const note = endOverlayEl.querySelector<HTMLParagraphElement>('#rematch-note');
  if (note) note.textContent = 'Opponent wants a rematch!';
});

// ── HUD pieces ──────────────────────────────────────────────────────
function showBanner(text: string, autoHideMs?: number): void {
  bannerEl.textContent = text;
  bannerEl.hidden = false;
  if (autoHideMs) {
    const current = text;
    setTimeout(() => {
      if (bannerEl.textContent === current) bannerEl.hidden = true;
    }, autoHideMs);
  }
}

/**
 * The hand uses four PERSISTENT buttons updated in place. Rebuilding the DOM on
 * every 10 Hz snapshot (the old approach) destroyed the button mid-click whenever
 * a snapshot landed between pointerdown and click — which is why card taps
 * frequently didn't register.
 */
const handSlots: HTMLButtonElement[] = [];

function ensureHandSlots(): void {
  if (handSlots.length) return;
  for (let i = 0; i < 4; i++) {
    const card = document.createElement('button');
    card.className = 'card';
    card.innerHTML = `<span class="card-icon"></span><span class="card-name"></span><span class="card-cost"></span>`;
    card.addEventListener('click', () => {
      const unitId = card.dataset.unitId;
      if (!unitId || card.disabled) return;
      selectedCard = selectedCard === unitId ? null : unitId;
      if (latestSnapshot) renderHand(latestSnapshot);
    });
    handSlots.push(card);
    handEl.appendChild(card);
  }
}

function renderHand(snapshot: MatchSnapshot): void {
  ensureHandSlots();
  snapshot.self.hand.forEach((unitId, i) => {
    const card = handSlots[i];
    if (!card) return;
    const def = getUnitDefinition(unitId);
    if (card.dataset.unitId !== unitId) {
      card.dataset.unitId = unitId;
      card.querySelector('.card-icon')!.textContent = def.visual.icon;
      card.querySelector('.card-name')!.textContent = def.name;
      card.querySelector('.card-cost')!.textContent = String(def.cost);
      card.classList.remove('card-enter');
      void card.offsetWidth; // restart the deal-in animation
      card.classList.add('card-enter');
    }
    const affordable = snapshot.self.elixir >= def.cost;
    card.disabled = !affordable || snapshot.phase !== 'battle';
    card.classList.toggle('selected', selectedCard === unitId);
  });
}

function renderElixir(snapshot: MatchSnapshot): void {
  const pct = (snapshot.self.elixir / 10) * 100;
  elixirFillEl.style.width = `${pct}%`;
  elixirLabelEl.textContent = snapshot.self.elixir.toFixed(1);
  const mult = elixirRateMultiplier(snapshot.simClockMs);
  elixirMultEl.hidden = mult <= 1;
  elixirMultEl.textContent = `x${mult}`;
  elixirMultEl.classList.toggle('triple', mult >= 3);
}

function crownsFor(snapshot: MatchSnapshot, side: Side): number {
  const enemy: Side = side === 'bottom' ? 'top' : 'bottom';
  return snapshot.towers.filter((t) => t.side === enemy && !t.alive).length;
}

function renderHud(snapshot: MatchSnapshot): void {
  if (!mySide) return;
  const theirSide: Side = mySide === 'bottom' ? 'top' : 'bottom';
  crownsMineEl.textContent = `👑 ${crownsFor(snapshot, mySide)}`;
  crownsTheirsEl.textContent = `${crownsFor(snapshot, theirSide)} 👑`;

  const limit = snapshot.overtime ? TOTAL_MATCH_MS : MATCH_DURATION_MS;
  const remaining = Math.max(0, limit - snapshot.simClockMs);
  const m = Math.floor(remaining / 60000);
  const s = Math.floor((remaining % 60000) / 1000);
  timerEl.textContent = `${snapshot.overtime ? 'OT ' : ''}${m}:${String(s).padStart(2, '0')}`;
  timerEl.classList.toggle('overtime', snapshot.overtime);
}

function renderModifierChips(snapshot: MatchSnapshot): void {
  const mine = snapshot.self.activeModifiers;
  const theirs = snapshot.opponent.activeModifiers;
  modifierChipsEl.innerHTML = '';
  if (mine.length === 0 && theirs.length === 0) return;
  const mkRow = (label: string, mods: ModifierDefinition[], cls: string) => {
    const row = document.createElement('div');
    row.className = `chip-row ${cls}`;
    row.innerHTML = `<span class="chip-label">${label}</span>` +
      mods.map((m) => `<span class="chip" title="${m.description}">${m.name}</span>`).join('');
    return row;
  };
  if (mine.length) modifierChipsEl.appendChild(mkRow('You', mine, 'mine'));
  if (theirs.length) modifierChipsEl.appendChild(mkRow('Foe', theirs, 'theirs'));
}

// ── Modifier pick overlay ───────────────────────────────────────────
function renderModifierOffer(options: ModifierDefinition[]): void {
  modifierOverlayEl.innerHTML = `
    <div class="pick-panel">
      <h2>⚡ Chaos Pick</h2>
      <p>Choose one — your opponent is choosing too. <span id="pick-countdown"></span></p>
      <div class="pick-options">
        ${options
          .map(
            (m) => `
          <button class="pick-card rarity-${m.rarity}" data-modifier-id="${m.id}">
            <span class="pick-name">${m.name}</span>
            <span class="pick-rarity">${m.rarity}</span>
            <span class="pick-desc">${m.description}</span>
          </button>`
          )
          .join('')}
      </div>
    </div>
  `;
  modifierOverlayEl.hidden = false;
  for (const btn of modifierOverlayEl.querySelectorAll<HTMLButtonElement>('.pick-card')) {
    btn.addEventListener('click', () => {
      const modifierId = btn.dataset.modifierId!;
      socket.emit('modifier:pick', { modifierId }, (res) => {
        if (res.ok) renderWaitingForOpponent();
      });
    });
  }
}

function renderWaitingForOpponent(): void {
  modifierOverlayEl.innerHTML = `
    <div class="pick-panel">
      <h2>⚡ Chaos Pick</h2>
      <p>Locked in. Waiting for your opponent…</p>
    </div>
  `;
}

/** Keeps the overlay consistent with server state (reconnects, opponent-committed hints, cap case). */
function syncModifierOverlay(snapshot: MatchSnapshot): void {
  if (snapshot.phase !== 'modifier_pick') {
    if (!modifierOverlayEl.hidden) modifierOverlayEl.hidden = true;
    return;
  }
  const offer = snapshot.self.pendingOffer;
  if (snapshot.self.hasCommittedPick || !offer || offer.length === 0) {
    if (modifierOverlayEl.hidden || !modifierOverlayEl.querySelector('.pick-panel')) {
      modifierOverlayEl.hidden = false;
      renderWaitingForOpponent();
    } else if (snapshot.self.hasCommittedPick && modifierOverlayEl.querySelector('.pick-card')) {
      renderWaitingForOpponent();
    }
    return;
  }
  if (modifierOverlayEl.hidden) {
    offerDeadline = snapshot.modifierPickDeadlineMs ?? Date.now() + 15000;
    renderModifierOffer(offer);
  }
}

// ── End screen & rematch ────────────────────────────────────────────
function showEndScreen(snapshot: MatchSnapshot): void {
  const won = snapshot.winnerSide === mySide;
  const draw = snapshot.winnerSide === null;
  const title = draw ? '🤝 Draw!' : won ? '🏆 Victory!' : '💀 Defeat';
  endOverlayEl.innerHTML = `
    <div class="end-panel ${draw ? 'draw' : won ? 'won' : 'lost'}">
      <h2>${title}</h2>
      <p>${crownsMineEl.textContent} — ${crownsTheirsEl.textContent}</p>
      <p id="rematch-note"></p>
      <div class="end-actions">
        <button id="rematch-btn" class="primary">Rematch</button>
        <button id="menu-btn">Back to menu</button>
      </div>
    </div>
  `;
  endOverlayEl.hidden = false;
  endOverlayEl.querySelector<HTMLButtonElement>('#rematch-btn')!.addEventListener('click', () => {
    socket.emit('match:rematch', { deck: currentDeck }, (res) => {
      if (res.ok) {
        const note = endOverlayEl.querySelector<HTMLParagraphElement>('#rematch-note');
        if (note) note.textContent = 'Rematch requested — waiting for opponent…';
      }
    });
  });
  endOverlayEl.querySelector<HTMLButtonElement>('#menu-btn')!.addEventListener('click', resetToLobby);
}

// ── Deploy interaction (pointer events cover mouse + touch) ─────────
function canvasPointToArena(e: PointerEvent): { x: number; y: number } | null {
  if (!mySide) return null;
  const rect = canvas.getBoundingClientRect();
  const sx = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
  const sy = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
  return screenToArena(mySide, sx, sy);
}

canvas.addEventListener('pointermove', (e) => {
  if (!selectedCard) return;
  hoverArena = canvasPointToArena(e);
});

canvas.addEventListener('pointerleave', () => {
  hoverArena = null;
});

canvas.addEventListener('pointerdown', (e) => {
  if (!selectedCard || !mySide) return;
  const point = canvasPointToArena(e);
  if (!point) return;
  const def = getUnitDefinition(selectedCard);
  if (!isValidDeployPosition(mySide, point.x, point.y, def.spell !== undefined)) return;

  const deployed = selectedCard;
  socket.emit('match:deploy', { unitDefId: deployed, x: point.x, y: point.y }, (res) => {
    if (!res.ok) {
      showBanner(res.error, 1500);
      return;
    }
    // Spell impact flourish at the cast point (unit spawn pops come from snapshot diffing)
    const castDef = getUnitDefinition(deployed);
    if (castDef.spell) addBlast(point.x, point.y, castDef.spell.radius, castDef.visual.color);
  });
  selectedCard = null;
  hoverArena = null;
  if (latestSnapshot) renderHand(latestSnapshot);
});

// ── Frame loop ──────────────────────────────────────────────────────
function frame(): void {
  if (mySide) {
    let preview: DeployPreview | null = null;
    if (hoverArena && selectedCard) {
      const def = getUnitDefinition(selectedCard);
      preview = {
        x: hoverArena.x,
        y: hoverArena.y,
        valid: isValidDeployPosition(mySide, hoverArena.x, hoverArena.y, def.spell !== undefined),
        spellRadius: def.spell?.radius,
      };
    }
    renderFrame(ctx, mySide, preview);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Pick-overlay countdown runs on a plain interval, not rAF — browsers pause rAF
// in backgrounded tabs and the countdown must keep ticking if the player tabs away.
setInterval(() => {
  const countdown = document.querySelector<HTMLSpanElement>('#pick-countdown');
  if (countdown && offerDeadline) {
    countdown.textContent = `${Math.max(0, Math.ceil((offerDeadline - Date.now()) / 1000))}s`;
  }
}, 250);

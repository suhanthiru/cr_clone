import { DECK_SIZE, STARTER_DECK, UNITS, validateDeck, type Archetype, type UnitDefinition } from '@chaos-mode-cr/shared';

const DECK_STORAGE_KEY = 'chaos-arena.deck.v1';

export function loadSavedDeck(): string[] {
  try {
    const raw = localStorage.getItem(DECK_STORAGE_KEY);
    if (raw) {
      const deck = JSON.parse(raw) as string[];
      if (validateDeck(deck).ok) return deck;
    }
  } catch {
    // fall through to starter deck
  }
  return [...STARTER_DECK];
}

export function saveDeck(deck: string[]): void {
  localStorage.setItem(DECK_STORAGE_KEY, JSON.stringify(deck));
}

const ARCHETYPE_LABELS: Record<Archetype, string> = {
  tank: 'Tanks',
  swarm: 'Swarms',
  ranged: 'Ranged',
  flying: 'Flying',
  splash: 'Splash',
  siege: 'Siege',
  building: 'Buildings',
  spell: 'Spells',
};

const ARCHETYPE_ORDER: Archetype[] = ['tank', 'swarm', 'ranged', 'flying', 'splash', 'siege', 'building', 'spell'];

function cardStatLine(def: UnitDefinition): string {
  if (def.spell) {
    const parts = [`${def.spell.damage} dmg`, `r${def.spell.radius}`];
    if (def.spell.slowMs) parts.push(`slow ${def.spell.slowMs / 1000}s`);
    return parts.join(' · ');
  }
  const parts = [`${def.hp} hp`, `${def.damage} dmg`];
  if (def.spawnCount > 1) parts.unshift(`x${def.spawnCount}`);
  if (def.building) parts.push('building');
  if (def.flying) parts.push('air');
  if (def.targeting === 'buildings-only') parts.push('🏰 only');
  return parts.join(' · ');
}

/**
 * Renders the deck-builder into `container`. Selection state lives in the DOM;
 * `onDone(deck)` fires when the player confirms a legal 8-card deck.
 */
export function renderDeckBuilder(container: HTMLElement, initialDeck: string[], onDone: (deck: string[]) => void): void {
  const selected = new Set<string>(initialDeck);
  container.innerHTML = `
    <div class="deck-builder">
      <h2>Build your deck</h2>
      <p class="deck-count"><span id="deck-count">0</span>/${DECK_SIZE} cards · avg cost <span id="deck-avg">0</span></p>
      <div id="deck-groups"></div>
      <div class="deck-actions">
        <button id="deck-reset">Reset to starter</button>
        <button id="deck-done" class="primary">Save deck</button>
      </div>
    </div>
  `;
  const groupsEl = container.querySelector<HTMLDivElement>('#deck-groups')!;
  const countEl = container.querySelector<HTMLSpanElement>('#deck-count')!;
  const avgEl = container.querySelector<HTMLSpanElement>('#deck-avg')!;
  const doneBtn = container.querySelector<HTMLButtonElement>('#deck-done')!;
  const resetBtn = container.querySelector<HTMLButtonElement>('#deck-reset')!;

  function refreshMeta(): void {
    countEl.textContent = String(selected.size);
    const costs = [...selected].map((id) => UNITS.find((u) => u.id === id)!.cost);
    avgEl.textContent = costs.length ? (costs.reduce((a, b) => a + b, 0) / costs.length).toFixed(1) : '0';
    doneBtn.disabled = selected.size !== DECK_SIZE;
    for (const btn of groupsEl.querySelectorAll<HTMLButtonElement>('.collection-card')) {
      const id = btn.dataset.unitId!;
      btn.classList.toggle('in-deck', selected.has(id));
      btn.disabled = !selected.has(id) && selected.size >= DECK_SIZE;
    }
  }

  for (const archetype of ARCHETYPE_ORDER) {
    const units = UNITS.filter((u) => u.archetype === archetype);
    if (units.length === 0) continue;
    const group = document.createElement('section');
    group.className = 'deck-group';
    group.innerHTML = `<h3>${ARCHETYPE_LABELS[archetype]}</h3>`;
    const grid = document.createElement('div');
    grid.className = 'collection-grid';
    for (const def of units) {
      const btn = document.createElement('button');
      btn.className = 'collection-card';
      btn.dataset.unitId = def.id;
      btn.innerHTML = `
        <span class="card-icon">${def.visual.icon}</span>
        <span class="card-name">${def.name}</span>
        <span class="card-stats">${cardStatLine(def)}</span>
        <span class="card-cost">${def.cost}</span>
      `;
      btn.addEventListener('click', () => {
        if (selected.has(def.id)) selected.delete(def.id);
        else if (selected.size < DECK_SIZE) selected.add(def.id);
        refreshMeta();
      });
      grid.appendChild(btn);
    }
    group.appendChild(grid);
    groupsEl.appendChild(group);
  }

  resetBtn.addEventListener('click', () => {
    selected.clear();
    for (const id of STARTER_DECK) selected.add(id);
    refreshMeta();
  });

  doneBtn.addEventListener('click', () => {
    const deck = [...selected];
    if (!validateDeck(deck).ok) return;
    saveDeck(deck);
    onDone(deck);
  });

  refreshMeta();
}

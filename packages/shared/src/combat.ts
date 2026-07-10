import { ARENA_WIDTH, ARENA_HEIGHT, KING_TOWER_HP, KING_TOWER_DAMAGE, KING_TOWER_RANGE, KING_TOWER_ATTACK_SPEED, SIDE_TOWER_HP, SIDE_TOWER_DAMAGE, SIDE_TOWER_RANGE, SIDE_TOWER_ATTACK_SPEED, TOWER_LAYOUT, HAND_SIZE, MAX_ELIXIR, ELIXIR_REGEN_MS, MATCH_DURATION_MS, TOTAL_MATCH_MS, elixirRateMultiplier } from './constants.js';
import { getUnitDefinition, type UnitDefinition } from './units.js';
import { computeEffectiveStats, type EffectiveUnitStats } from './modifiers.js';
import type { MatchState, PlayerMatchState, Side, TowerState, TowerSlot, UnitInstance } from './match-types.js';

let entityCounter = 0;
export function nextEntityId(): string {
  entityCounter += 1;
  return `e${entityCounter}_${Date.now().toString(36)}`;
}

/** Mirrors a bottom-relative y coordinate for the top player; x is unchanged. */
export function mirrorY(y: number): number {
  return ARENA_HEIGHT - y;
}

export function createTowersForSide(side: Side): TowerState[] {
  const flip = side === 'top';
  const make = (slot: TowerSlot, x: number, y: number, hp: number): TowerState => ({
    slot,
    side,
    x,
    y: flip ? mirrorY(y) : y,
    hp,
    maxHp: hp,
    alive: true,
    active: slot !== 'king',
    attackCooldownMs: 0,
  });
  return [
    make('king', TOWER_LAYOUT.king.x, TOWER_LAYOUT.king.y, KING_TOWER_HP),
    make('left', TOWER_LAYOUT.left.x, TOWER_LAYOUT.left.y, SIDE_TOWER_HP),
    make('right', TOWER_LAYOUT.right.x, TOWER_LAYOUT.right.y, SIDE_TOWER_HP),
  ];
}

/**
 * `deck` is a single rotating queue of all owned card ids; `hand` is always its
 * front HAND_SIZE slots. Playing a card removes it from wherever it sits in the
 * queue (always the front, since only hand cards are playable) and pushes it to
 * the back, so the next queued card cycles into hand automatically.
 */
export function drawInitialHand(deck: string[]): { hand: string[] } {
  return { hand: deck.slice(0, HAND_SIZE) };
}

export function cycleHandAfterPlay(player: PlayerMatchState, playedUnitId: string): void {
  const idx = player.deck.indexOf(playedUnitId);
  if (idx === -1 || idx >= HAND_SIZE) throw new Error(`Card ${playedUnitId} not in hand`);
  const [card] = player.deck.splice(idx, 1);
  player.deck.push(card);
  player.hand = player.deck.slice(0, HAND_SIZE);
}

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function opponentOf(side: Side): Side {
  return side === 'bottom' ? 'top' : 'bottom';
}

interface Targetable {
  kind: 'unit' | 'tower';
  entityId: string; // unit entityId, or tower slot for towers
  side: Side;
  x: number;
  y: number;
  flying: boolean;
  isBuilding: boolean;
}

function collectTargetables(state: MatchState, side: Side): Targetable[] {
  const result: Targetable[] = [];
  for (const u of state.units) {
    if (u.ownerSide !== side) continue;
    const def = getUnitDefinition(u.unitDefId);
    result.push({ kind: 'unit', entityId: u.entityId, side, x: u.x, y: u.y, flying: def.flying, isBuilding: def.building === true });
  }
  for (const t of state.players[side].towers) {
    if (!t.alive) continue;
    result.push({ kind: 'tower', entityId: t.slot, side, x: t.x, y: t.y, flying: false, isBuilding: true });
  }
  return result;
}

function canTarget(targeting: UnitDefinition['targeting'], candidate: Targetable): boolean {
  switch (targeting) {
    case 'buildings-only':
      return candidate.isBuilding;
    case 'ground':
      return !candidate.flying;
    case 'air':
      return candidate.flying;
    case 'any':
      return true;
  }
}

function findNearestTarget(
  x: number,
  y: number,
  targeting: UnitDefinition['targeting'],
  candidates: Targetable[]
): Targetable | null {
  let best: Targetable | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!canTarget(targeting, c)) continue;
    const d = distance(x, y, c.x, c.y);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function findUnit(state: MatchState, entityId: string): UnitInstance | undefined {
  return state.units.find((u) => u.entityId === entityId);
}

function findTower(state: MatchState, side: Side, slot: TowerSlot): TowerState | undefined {
  return state.players[side].towers.find((t) => t.slot === slot);
}

function applyDamage(
  state: MatchState,
  target: Targetable,
  amount: number
): void {
  if (target.kind === 'tower') {
    const tower = findTower(state, target.side, target.entityId as TowerSlot);
    if (!tower || !tower.alive) return;
    tower.hp = Math.max(0, tower.hp - amount);
    tower.active = true; // any damage activates a tower (king tower wakes up when attacked)
    if (tower.hp === 0) {
      tower.alive = false;
      if (tower.slot !== 'king') {
        const king = findTower(state, target.side, 'king');
        if (king) king.active = true; // losing a side tower activates the king tower
      }
    }
  } else {
    const unit = findUnit(state, target.entityId);
    if (!unit) return;
    if (unit.shieldHp > 0) {
      const absorbed = Math.min(unit.shieldHp, amount);
      unit.shieldHp -= absorbed;
      amount -= absorbed;
    }
    unit.hp = Math.max(0, unit.hp - amount);
  }
}

function isSlowed(unit: UnitInstance, simClockMs: number): boolean {
  return unit.slowUntilMs > simClockMs;
}

function elixirRegenMultiplier(player: PlayerMatchState): number {
  let mult = 1;
  for (const modifier of player.activeModifiers) {
    if (modifier.transform.type === 'economy' && modifier.transform.effect === 'elixir_regen_multiplier') {
      mult *= modifier.transform.value;
    }
  }
  return mult;
}

/** Advances the simulation by dtMs. Mutates state in place. Only runs during 'battle' phase (caller's responsibility). */
export function stepSimulation(state: MatchState, dtMs: number): void {
  state.simClockMs += dtMs;

  // Elixir regen: base rate x match-clock multiplier (2x last regulation minute, 3x OT) x modifier economy effects
  const clockMult = elixirRateMultiplier(state.simClockMs);
  for (const side of ['bottom', 'top'] as const) {
    const player = state.players[side];
    if (player.elixir >= MAX_ELIXIR) continue;
    const ratePerMs = (1 / ELIXIR_REGEN_MS) * clockMult * elixirRegenMultiplier(player);
    player.elixir = Math.min(MAX_ELIXIR, player.elixir + ratePerMs * dtMs);
  }

  // Building upkeep: lifetime decay and spawner waves
  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const def = getUnitDefinition(unit.unitDefId);
    if (!def.building) continue;
    if (def.lifetimeMs) {
      unit.hp -= (unit.maxHp / def.lifetimeMs) * dtMs; // decays to death over its lifetime
    }
    if (def.spawns && unit.hp > 0) {
      unit.spawnCooldownMs -= dtMs;
      if (unit.spawnCooldownMs <= 0) {
        unit.spawnCooldownMs = def.spawns.intervalMs;
        spawnUnitsAt(state, unit.ownerSide, def.spawns.unitDefId, def.spawns.count, unit.x, unit.y);
      }
    }
  }

  // Attacking units
  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const def = getUnitDefinition(unit.unitDefId);
    if (def.building && (def.damage <= 0 || def.range <= 0)) continue; // walls/spawners don't fight
    const enemySide = opponentOf(unit.ownerSide);
    const effective = computeEffectiveStats(def, state.players[unit.ownerSide].activeModifiers);

    let target = unit.targetEntityId ? resolveTargetable(state, unit.targetEntityId, enemySide) : null;
    if (!target || target.hp <= 0) {
      const candidates = collectTargetables(state, enemySide);
      const found = findNearestTarget(unit.x, unit.y, def.targeting, candidates);
      unit.targetEntityId = found?.entityId ?? null;
      target = found ? resolveTargetable(state, found.entityId, enemySide) : null;
    }
    if (!target) continue;

    const d = distance(unit.x, unit.y, target.x, target.y);
    if (d <= effective.range) {
      unit.attackCooldownMs -= dtMs;
      if (unit.attackCooldownMs <= 0) {
        performAttack(state, unit.ownerSide, unit.x, unit.y, effective, target);
        unit.attackCooldownMs = 1000 / effective.attackSpeed;
      }
    } else if (!def.building) {
      const speed = isSlowed(unit, state.simClockMs) ? effective.moveSpeed * 0.5 : effective.moveSpeed;
      const step = (speed * dtMs) / 1000;
      const dx = target.x - unit.x;
      const dy = target.y - unit.y;
      const len = Math.hypot(dx, dy) || 1;
      unit.x += (dx / len) * Math.min(step, len);
      unit.y += (dy / len) * Math.min(step, len);
    }
  }

  // Attacking towers
  for (const side of ['bottom', 'top'] as const) {
    const enemySide = opponentOf(side);
    for (const tower of state.players[side].towers) {
      if (!tower.alive || !tower.active) continue;
      const range = tower.slot === 'king' ? KING_TOWER_RANGE : SIDE_TOWER_RANGE;
      const damage = tower.slot === 'king' ? KING_TOWER_DAMAGE : SIDE_TOWER_DAMAGE;
      const atkSpeed = tower.slot === 'king' ? KING_TOWER_ATTACK_SPEED : SIDE_TOWER_ATTACK_SPEED;

      const enemyUnits = state.units.filter((u) => u.ownerSide === enemySide && u.hp > 0);
      let nearest: UnitInstance | null = null;
      let nearestDist = Infinity;
      for (const u of enemyUnits) {
        const d = distance(tower.x, tower.y, u.x, u.y);
        if (d <= range && d < nearestDist) {
          nearestDist = d;
          nearest = u;
        }
      }
      if (!nearest) continue;
      tower.attackCooldownMs -= dtMs;
      if (tower.attackCooldownMs <= 0) {
        applyDamage(state, { kind: 'unit', entityId: nearest.entityId, side: enemySide, x: nearest.x, y: nearest.y, flying: false, isBuilding: false }, damage);
        tower.attackCooldownMs = 1000 / atkSpeed;
      }
    }
  }

  // Cleanup dead units
  state.units = state.units.filter((u) => u.hp > 0);

  // Sudden-death win condition: destroying a king tower ends the match immediately.
  for (const side of ['bottom', 'top'] as const) {
    const king = findTower(state, side, 'king');
    if (king && !king.alive) {
      state.winnerSide = opponentOf(side);
      state.phase = 'ended';
    }
  }

  // CR-style clock resolution:
  // - Regulation ends at MATCH_DURATION_MS. Crown leader wins; a tie enters overtime.
  // - Overtime is sudden death: the moment crown counts diverge (a tower fell), it's over.
  // - If overtime expires still tied, tiebreak by total tower damage, else draw.
  if (state.phase === 'battle') {
    const bottomCrowns = towersDestroyed(state, 'top');
    const topCrowns = towersDestroyed(state, 'bottom');
    if (state.overtime && bottomCrowns !== topCrowns) {
      state.phase = 'ended';
      state.winnerSide = bottomCrowns > topCrowns ? 'bottom' : 'top';
    } else if (!state.overtime && state.simClockMs >= MATCH_DURATION_MS) {
      if (bottomCrowns !== topCrowns) {
        state.phase = 'ended';
        state.winnerSide = bottomCrowns > topCrowns ? 'bottom' : 'top';
      } else {
        state.overtime = true;
      }
    } else if (state.overtime && state.simClockMs >= TOTAL_MATCH_MS) {
      state.phase = 'ended';
      state.winnerSide = decideByCrowns(state);
    }
  }
}

function towersDestroyed(state: MatchState, defendingSide: Side): number {
  return state.players[defendingSide].towers.filter((t) => !t.alive).length;
}

function towerDamageDealt(state: MatchState, defendingSide: Side): number {
  return state.players[defendingSide].towers.reduce((sum, t) => sum + (t.maxHp - t.hp), 0);
}

function decideByCrowns(state: MatchState): Side | null {
  const bottomCrowns = towersDestroyed(state, 'top'); // towers the bottom player destroyed
  const topCrowns = towersDestroyed(state, 'bottom');
  if (bottomCrowns !== topCrowns) return bottomCrowns > topCrowns ? 'bottom' : 'top';
  const bottomDamage = towerDamageDealt(state, 'top');
  const topDamage = towerDamageDealt(state, 'bottom');
  if (bottomDamage !== topDamage) return bottomDamage > topDamage ? 'bottom' : 'top';
  return null; // genuine draw
}

function resolveTargetable(state: MatchState, entityId: string, side: Side): (Targetable & { hp: number }) | null {
  const unit = state.units.find((u) => u.entityId === entityId && u.ownerSide === side);
  if (unit) {
    const def = getUnitDefinition(unit.unitDefId);
    return { kind: 'unit', entityId, side, x: unit.x, y: unit.y, flying: def.flying, isBuilding: false, hp: unit.hp };
  }
  const tower = state.players[side].towers.find((t) => t.slot === entityId);
  if (tower && tower.alive) {
    return { kind: 'tower', entityId, side, x: tower.x, y: tower.y, flying: false, isBuilding: true, hp: tower.hp };
  }
  return null;
}

function performAttack(
  state: MatchState,
  attackerSide: Side,
  attackerX: number,
  attackerY: number,
  effective: EffectiveUnitStats,
  target: Targetable
): void {
  applyDamage(state, target, effective.damage);
  applyOnHitBehaviors(state, attackerSide, attackerX, attackerY, effective, target);

  const splashRadius = effective.behaviors.splash;
  if (splashRadius) {
    const enemySide = opponentOf(attackerSide);
    const others = collectTargetables(state, enemySide).filter((c) => c.entityId !== target.entityId);
    for (const other of others) {
      if (distance(target.x, target.y, other.x, other.y) <= splashRadius) {
        applyDamage(state, other, effective.damage);
      }
    }
  }
}

function applyOnHitBehaviors(
  state: MatchState,
  attackerSide: Side,
  attackerX: number,
  attackerY: number,
  effective: EffectiveUnitStats,
  target: Targetable
): void {
  if (effective.behaviors.lifesteal) {
    const healAmount = effective.damage * effective.behaviors.lifesteal;
    const nearestAlly = state.units
      .filter((u) => u.ownerSide === attackerSide && u.hp > 0)
      .sort((a, b) => distance(attackerX, attackerY, a.x, a.y) - distance(attackerX, attackerY, b.x, b.y))[0];
    if (nearestAlly) nearestAlly.hp = Math.min(nearestAlly.maxHp, nearestAlly.hp + healAmount);
  }
  if (effective.behaviors.slowOnHit && target.kind === 'unit') {
    const targetUnit = findUnit(state, target.entityId);
    if (targetUnit) targetUnit.slowUntilMs = state.simClockMs + 2000;
  }
}

export interface DeployResult {
  ok: true;
  spawned: UnitInstance[];
}
export interface DeployError {
  ok: false;
  error: string;
}

export function isValidDeployPosition(side: Side, x: number, y: number, isSpell = false): boolean {
  if (x < 0 || x > ARENA_WIDTH || y < 0 || y > ARENA_HEIGHT) return false;
  if (isSpell) return true; // spells can be cast anywhere, including the enemy half
  const halfLine = ARENA_HEIGHT / 2;
  return side === 'bottom' ? y <= halfLine : y >= halfLine;
}

/** Spawns `count` instances of a unit around (x, y) for `side` — used by both deploys and spawner buildings. */
export function spawnUnitsAt(
  state: MatchState,
  side: Side,
  unitDefId: string,
  count: number,
  x: number,
  y: number
): UnitInstance[] {
  const def = getUnitDefinition(unitDefId);
  const effective = computeEffectiveStats(def, state.players[side].activeModifiers);
  const spawned: UnitInstance[] = [];
  for (let i = 0; i < count; i++) {
    const offset = count > 1 ? (i - (count - 1) / 2) * 0.7 : 0;
    spawned.push({
      entityId: nextEntityId(),
      ownerSide: side,
      unitDefId,
      x: Math.min(ARENA_WIDTH, Math.max(0, x + offset)),
      y,
      hp: effective.hp,
      maxHp: effective.hp,
      attackCooldownMs: 0,
      targetEntityId: null,
      shieldHp: effective.behaviors.shield ?? 0,
      slowUntilMs: 0,
      spawnCooldownMs: def.spawns?.intervalMs ?? 0,
    });
  }
  state.units.push(...spawned);
  return spawned;
}

/** Resolves an instant spell at (x, y): full damage to enemy units in radius, reduced damage to towers, optional slow. */
function castSpell(state: MatchState, side: Side, def: UnitDefinition, x: number, y: number): void {
  const spell = def.spell!;
  const enemySide = opponentOf(side);
  const towerFactor = spell.towerDamageFactor ?? 0.35;

  for (const unit of state.units) {
    if (unit.ownerSide !== enemySide || unit.hp <= 0) continue;
    if (distance(x, y, unit.x, unit.y) > spell.radius) continue;
    applyDamage(state, { kind: 'unit', entityId: unit.entityId, side: enemySide, x: unit.x, y: unit.y, flying: false, isBuilding: false }, spell.damage);
    if (spell.slowMs) unit.slowUntilMs = Math.max(unit.slowUntilMs, state.simClockMs + spell.slowMs);
  }
  for (const tower of state.players[enemySide].towers) {
    if (!tower.alive) continue;
    if (distance(x, y, tower.x, tower.y) > spell.radius) continue;
    applyDamage(state, { kind: 'tower', entityId: tower.slot, side: enemySide, x: tower.x, y: tower.y, flying: false, isBuilding: true }, spell.damage * towerFactor);
  }
}

export function deployUnit(
  state: MatchState,
  side: Side,
  unitDefId: string,
  x: number,
  y: number
): DeployResult | DeployError {
  const player = state.players[side];
  if (!player.hand.includes(unitDefId)) return { ok: false, error: 'Card not in hand.' };
  const def = getUnitDefinition(unitDefId);
  if (player.elixir < def.cost) return { ok: false, error: 'Not enough elixir.' };
  if (!isValidDeployPosition(side, x, y, def.spell !== undefined)) return { ok: false, error: 'Invalid deploy position.' };

  player.elixir -= def.cost;
  cycleHandAfterPlay(player, unitDefId);

  if (def.spell) {
    castSpell(state, side, def, x, y);
    return { ok: true, spawned: [] };
  }

  const spawned = spawnUnitsAt(state, side, unitDefId, def.spawnCount, x, y);
  return { ok: true, spawned };
}

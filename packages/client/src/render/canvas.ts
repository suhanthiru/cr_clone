import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  SNAPSHOT_INTERVAL_MS,
  getUnitDefinition,
  type MatchSnapshot,
  type Side,
  type TowerState,
} from '@chaos-mode-cr/shared';

export const SCALE = 20; // px per arena unit
export const CANVAS_WIDTH = ARENA_WIDTH * SCALE;
export const CANVAS_HEIGHT = ARENA_HEIGHT * SCALE;

/** Each player always sees their own side at the bottom of the screen. */
export function toScreen(mySide: Side, x: number, y: number): { sx: number; sy: number } {
  if (mySide === 'bottom') {
    return { sx: x * SCALE, sy: (ARENA_HEIGHT - y) * SCALE };
  }
  return { sx: (ARENA_WIDTH - x) * SCALE, sy: y * SCALE };
}

export function screenToArena(mySide: Side, sx: number, sy: number): { x: number; y: number } {
  if (mySide === 'bottom') {
    return { x: sx / SCALE, y: ARENA_HEIGHT - sy / SCALE };
  }
  return { x: ARENA_WIDTH - sx / SCALE, y: sy / SCALE };
}

// ── Snapshot buffering & interpolation ─────────────────────────────
// The server broadcasts at 10 Hz; we render at 60 fps by lerping unit positions
// between the two most recent snapshots. Without this, units visibly teleport.

type SnapUnit = MatchSnapshot['units'][number];

let prevSnap: MatchSnapshot | null = null;
let currSnap: MatchSnapshot | null = null;
let currArrivedAt = 0;

// ── Effects (all inferred client-side by diffing snapshots) ────────
interface Fx {
  kind: 'spawn' | 'death' | 'blast';
  x: number; // arena coords
  y: number;
  color: string;
  startedAt: number;
  durationMs: number;
  radius: number; // arena units (max radius for rings/bursts)
  icon?: string;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  startedAt: number;
}

const effects: Fx[] = [];
const floatTexts: FloatText[] = [];
const unitFlashUntil = new Map<string, number>(); // entityId -> wall-clock ms
const towerFlashUntil = new Map<string, number>(); // "side/slot" -> wall-clock ms
const towerShakeUntil = new Map<string, number>();

function pushDamageText(x: number, y: number, amount: number, isTower: boolean): void {
  if (amount < 1) return;
  floatTexts.push({
    x,
    y,
    text: `-${Math.round(amount)}`,
    color: isTower ? '#ffd35c' : '#ffffff',
    startedAt: performance.now(),
  });
  if (floatTexts.length > 40) floatTexts.splice(0, floatTexts.length - 40);
}

/** Feed every incoming snapshot through here; it diffs against the previous one to spawn effects. */
export function ingestSnapshot(snap: MatchSnapshot): void {
  const now = performance.now();
  if (currSnap) {
    const prevUnits = new Map(currSnap.units.map((u) => [u.entityId, u]));
    const nextUnits = new Map(snap.units.map((u) => [u.entityId, u]));

    for (const [id, u] of nextUnits) {
      const before = prevUnits.get(id);
      if (!before) {
        // New unit: spawn pop (skip buildings' spawned troops distinction — same effect reads fine)
        const def = getUnitDefinition(u.unitDefId);
        effects.push({ kind: 'spawn', x: u.x, y: u.y, color: def.visual.color, startedAt: now, durationMs: 350, radius: 1.1 });
      } else {
        const totalBefore = before.hp + before.shieldHp;
        const totalNow = u.hp + u.shieldHp;
        if (totalNow < totalBefore) {
          unitFlashUntil.set(id, now + 140);
          pushDamageText(u.x, u.y, totalBefore - totalNow, false);
        }
      }
    }
    for (const [id, u] of prevUnits) {
      if (!nextUnits.has(id)) {
        const def = getUnitDefinition(u.unitDefId);
        effects.push({ kind: 'death', x: u.x, y: u.y, color: def.visual.color, startedAt: now, durationMs: 500, radius: 1.4, icon: def.visual.icon });
      }
    }

    const prevTowers = new Map(currSnap.towers.map((t) => [`${t.side}/${t.slot}`, t]));
    for (const t of snap.towers) {
      const key = `${t.side}/${t.slot}`;
      const before = prevTowers.get(key);
      if (!before) continue;
      if (t.hp < before.hp) {
        towerFlashUntil.set(key, now + 180);
        towerShakeUntil.set(key, now + 220);
        pushDamageText(t.x, t.y - 1, before.hp - t.hp, true);
      }
      if (before.alive && !t.alive) {
        effects.push({ kind: 'death', x: t.x, y: t.y, color: '#ffd35c', startedAt: now, durationMs: 900, radius: 2.6, icon: '💥' });
      }
    }
  }
  prevSnap = currSnap;
  currSnap = snap;
  currArrivedAt = now;
}

/** Local flourish for spell casts (called at cast time; damage numbers arrive via diffing). */
export function addBlast(x: number, y: number, radius: number, color: string): void {
  effects.push({ kind: 'blast', x, y, color, startedAt: performance.now(), durationMs: 450, radius });
}

export function resetRenderState(): void {
  prevSnap = null;
  currSnap = null;
  effects.length = 0;
  floatTexts.length = 0;
  unitFlashUntil.clear();
  towerFlashUntil.clear();
  towerShakeUntil.clear();
}

export function latestSnapshot(): MatchSnapshot | null {
  return currSnap;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Interpolated render position for a unit (falls back to its current position). */
function unitRenderPos(u: SnapUnit, t: number): { x: number; y: number } {
  const before = prevSnap?.units.find((p) => p.entityId === u.entityId);
  if (!before) return { x: u.x, y: u.y };
  return { x: lerp(before.x, u.x, t), y: lerp(before.y, u.y, t) };
}

// ── Drawing ─────────────────────────────────────────────────────────
function drawHpBar(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  width: number,
  hp: number,
  maxHp: number,
  color: string,
  shieldHp = 0
) {
  const barHeight = 4;
  const frac = Math.max(0, hp / maxHp);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(sx - width / 2, sy - barHeight - 2, width, barHeight);
  ctx.fillStyle = color;
  ctx.fillRect(sx - width / 2, sy - barHeight - 2, width * frac, barHeight);
  if (shieldHp > 0) {
    ctx.fillStyle = '#9fd8ff';
    ctx.fillRect(sx - width / 2, sy - barHeight * 2 - 3, width * Math.min(1, shieldHp / maxHp), 2);
  }
}

function drawTower(ctx: CanvasRenderingContext2D, mySide: Side, tower: TowerState, now: number) {
  const key = `${tower.side}/${tower.slot}`;
  let { sx, sy } = toScreen(mySide, tower.x, tower.y);
  if (!tower.alive) {
    ctx.fillStyle = 'rgba(90,80,70,0.5)';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏚️', sx, sy);
    return;
  }
  const shakeLeft = (towerShakeUntil.get(key) ?? 0) - now;
  if (shakeLeft > 0) {
    sx += Math.sin(now * 0.09) * 2.5;
    sy += Math.cos(now * 0.11) * 1.5;
  }
  const isMine = tower.side === mySide;
  const size = tower.slot === 'king' ? 26 : 20;
  const flashing = (towerFlashUntil.get(key) ?? 0) > now;
  ctx.fillStyle = flashing ? '#ffffff' : isMine ? '#3f7fbf' : '#c0463e';
  ctx.strokeStyle = tower.active ? '#ffd35c' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 2;
  ctx.fillRect(sx - size / 2, sy - size / 2, size, size);
  ctx.strokeRect(sx - size / 2, sy - size / 2, size, size);
  ctx.font = `${tower.slot === 'king' ? 14 : 11}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tower.slot === 'king' ? '👑' : '🏰', sx, sy);
  drawHpBar(ctx, sx, sy - size / 2, size + 6, tower.hp, tower.maxHp, '#4fd07a');
}

function drawUnit(ctx: CanvasRenderingContext2D, mySide: Side, unit: SnapUnit, t: number, now: number) {
  const pos = unitRenderPos(unit, t);
  const { sx, sy } = toScreen(mySide, pos.x, pos.y);
  const def = getUnitDefinition(unit.unitDefId);
  const isMine = unit.ownerSide === mySide;
  const radius = def.building ? 13 : 10;
  const flashing = (unitFlashUntil.get(unit.entityId) ?? 0) > now;

  // Subtle bob while moving gives troops a marching feel (buildings stay planted)
  const bob = def.building ? 0 : Math.sin(now * 0.012 + sx * 0.7) * 1.2;

  ctx.beginPath();
  if (def.visual.shape === 'circle') {
    ctx.arc(sx, sy + bob, radius, 0, Math.PI * 2);
  } else if (def.visual.shape === 'square') {
    ctx.rect(sx - radius, sy - radius + bob, radius * 2, radius * 2);
  } else if (def.visual.shape === 'triangle') {
    ctx.moveTo(sx, sy - radius + bob);
    ctx.lineTo(sx + radius, sy + radius + bob);
    ctx.lineTo(sx - radius, sy + radius + bob);
    ctx.closePath();
  } else {
    ctx.moveTo(sx, sy - radius + bob);
    ctx.lineTo(sx + radius, sy + bob);
    ctx.lineTo(sx, sy + radius + bob);
    ctx.lineTo(sx - radius, sy + bob);
    ctx.closePath();
  }
  ctx.fillStyle = flashing ? '#ffffff' : def.visual.color;
  ctx.fill();
  ctx.strokeStyle = isMine ? '#8fd0ff' : '#ffb3ab';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (def.flying) {
    ctx.beginPath();
    ctx.ellipse(sx, sy + radius + 4, radius * 0.6, 2.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
  }

  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.visual.icon, sx, sy + bob);

  drawHpBar(ctx, sx, sy - radius - 2 + bob, radius * 2 + 4, unit.hp, unit.maxHp, '#4fd07a', unit.shieldHp);
}

function drawEffects(ctx: CanvasRenderingContext2D, mySide: Side, now: number): void {
  for (let i = effects.length - 1; i >= 0; i--) {
    const fx = effects[i];
    const age = (now - fx.startedAt) / fx.durationMs;
    if (age >= 1) {
      effects.splice(i, 1);
      continue;
    }
    const { sx, sy } = toScreen(mySide, fx.x, fx.y);
    ctx.save();
    if (fx.kind === 'spawn') {
      // Expanding ring + a quick scale-in pop
      ctx.globalAlpha = 1 - age;
      ctx.beginPath();
      ctx.arc(sx, sy, fx.radius * SCALE * age, 0, Math.PI * 2);
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (fx.kind === 'death') {
      // Particles flying outward + the unit's icon puffing away
      ctx.globalAlpha = 1 - age;
      const particles = 6;
      for (let p = 0; p < particles; p++) {
        const angle = (p / particles) * Math.PI * 2 + fx.startedAt; // startedAt as cheap per-fx rotation seed
        const dist = fx.radius * SCALE * age;
        ctx.beginPath();
        ctx.arc(sx + Math.cos(angle) * dist, sy + Math.sin(angle) * dist, 3 * (1 - age), 0, Math.PI * 2);
        ctx.fillStyle = fx.color;
        ctx.fill();
      }
      if (fx.icon) {
        ctx.font = `${12 + age * 8}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(fx.icon, sx, sy - age * 14);
      }
    } else if (fx.kind === 'blast') {
      // Spell impact: filled flash that expands and fades
      ctx.globalAlpha = (1 - age) * 0.45;
      ctx.beginPath();
      ctx.arc(sx, sy, fx.radius * SCALE * Math.min(1, age * 1.6), 0, Math.PI * 2);
      ctx.fillStyle = fx.color;
      ctx.fill();
      ctx.globalAlpha = 1 - age;
      ctx.beginPath();
      ctx.arc(sx, sy, fx.radius * SCALE * Math.min(1, age * 1.6), 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Floating damage numbers
  ctx.save();
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  for (let i = floatTexts.length - 1; i >= 0; i--) {
    const ft = floatTexts[i];
    const age = (now - ft.startedAt) / 800;
    if (age >= 1) {
      floatTexts.splice(i, 1);
      continue;
    }
    const { sx, sy } = toScreen(mySide, ft.x, ft.y);
    ctx.globalAlpha = 1 - age;
    ctx.fillStyle = ft.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    const yy = sy - 14 - age * 22;
    ctx.strokeText(ft.text, sx, yy);
    ctx.fillText(ft.text, sx, yy);
  }
  ctx.restore();
}

export interface DeployPreview {
  x: number;
  y: number;
  valid: boolean;
  spellRadius?: number; // arena units; set when previewing a spell so its blast area shows
}

export function renderFrame(ctx: CanvasRenderingContext2D, mySide: Side, deployPreview: DeployPreview | null): void {
  const now = performance.now();
  const snapshot = currSnap;
  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.fillStyle = '#1c2b1f';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // River (always visually centered regardless of side, since it's symmetric)
  ctx.fillStyle = '#25445c';
  ctx.fillRect(0, CANVAS_HEIGHT / 2 - SCALE, CANVAS_WIDTH, SCALE * 2);

  // Own-half highlight while a non-spell card is selected
  if (deployPreview && deployPreview.spellRadius === undefined) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(0, CANVAS_HEIGHT / 2, CANVAS_WIDTH, CANVAS_HEIGHT / 2);
  }

  if (!snapshot) return;

  // Interpolation factor across the snapshot interval
  const t = Math.min(1, (now - currArrivedAt) / SNAPSHOT_INTERVAL_MS);

  for (const tower of snapshot.towers) drawTower(ctx, mySide, tower, now);
  for (const unit of snapshot.units) drawUnit(ctx, mySide, unit, t, now);
  drawEffects(ctx, mySide, now);

  if (deployPreview) {
    const { sx, sy } = toScreen(mySide, deployPreview.x, deployPreview.y);
    const color = deployPreview.valid ? 'rgba(140,255,150,0.9)' : 'rgba(255,90,90,0.9)';
    ctx.beginPath();
    ctx.arc(sx, sy, 12, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    if (deployPreview.spellRadius !== undefined) {
      ctx.beginPath();
      ctx.arc(sx, sy, deployPreview.spellRadius * SCALE, 0, Math.PI * 2);
      ctx.strokeStyle = deployPreview.valid ? 'rgba(255,200,90,0.8)' : 'rgba(255,90,90,0.6)';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Overtime tint
  if (snapshot.overtime && snapshot.phase === 'battle') {
    ctx.fillStyle = 'rgba(200,60,40,0.06)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }
}

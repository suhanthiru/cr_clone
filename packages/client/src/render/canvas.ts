import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  SNAPSHOT_INTERVAL_MS,
  getUnitDefinition,
  type MatchSnapshot,
  type Side,
  type TowerState,
} from '@chaos-mode-cr/shared';

export const SCALE = 20; // px per arena unit at the NEAR edge
export const CANVAS_WIDTH = ARENA_WIDTH * SCALE;
export const CANVAS_HEIGHT = ARENA_HEIGHT * SCALE;

/**
 * ── 2.5D projection ────────────────────────────────────────────────
 * The arena is rendered like CR's tilted table: the far edge is narrower
 * (FAR_WIDTH of the near edge), rows compress with distance, and sprites
 * shrink as they recede. "View" coords put YOUR side at the bottom
 * (vy: 0 = far edge, ARENA_HEIGHT = near edge); projection is a pure
 * function of vy, which keeps the inverse (for deploy taps) closed-form.
 */
const FAR_WIDTH = 0.7; // width multiplier at the far edge
const TOP_PAD = 30; // room above the far edge for tower boxes / hp bars
const BOTTOM_PAD = 8;
const DRAW_H = CANVAS_HEIGHT - TOP_PAD - BOTTOM_PAD;
const CX = CANVAS_WIDTH / 2;
const HALF_W = (ARENA_WIDTH / 2) * SCALE;
const SQUASH = 0.55; // vertical squash for ground circles (radius ellipses)

/** Arena → view coords (own side at the bottom of the screen). */
function toView(mySide: Side, x: number, y: number): { vx: number; vy: number } {
  if (mySide === 'bottom') return { vx: x, vy: ARENA_HEIGHT - y };
  return { vx: ARENA_WIDTH - x, vy: y };
}

/** Depth parameter t: 0 at the far edge, 1 at the near edge. */
const tOf = (vy: number) => Math.min(1, Math.max(0, vy / ARENA_HEIGHT));

/** Horizontal + sprite scale at a given depth. */
const scaleAt = (t: number) => FAR_WIDTH + (1 - FAR_WIDTH) * t;

/** Screen y for a depth t: integral of row height, normalized to DRAW_H. */
function syOf(t: number): number {
  const num = FAR_WIDTH * t + ((1 - FAR_WIDTH) * t * t) / 2;
  const total = (1 + FAR_WIDTH) / 2;
  return TOP_PAD + (num / total) * DRAW_H;
}

/** Inverse of syOf: screen y → depth t (quadratic solved for t). */
function tOfSy(sy: number): number {
  const k = ((sy - TOP_PAD) / DRAW_H) * ((1 + FAR_WIDTH) / 2);
  const a = (1 - FAR_WIDTH) / 2;
  const t = a < 1e-6 ? k / FAR_WIDTH : (-FAR_WIDTH + Math.sqrt(FAR_WIDTH * FAR_WIDTH + 4 * a * k)) / (2 * a);
  return Math.min(1, Math.max(0, t));
}

interface Projected {
  sx: number;
  sy: number;
  scale: number;
}

function project(mySide: Side, x: number, y: number): Projected {
  const { vx, vy } = toView(mySide, x, y);
  const t = tOf(vy);
  const s = scaleAt(t);
  return { sx: CX + (vx - ARENA_WIDTH / 2) * SCALE * s, sy: syOf(t), scale: s };
}

/** Kept for API compatibility (effects/text positioning). */
export function toScreen(mySide: Side, x: number, y: number): { sx: number; sy: number } {
  const p = project(mySide, x, y);
  return { sx: p.sx, sy: p.sy };
}

/** Inverse projection: canvas pixel → arena coords (used for deploy taps). */
export function screenToArena(mySide: Side, sx: number, sy: number): { x: number; y: number } {
  const t = tOfSy(sy);
  const s = scaleAt(t);
  const vx = ARENA_WIDTH / 2 + (sx - CX) / (SCALE * s);
  const vy = t * ARENA_HEIGHT;
  if (mySide === 'bottom') return { x: vx, y: ARENA_HEIGHT - vy };
  return { x: ARENA_WIDTH - vx, y: vy };
}

// ── Snapshot buffering & interpolation ─────────────────────────────
type SnapUnit = MatchSnapshot['units'][number];

let prevSnap: MatchSnapshot | null = null;
let currSnap: MatchSnapshot | null = null;
let currArrivedAt = 0;

// ── Effects (all inferred client-side by diffing snapshots) ────────
interface Fx {
  kind: 'spawn' | 'death' | 'blast';
  x: number;
  y: number;
  color: string;
  startedAt: number;
  durationMs: number;
  radius: number;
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
const unitFlashUntil = new Map<string, number>();
const towerFlashUntil = new Map<string, number>();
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

function unitRenderPos(u: SnapUnit, t: number): { x: number; y: number } {
  const before = prevSnap?.units.find((p) => p.entityId === u.entityId);
  if (!before) return { x: u.x, y: u.y };
  return { x: lerp(before.x, u.x, t), y: lerp(before.y, u.y, t) };
}

// ── Color helpers for the extruded look ────────────────────────────
function shade(hex: string, factor: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((n & 0xff) * factor)));
  return `rgb(${r},${g},${b})`;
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

function groundEllipse(ctx: CanvasRenderingContext2D, sx: number, sy: number, r: number, style: string, dash = false): void {
  ctx.beginPath();
  ctx.ellipse(sx, sy, r, r * SQUASH, 0, 0, Math.PI * 2);
  ctx.strokeStyle = style;
  if (dash) ctx.setLineDash([6, 4]);
  ctx.lineWidth = 2;
  ctx.stroke();
  if (dash) ctx.setLineDash([]);
}

/** Towers render as extruded blocks: shadow → front face → top face. */
function drawTower(ctx: CanvasRenderingContext2D, mySide: Side, tower: TowerState, now: number) {
  const key = `${tower.side}/${tower.slot}`;
  const p = project(mySide, tower.x, tower.y);
  let { sx, sy } = p;
  if (!tower.alive) {
    ctx.globalAlpha = 0.6;
    ctx.font = `${16 * p.scale}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏚️', sx, sy);
    ctx.globalAlpha = 1;
    return;
  }
  const shakeLeft = (towerShakeUntil.get(key) ?? 0) - now;
  if (shakeLeft > 0) {
    sx += Math.sin(now * 0.09) * 2.5;
    sy += Math.cos(now * 0.11) * 1.5;
  }
  const isMine = tower.side === mySide;
  const w = (tower.slot === 'king' ? 30 : 24) * p.scale;
  const h = (tower.slot === 'king' ? 26 : 20) * p.scale; // extrusion height
  const topD = 7 * p.scale; // visual depth of the top face
  const flashing = (towerFlashUntil.get(key) ?? 0) > now;
  const base = flashing ? '#ffffff' : isMine ? '#3f7fbf' : '#c0463e';

  // Ground shadow
  ctx.beginPath();
  ctx.ellipse(sx, sy + 2, w * 0.62, w * 0.62 * SQUASH, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fill();

  // Front face (darker) then top face (lighter) = extruded block
  ctx.fillStyle = flashing ? '#e8e8e8' : shade(isMine ? '#3f7fbf' : '#c0463e', 0.72);
  ctx.fillRect(sx - w / 2, sy - h, w, h);
  ctx.fillStyle = base;
  ctx.fillRect(sx - w / 2 - 1.5, sy - h - topD, w + 3, topD);
  ctx.strokeStyle = tower.active ? '#ffd35c' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 2;
  ctx.strokeRect(sx - w / 2 - 1.5, sy - h - topD, w + 3, topD + h);

  ctx.font = `${(tower.slot === 'king' ? 14 : 11) * p.scale}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tower.slot === 'king' ? '👑' : '🏰', sx, sy - h / 2);
  drawHpBar(ctx, sx, sy - h - topD - 4, w + 6, tower.hp, tower.maxHp, '#4fd07a');
}

/** Units render as upright billboards standing on the ground plane. */
function drawUnit(ctx: CanvasRenderingContext2D, mySide: Side, unit: SnapUnit, lerpT: number, now: number) {
  const pos = unitRenderPos(unit, lerpT);
  const p = project(mySide, pos.x, pos.y);
  const { sx, sy } = p;
  const def = getUnitDefinition(unit.unitDefId);
  const isMine = unit.ownerSide === mySide;
  const r = (def.building ? 13 : 10) * p.scale;
  const flashing = (unitFlashUntil.get(unit.entityId) ?? 0) > now;
  const bob = def.building ? 0 : Math.sin(now * 0.012 + sx * 0.7) * 1.2 * p.scale;
  const lift = def.flying ? 14 * p.scale : 0; // flyers hover above their shadow

  // Ground shadow (anchors the sprite to the plane — the core 2.5D cue)
  ctx.beginPath();
  ctx.ellipse(sx, sy + 1, r * 0.8, r * 0.8 * SQUASH, 0, 0, Math.PI * 2);
  ctx.fillStyle = def.flying ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.35)';
  ctx.fill();

  const cy = sy - r * 0.9 - lift + bob; // body center, standing on the ground point

  ctx.beginPath();
  if (def.visual.shape === 'circle') {
    ctx.arc(sx, cy, r, 0, Math.PI * 2);
  } else if (def.visual.shape === 'square') {
    ctx.rect(sx - r, cy - r, r * 2, r * 2);
  } else if (def.visual.shape === 'triangle') {
    ctx.moveTo(sx, cy - r);
    ctx.lineTo(sx + r, cy + r);
    ctx.lineTo(sx - r, cy + r);
    ctx.closePath();
  } else {
    ctx.moveTo(sx, cy - r);
    ctx.lineTo(sx + r, cy);
    ctx.lineTo(sx, cy + r);
    ctx.lineTo(sx - r, cy);
    ctx.closePath();
  }
  ctx.fillStyle = flashing ? '#ffffff' : def.visual.color;
  ctx.fill();
  ctx.strokeStyle = isMine ? '#8fd0ff' : '#ffb3ab';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = `${12 * p.scale}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.visual.icon, sx, cy);

  drawHpBar(ctx, sx, cy - r - 4, r * 2 + 4, unit.hp, unit.maxHp, '#4fd07a', unit.shieldHp);
}

function drawEffects(ctx: CanvasRenderingContext2D, mySide: Side, now: number): void {
  for (let i = effects.length - 1; i >= 0; i--) {
    const fx = effects[i];
    const age = (now - fx.startedAt) / fx.durationMs;
    if (age >= 1) {
      effects.splice(i, 1);
      continue;
    }
    const p = project(mySide, fx.x, fx.y);
    const { sx, sy } = p;
    const rPx = fx.radius * SCALE * p.scale;
    ctx.save();
    if (fx.kind === 'spawn') {
      ctx.globalAlpha = 1 - age;
      groundEllipse(ctx, sx, sy, rPx * age, fx.color);
    } else if (fx.kind === 'death') {
      ctx.globalAlpha = 1 - age;
      const particles = 6;
      for (let q = 0; q < particles; q++) {
        const angle = (q / particles) * Math.PI * 2 + fx.startedAt;
        const dist = rPx * age;
        ctx.beginPath();
        ctx.arc(sx + Math.cos(angle) * dist, sy - 6 + Math.sin(angle) * dist * SQUASH, 3 * (1 - age) * p.scale, 0, Math.PI * 2);
        ctx.fillStyle = fx.color;
        ctx.fill();
      }
      if (fx.icon) {
        ctx.font = `${(12 + age * 8) * p.scale}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(fx.icon, sx, sy - 8 - age * 16);
      }
    } else if (fx.kind === 'blast') {
      const grow = Math.min(1, age * 1.6);
      ctx.globalAlpha = (1 - age) * 0.45;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rPx * grow, rPx * grow * SQUASH, 0, 0, Math.PI * 2);
      ctx.fillStyle = fx.color;
      ctx.fill();
      ctx.globalAlpha = 1 - age;
      groundEllipse(ctx, sx, sy, rPx * grow, '#ffffff');
    }
    ctx.restore();
  }

  ctx.save();
  ctx.textAlign = 'center';
  for (let i = floatTexts.length - 1; i >= 0; i--) {
    const ft = floatTexts[i];
    const age = (now - ft.startedAt) / 800;
    if (age >= 1) {
      floatTexts.splice(i, 1);
      continue;
    }
    const p = project(mySide, ft.x, ft.y);
    ctx.font = `bold ${12 * p.scale}px sans-serif`;
    ctx.globalAlpha = 1 - age;
    ctx.fillStyle = ft.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    const yy = p.sy - 22 - age * 22;
    ctx.strokeText(ft.text, p.sx, yy);
    ctx.fillText(ft.text, p.sx, yy);
  }
  ctx.restore();
}

/** Fills a horizontal band of the ground plane (vy range) as a perspective trapezoid. */
function groundBand(ctx: CanvasRenderingContext2D, vy1: number, vy2: number, fill: string): void {
  const t1 = tOf(vy1);
  const t2 = tOf(vy2);
  const s1 = scaleAt(t1);
  const s2 = scaleAt(t2);
  const y1 = syOf(t1);
  const y2 = syOf(t2);
  ctx.beginPath();
  ctx.moveTo(CX - HALF_W * s1, y1);
  ctx.lineTo(CX + HALF_W * s1, y1);
  ctx.lineTo(CX + HALF_W * s2, y2);
  ctx.lineTo(CX - HALF_W * s2, y2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export interface DeployPreview {
  x: number;
  y: number;
  valid: boolean;
  spellRadius?: number;
}

export function renderFrame(ctx: CanvasRenderingContext2D, mySide: Side, deployPreview: DeployPreview | null): void {
  const now = performance.now();
  const snapshot = currSnap;
  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Backdrop behind the tilted table
  ctx.fillStyle = '#10151a';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Ground plane: alternating grass bands for depth, CR checker-style
  for (let vy = 0; vy < ARENA_HEIGHT; vy += 2) {
    groundBand(ctx, vy, vy + 2, (vy / 2) % 2 === 0 ? '#1c2b1f' : '#203225');
  }
  // River across the middle (view coords are symmetric, so it's always centered)
  groundBand(ctx, ARENA_HEIGHT / 2 - 1, ARENA_HEIGHT / 2 + 1, '#25445c');
  groundBand(ctx, ARENA_HEIGHT / 2 - 1, ARENA_HEIGHT / 2 - 0.7, 'rgba(255,255,255,0.08)');

  // Table edge glow at the near side
  groundBand(ctx, ARENA_HEIGHT - 0.4, ARENA_HEIGHT, 'rgba(0,0,0,0.35)');

  // Own-half highlight while a non-spell card is selected
  if (deployPreview && deployPreview.spellRadius === undefined) {
    groundBand(ctx, ARENA_HEIGHT / 2, ARENA_HEIGHT, 'rgba(255,255,255,0.05)');
  }

  if (!snapshot) return;

  const lerpT = Math.min(1, (now - currArrivedAt) / SNAPSHOT_INTERVAL_MS);

  // Painter's algorithm: everything on the ground sorts by view depth (far → near)
  interface Drawable {
    vy: number;
    draw: () => void;
  }
  const drawables: Drawable[] = [];
  for (const tower of snapshot.towers) {
    drawables.push({ vy: toView(mySide, tower.x, tower.y).vy, draw: () => drawTower(ctx, mySide, tower, now) });
  }
  for (const unit of snapshot.units) {
    const pos = unitRenderPos(unit, lerpT);
    drawables.push({ vy: toView(mySide, pos.x, pos.y).vy, draw: () => drawUnit(ctx, mySide, unit, lerpT, now) });
  }
  drawables.sort((a, b) => a.vy - b.vy);
  for (const d of drawables) d.draw();

  drawEffects(ctx, mySide, now);

  if (deployPreview) {
    const p = project(mySide, deployPreview.x, deployPreview.y);
    const color = deployPreview.valid ? 'rgba(140,255,150,0.9)' : 'rgba(255,90,90,0.9)';
    groundEllipse(ctx, p.sx, p.sy, 12 * p.scale, color);
    if (deployPreview.spellRadius !== undefined) {
      groundEllipse(
        ctx,
        p.sx,
        p.sy,
        deployPreview.spellRadius * SCALE * p.scale,
        deployPreview.valid ? 'rgba(255,200,90,0.8)' : 'rgba(255,90,90,0.6)',
        true
      );
    }
  }

  // Overtime tint
  if (snapshot.overtime && snapshot.phase === 'battle') {
    ctx.fillStyle = 'rgba(200,60,40,0.06)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }
}

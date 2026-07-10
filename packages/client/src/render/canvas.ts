import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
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

function drawHpBar(ctx: CanvasRenderingContext2D, sx: number, sy: number, width: number, hp: number, maxHp: number, color: string) {
  const barWidth = width;
  const barHeight = 4;
  const frac = Math.max(0, hp / maxHp);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(sx - barWidth / 2, sy - barHeight - 2, barWidth, barHeight);
  ctx.fillStyle = color;
  ctx.fillRect(sx - barWidth / 2, sy - barHeight - 2, barWidth * frac, barHeight);
}

function drawTower(ctx: CanvasRenderingContext2D, mySide: Side, tower: TowerState) {
  if (!tower.alive) return;
  const { sx, sy } = toScreen(mySide, tower.x, tower.y);
  const isMine = tower.side === mySide;
  const size = tower.slot === 'king' ? 26 : 20;
  ctx.fillStyle = isMine ? '#3f7fbf' : '#c0463e';
  ctx.strokeStyle = tower.active ? '#ffd35c' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 2;
  ctx.fillRect(sx - size / 2, sy - size / 2, size, size);
  ctx.strokeRect(sx - size / 2, sy - size / 2, size, size);
  drawHpBar(ctx, sx, sy - size / 2, size + 6, tower.hp, tower.maxHp, '#4fd07a');
}

function drawUnit(ctx: CanvasRenderingContext2D, mySide: Side, unit: MatchSnapshot['units'][number]) {
  const { sx, sy } = toScreen(mySide, unit.x, unit.y);
  const def = getUnitDefinition(unit.unitDefId);
  const isMine = unit.ownerSide === mySide;
  const radius = 10;

  ctx.beginPath();
  if (def.visual.shape === 'circle') {
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
  } else if (def.visual.shape === 'square') {
    ctx.rect(sx - radius, sy - radius, radius * 2, radius * 2);
  } else if (def.visual.shape === 'triangle') {
    ctx.moveTo(sx, sy - radius);
    ctx.lineTo(sx + radius, sy + radius);
    ctx.lineTo(sx - radius, sy + radius);
    ctx.closePath();
  } else {
    ctx.moveTo(sx, sy - radius);
    ctx.lineTo(sx + radius, sy);
    ctx.lineTo(sx, sy + radius);
    ctx.lineTo(sx - radius, sy);
    ctx.closePath();
  }
  ctx.fillStyle = def.visual.color;
  ctx.fill();
  ctx.strokeStyle = isMine ? '#8fd0ff' : '#ffb3ab';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.visual.icon, sx, sy);

  drawHpBar(ctx, sx, sy - radius - 2, radius * 2 + 4, unit.hp, unit.maxHp, '#4fd07a');
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  snapshot: MatchSnapshot | null,
  mySide: Side,
  deployPreview: { x: number; y: number; valid: boolean } | null
): void {
  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.fillStyle = '#1c2b1f';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // River (always visually centered regardless of side, since it's symmetric)
  ctx.fillStyle = '#25445c';
  ctx.fillRect(0, CANVAS_HEIGHT / 2 - SCALE, CANVAS_WIDTH, SCALE * 2);

  // Own-half highlight while a card is selected
  if (deployPreview) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(0, CANVAS_HEIGHT / 2, CANVAS_WIDTH, CANVAS_HEIGHT / 2);
  }

  if (!snapshot) return;

  for (const tower of snapshot.towers) drawTower(ctx, mySide, tower);
  for (const unit of snapshot.units) drawUnit(ctx, mySide, unit);

  if (deployPreview) {
    const { sx, sy } = toScreen(mySide, deployPreview.x, deployPreview.y);
    ctx.beginPath();
    ctx.arc(sx, sy, 12, 0, Math.PI * 2);
    ctx.strokeStyle = deployPreview.valid ? 'rgba(140,255,150,0.9)' : 'rgba(255,90,90,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

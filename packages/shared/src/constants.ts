/** Arena is an abstract width x height grid; all positions are floats within these bounds. */
export const ARENA_WIDTH = 18;
export const ARENA_HEIGHT = 32;

/** The river splits the arena in half; ground units cannot cross it directly (Phase 1: visual only, see combat.ts note). */
export const RIVER_Y = ARENA_HEIGHT / 2;

export const SIM_TICK_MS = 50; // 20 Hz
export const SNAPSHOT_INTERVAL_MS = 100; // 10 Hz

export const STARTING_ELIXIR = 5;
export const MAX_ELIXIR = 10;
export const ELIXIR_REGEN_MS = 2800; // 1 elixir per 2.8s, matches genre feel

export const HAND_SIZE = 4;
export const DECK_SIZE = 8;

/**
 * CR-style match timing: 3-minute regulation with double elixir in the final
 * minute. If crowns are tied at regulation end, up to 2 minutes of overtime at
 * triple elixir where the first tower destroyed wins (sudden death). If overtime
 * expires, tiebreak by total tower damage; equal damage is a genuine draw.
 */
export const MATCH_DURATION_MS = 3 * 60 * 1000;
export const DOUBLE_ELIXIR_START_MS = 2 * 60 * 1000; // final minute of regulation
export const OVERTIME_DURATION_MS = 2 * 60 * 1000;
export const TOTAL_MATCH_MS = MATCH_DURATION_MS + OVERTIME_DURATION_MS;

export function elixirRateMultiplier(simClockMs: number): number {
  if (simClockMs >= MATCH_DURATION_MS) return 3; // overtime
  if (simClockMs >= DOUBLE_ELIXIR_START_MS) return 2; // last minute of regulation
  return 1;
}

export const MODIFIER_PICK_INTERVAL_MS = 45 * 1000;
export const MODIFIER_AUTO_PICK_MS = 15 * 1000;
export const MAX_ACTIVE_MODIFIERS = 5;

export const KING_TOWER_HP = 1700;
export const KING_TOWER_DAMAGE = 90;
export const KING_TOWER_RANGE = 7;
export const KING_TOWER_ATTACK_SPEED = 1; // attacks per second

export const SIDE_TOWER_HP = 1000;
export const SIDE_TOWER_DAMAGE = 110;
export const SIDE_TOWER_RANGE = 7.5;
export const SIDE_TOWER_ATTACK_SPEED = 1;

/** Tower layout, mirrored for the top player (y' = ARENA_HEIGHT - y). Bottom player is the reference. */
export const TOWER_LAYOUT = {
  king: { x: ARENA_WIDTH / 2, y: 2 },
  left: { x: 3.5, y: 5 },
  right: { x: ARENA_WIDTH - 3.5, y: 5 },
} as const;

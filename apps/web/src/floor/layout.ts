export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

export const FLOOR_COLS = 4;
export const AGENT_PALETTE = ['#58d6bd', '#a78bfa', '#fbbf24', '#60a5fa', '#fb7185', '#34d399', '#f97316', '#38bdf8', '#e879f9', '#2dd4bf'];

export function agentColor(index: number): string {
  return AGENT_PALETTE[index % AGENT_PALETTE.length];
}

/** Desk anchor on the office grid: 4 columns per row, front row first. */
export function deskSlot(index: number): Vec3 {
  const col = index % FLOOR_COLS;
  const row = Math.floor(index / FLOOR_COLS);
  return [Number((-5.4 + col * 3.6).toFixed(2)), 0, Number((2.1 - row * 3.45).toFixed(2))];
}

/** Standing spot in front of the desk, facing the camera. */
export function actorHome(index: number): Vec3 {
  const [x, , z] = deskSlot(index);
  return [x, 0, Number((z + 0.66).toFixed(2))];
}

/** Where a speaker stands to talk with a colleague at their desk. */
export function huddleSpot(speakerHome: Vec3, listenerHome: Vec3): { target: Vec3; lookAt: Vec2 } {
  const side = speakerHome[0] <= listenerHome[0] ? -1 : 1;
  const target: Vec3 = [Number((listenerHome[0] + side * 1.08).toFixed(2)), 0, Number((listenerHome[2] + 0.26).toFixed(2))];
  return { target, lookAt: [listenerHome[0], listenerHome[2]] };
}

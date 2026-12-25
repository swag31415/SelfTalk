// The 16 fixed sides. `key` never changes; a side's name starts as its key and can be edited.
export const FIXED_SIDES = [
  { key: "Violet", color: "#8179c4" },
  { key: "Indigo", color: "#668bb7" },
  { key: "Blue", color: "#5b9bd5" },
  { key: "Teal", color: "#4fa89c" },
  { key: "Moss", color: "#6fa281" },
  { key: "Green", color: "#74b66c" },
  { key: "Lime", color: "#a8bd58" },
  { key: "Amber", color: "#cf9951" },
  { key: "Orange", color: "#df7d4d" },
  { key: "Coral", color: "#dd6d69" },
  { key: "Rose", color: "#d36e83" },
  { key: "Pink", color: "#c878ac" },
  { key: "Plum", color: "#9d6fb5" },
  { key: "Slate", color: "#77849b" },
  { key: "Stone", color: "#9b927d" },
  { key: "Sand", color: "#c5ad82" },
] as const;

export type PaletteKey = (typeof FIXED_SIDES)[number]["key"];

export function paletteKey(value: unknown): PaletteKey | null {
  if (typeof value !== "string") return null;
  const wanted = value.trim().toLowerCase();
  return FIXED_SIDES.find((side) => side.key.toLowerCase() === wanted)?.key ?? null;
}

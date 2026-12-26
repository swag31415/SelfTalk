import { FIXED_SIDES } from "@/lib/sides";

export function Bird({
  side,
  full = false,
  flip = false,
}: {
  side?: { paletteKey?: string | null; color?: string };
  full?: boolean;
  flip?: boolean;
}) {
  const key =
    side?.paletteKey ||
    FIXED_SIDES.find((item) => item.color === side?.color)?.key ||
    "Coral";
  return (
    <svg
      aria-hidden="true"
      className={full ? "perched-bird" : "bird-tile"}
      width={full ? 64 : 34}
      height={full ? 128 : 34}
      viewBox={full ? "0 0 200 400" : "66 36 116 116"}
      style={{ transform: flip ? "scaleX(-1)" : undefined }}
    >
      <use
        href={`/telegraph/birds.svg#${full ? "bird" : "bustS"}-${key}`}
        width={full ? 200 : 116}
        height={full ? 400 : 116}
        x={full ? 0 : 66}
        y={full ? 0 : 36}
      />
    </svg>
  );
}

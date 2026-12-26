import { FIXED_SIDES } from "./sides";
export const HEAD_COLORS = Object.fromEntries(
  FIXED_SIDES.map((side, i) => [
    side.key,
    [
      "#8D6CC9",
      "#5463B8",
      "#3E86C6",
      "#2E9C94",
      "#6F8A4A",
      "#4FA35A",
      "#B4C34A",
      "#E6A83A",
      "#E8803A",
      "#D4505C",
      "#D35C8A",
      "#E38DB4",
      "#8A4F7D",
      "#6F7F94",
      "#A39A88",
      "#D8BE8E",
    ][i],
  ]),
);
function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function luminance(hex: string) {
  return rgb(hex)
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function mix(a: string, b: string, t: number) {
  const left = rgb(a),
    right = rgb(b);
  return (
    "#" +
    left
      .map((v, i) =>
        Math.round(v * (1 - t) + right[i] * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
export function nameColor(key: string, night = false) {
  const head = HEAD_COLORS[key] || HEAD_COLORS.Coral;
  const block = night ? "#4C393A" : "#F0EEE7";
  const quote = mix(block, head, 0.16);
  for (let k = 100; k >= 0; k--) {
    const candidate = mix(night ? "#FFFFFF" : "#1A1410", head, k / 100);
    if (contrast(candidate, block) >= 4.7 && contrast(candidate, quote) >= 4.7)
      return candidate;
  }
  return night ? "#FFFFFF" : "#1A1410";
}

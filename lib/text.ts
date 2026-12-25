export const MESSAGE_MAX = 20_000;
export const TITLE_MAX = 120;
export const NAME_MAX = 24;
export const UNTITLED = "Untitled conversation";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Cuts to at most `max` UTF-16 units without splitting an emoji or accented letter. */
export function truncate(text: string, max: number) {
  if (text.length <= max) return text;
  let end = 0;
  for (const { index, segment } of segmenter.segment(text)) {
    if (index + segment.length > max) break;
    end = index + segment.length;
  }
  return text.slice(0, end);
}

export const singleLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** One full emoji (or character), or null. The size cap stops endless combining marks. */
export function oneGrapheme(value: unknown) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 64) return null;
  return [...segmenter.segment(text)].length === 1 ? text : null;
}

export const titleFromMessage = (body: string) =>
  truncate(singleLine(body).split(" ").slice(0, 6).join(" "), TITLE_MAX) || UNTITLED;

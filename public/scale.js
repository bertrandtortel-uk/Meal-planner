// Scales the amounts that start ingredient lines. "2 x 400 g tins" scales the 2; a line with no amount stays.

const GLYPHS = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };
const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?(?:\s?[¼½¾⅓⅔⅛])?|[¼½¾⅓⅔⅛])`;
const LINE = new RegExp(String.raw`^([-•*\s]*)(${NUMBER})(?:(\s*(?:-|–|to)\s*)(${NUMBER}))?`);

function read(text) {
  const glyph = GLYPHS[text.at(-1)];
  if (glyph) return (Number(text.slice(0, -1).trim()) || 0) + glyph;
  if (!text.includes("/")) return Number(text.replaceAll(",", ""));
  const [whole, bottom] = text.split("/");
  const parts = whole.trim().split(/\s+/).map(Number);
  const top = parts.pop();
  return (parts[0] ?? 0) + top / Number(bottom);
}

/** An amount a cook can measure: fives for large ones, quarters for small ones. */
export function amount(number) {
  if (number >= 100) return String(Math.round(number / 5) * 5);
  if (number >= 10) return String(Math.round(number));
  const quarters = Math.max(1, Math.round(number * 4));
  return `${Math.floor(quarters / 4) || ""}${["", "¼", "½", "¾"][quarters % 4]}`;
}

export function scaleLine(line, factor) {
  if (factor === 1) return line;
  return line.replace(LINE, (_, before, first, dash, second) =>
    [before, amount(read(first) * factor), dash, second && amount(read(second) * factor)].join(""),
  );
}

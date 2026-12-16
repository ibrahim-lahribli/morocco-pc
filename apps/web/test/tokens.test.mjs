import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * Pins the token layer and measures the contrast of the pairs the shell really
 * paints — including the alpha-composited one, because a 60 % ink-inverse is not
 * the same colour as ink-inverse.
 *
 * Honest scope: the snapshot records the transcription of the approved design.
 * It detects drift; it cannot prove fidelity to an image.
 */
const CSS = new URL("../app/globals.css", import.meta.url);
const SNAPSHOT = new URL("./tokens.snapshot.json", import.meta.url);

function parseTokens(css) {
  const tokens = {};
  for (const match of css.matchAll(
    /--color-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*;/g,
  )) {
    tokens[`color-${match[1]}`] = match[2].toLowerCase();
  }
  return tokens;
}

function rgb(hex) {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((c) => c + c)
          .join("")
      : value;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
}

function channel(value) {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function luminance([r, g, b]) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** sRGB source-over composite, the same result Tailwind's `/60` paints on a
 * flat background (v4 mixes in oklab; the two differ by well under a ratio
 * point at these values, and the assertion has 1.3 points of headroom). */
function composite(fg, alpha, bg) {
  const f = rgb(fg);
  const b = rgb(bg);
  return f.map((value, i) => Math.round(value * alpha + b[i] * (1 - alpha)));
}

function ratio(a, b) {
  const la = Array.isArray(a) ? luminance(a) : luminance(rgb(a));
  const lb = Array.isArray(b) ? luminance(b) : luminance(rgb(b));
  const [lighter, darker] = [Math.max(la, lb), Math.min(la, lb)];
  return (lighter + 0.05) / (darker + 0.05);
}

const tokens = parseTokens(readFileSync(CSS, "utf8"));
const snapshot = JSON.parse(readFileSync(SNAPSHOT, "utf8"));

test("design tokens are frozen", () => {
  assert.deepEqual(tokens, snapshot);
});

test("text pairs the shell paints meet WCAG AA", () => {
  const pairs = [
    ["color-ink", "color-card"],
    ["color-ink", "color-page"],
    ["color-ink-muted", "color-card"],
    ["color-ink-muted", "color-page"],
    ["color-ink-inverse", "color-navy"],
    ["color-ink-inverse-muted", "color-navy"],
    ["color-aqua", "color-navy"],
    ["color-navy", "color-aqua"],
    // The tab strip: "Recommandée" on the page-coloured strip, and on the
    // selected tab's own card fill.
    ["color-teal", "color-page"],
    ["color-teal", "color-card"],
  ];

  for (const [fg, bg] of pairs) {
    const measured = ratio(tokens[fg], tokens[bg]);
    assert.ok(
      measured >= 4.5,
      `${fg} on ${bg} is ${measured.toFixed(2)}:1, needs 4.5:1`,
    );
  }
});

test("the 60% inverse text used by the stepper meets WCAG AA", () => {
  const measured = ratio(
    composite(tokens["color-ink-inverse"], 0.6, tokens["color-navy"]),
    tokens["color-navy"],
  );
  assert.ok(
    measured >= 4.5,
    `ink-inverse/60 on navy is ${measured.toFixed(2)}:1, needs 4.5:1`,
  );
});

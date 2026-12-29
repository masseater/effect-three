import { ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Predicate } from "effect";

import type { Vec2 } from "#/types.ts";

/** @hime5 effect-three.io.parse-helpers.token-state */
interface TokenScanState {
  readonly out: readonly string[];
  readonly buf: string;
}

const isWsChar = (ch: string, includeNewline: boolean): boolean =>
  ch === " " || ch === "\t" || ch === "\r" || (includeNewline && ch === "\n");

const flushTokenState = (state: TokenScanState): TokenScanState => {
  if (state.buf.length > ZERO) {
    return { out: [...state.out, state.buf], buf: "" };
  }
  return state;
};

const stepWsScan = (state: TokenScanState, ch: string, includeNewline: boolean): TokenScanState => {
  if (isWsChar(ch, includeNewline)) {
    return flushTokenState(state);
  }
  return { out: state.out, buf: state.buf + ch };
};

export const splitOnWhitespace = (raw: string, includeNewline: boolean): readonly string[] => {
  let state: TokenScanState = { out: [], buf: "" };
  for (const ch of raw) {
    state = stepWsScan(state, ch, includeNewline);
  }
  return flushTokenState(state).out;
};

export const splitInlineTokens = (line: string): readonly string[] =>
  splitOnWhitespace(line, false);

export const splitAsciiWs = (raw: string): readonly string[] => splitOnWhitespace(raw, true);

export const fanTriangulate = (ring: readonly number[]): readonly number[] => {
  const out: number[] = [];
  const first = ring[ZERO] ?? ZERO;
  for (let idx = ONE; idx + ONE < ring.length; idx += ONE) {
    out.push(first, ring[idx] ?? ZERO, ring[idx + ONE] ?? ZERO);
  }
  return out;
};

export const toNum = (token: string | undefined, fallback = ZERO): number => {
  if (Predicate.isUndefined(token)) {
    return fallback;
  }
  const parsed = Number(token);
  if (Number.isFinite(parsed)) {
    return parsed;
  }
  return fallback;
};

const sampleCurve = (
  steps: number,
  evalAt: (frac: number, inv: number) => Vec2,
): readonly Vec2[] => {
  const out: Vec2[] = [];
  for (let step = ONE; step <= steps; step += ONE) {
    const frac = step / steps;
    out.push(evalAt(frac, ONE - frac));
  }
  return out;
};

export const sampleQuadBezier = (
  pts: readonly [Vec2, Vec2, Vec2],
  steps: number,
): readonly Vec2[] => {
  const [start, cp, end] = pts;
  return sampleCurve(steps, (frac, inv) => ({
    x: inv * inv * start.x + TWO * inv * frac * cp.x + frac * frac * end.x,
    y: inv * inv * start.y + TWO * inv * frac * cp.y + frac * frac * end.y,
  }));
};

export const sampleCubicBezier = (
  pts: readonly [Vec2, Vec2, Vec2, Vec2],
  steps: number,
): readonly Vec2[] => {
  const [start, c1, c2, end] = pts;
  return sampleCurve(steps, (frac, inv) => ({
    x:
      inv * inv * inv * start.x +
      THREE * inv * inv * frac * c1.x +
      THREE * inv * frac * frac * c2.x +
      frac * frac * frac * end.x,
    y:
      inv * inv * inv * start.y +
      THREE * inv * inv * frac * c1.y +
      THREE * inv * frac * frac * c2.y +
      frac * frac * frac * end.y,
  }));
};

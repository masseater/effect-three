import { NOTHING, NO_ITEMS, STEP, X_OFFSET, Y_OFFSET } from "@effect-three/numbers";
import { Predicate } from "effect";

/** @hime5 effect-three.io.parse-helpers.token-state */
interface TokenScanState {
  readonly out: readonly string[];
  readonly buf: string;
}

const isWsChar = (ch: string, includeNewline: boolean): boolean =>
  ch === " " || ch === "\t" || ch === "\r" || (includeNewline && ch === "\n");

const flushTokenState = (state: TokenScanState): TokenScanState => {
  if (state.buf.length > NO_ITEMS) {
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
  const first = ring[X_OFFSET] ?? NOTHING;
  for (let idx = 1; idx + STEP < ring.length; idx += STEP) {
    out.push(first, ring[idx] ?? NOTHING, ring[idx + Y_OFFSET] ?? NOTHING);
  }
  return out;
};

export const toNum = (token: string | undefined, fallback = NOTHING): number => {
  if (Predicate.isUndefined(token)) {
    return fallback;
  }
  const parsed = Number(token);
  if (Number.isFinite(parsed)) {
    return parsed;
  }
  return fallback;
};

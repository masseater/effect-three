import {
  LONE_ITEM,
  NO_ITEMS,
  STEP,
  TWICE,
  VEC3_SIZE,
  WORD_BYTES,
  Y_OFFSET,
  Z_OFFSET,
} from "@effect-three/numbers";
import { Option, String as EffString } from "effect";

import { sampleCubicBezier, sampleQuadBezier } from "./bezier.ts";
import type { SvgContour, Vec2 } from "./contract.ts";

/** @hime5 effect-three.io.svg.curve-steps */
const CURVE_STEPS = 8;

/** @hime5 effect-three.io.svg.token-pattern */
const SVG_TOKEN_REGEX = /[MmLlHhVvZzCcQq]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/gu;

const tokenizeSvgPath = (data: string): readonly string[] => {
  const matched = EffString.match(SVG_TOKEN_REGEX)(data);
  if (Option.isNone(matched)) {
    return [];
  }
  const out: string[] = [];
  for (const item of matched.value) {
    out.push(item);
  }
  return out;
};

/** @hime5 effect-three.io.svg.state */
interface SvgState {
  readonly contours: readonly SvgContour[];
  readonly points: readonly Vec2[];
  readonly cur: Vec2;
  readonly start: Vec2;
  readonly activeCmd: string;
  readonly idx: number;
}

const isSvgCmdToken = (token: string): boolean =>
  token.length === LONE_ITEM && EffString.includes(token)("MmLlHhVvZzCcQq");

const resolveSvgPoint = (base: Vec2, raw: Vec2, isRel: boolean): Vec2 => {
  if (isRel) {
    return { x: base.x + raw.x, y: base.y + raw.y };
  }
  return raw;
};

const svgPairAt = (
  tokens: readonly string[],
  idx: number,
  ctx: Readonly<{ base: Vec2; isRel: boolean }>,
): Vec2 =>
  resolveSvgPoint(
    ctx.base,
    { x: Number(tokens[idx] ?? "0"), y: Number(tokens[idx + Y_OFFSET] ?? "0") },
    ctx.isRel,
  );

const stepSvgMove = (tokens: readonly string[], state: SvgState, cmd: string): SvgState => {
  const next = svgPairAt(tokens, state.idx, { base: state.cur, isRel: cmd === "m" });
  let { contours } = state;
  if (state.points.length > NO_ITEMS) {
    contours = [...contours, { points: state.points, closed: false }];
  }
  let implicit = "L";
  if (cmd === "m") {
    implicit = "l";
  }
  return {
    contours,
    points: [next],
    cur: next,
    start: next,
    activeCmd: implicit,
    idx: state.idx + Z_OFFSET,
  };
};

const stepSvgLine = (tokens: readonly string[], state: SvgState, cmd: string): SvgState => {
  const next = svgPairAt(tokens, state.idx, { base: state.cur, isRel: cmd === "l" });
  return {
    ...state,
    points: [...state.points, next],
    cur: next,
    activeCmd: cmd,
    idx: state.idx + Z_OFFSET,
  };
};

const stepSvgAxis = (tokens: readonly string[], state: SvgState, cmd: string): SvgState => {
  const val = Number(tokens[state.idx] ?? "0");
  let next: Vec2 = { x: state.cur.x, y: state.cur.y + val };
  if (cmd === "H") {
    next = { x: val, y: state.cur.y };
  } else if (cmd === "h") {
    next = { x: state.cur.x + val, y: state.cur.y };
  } else if (cmd === "V") {
    next = { x: state.cur.x, y: val };
  }
  return {
    ...state,
    points: [...state.points, next],
    cur: next,
    activeCmd: cmd,
    idx: state.idx + STEP,
  };
};

const stepSvgQuad = (tokens: readonly string[], state: SvgState, cmd: string): SvgState => {
  const ctx = { base: state.cur, isRel: cmd === "q" };
  const cp = svgPairAt(tokens, state.idx, ctx);
  const end = svgPairAt(tokens, state.idx + Z_OFFSET, ctx);
  return {
    ...state,
    points: [...state.points, ...sampleQuadBezier([state.cur, cp, end], CURVE_STEPS)],
    cur: end,
    activeCmd: cmd,
    idx: state.idx + WORD_BYTES,
  };
};

const stepSvgCubic = (tokens: readonly string[], state: SvgState, cmd: string): SvgState => {
  const ctx = { base: state.cur, isRel: cmd === "c" };
  const c1 = svgPairAt(tokens, state.idx, ctx);
  const c2 = svgPairAt(tokens, state.idx + Z_OFFSET, ctx);
  const end = svgPairAt(tokens, state.idx + WORD_BYTES, ctx);
  return {
    ...state,
    points: [...state.points, ...sampleCubicBezier([state.cur, c1, c2, end], CURVE_STEPS)],
    cur: end,
    activeCmd: cmd,
    idx: state.idx + VEC3_SIZE * TWICE,
  };
};

const stepSvgClose = (_tokens: readonly string[], state: SvgState): SvgState => {
  if (state.points.length === NO_ITEMS) {
    return { ...state, cur: state.start, activeCmd: "" };
  }
  return {
    contours: [...state.contours, { points: state.points, closed: true }],
    points: [],
    cur: state.start,
    start: state.start,
    activeCmd: "",
    idx: state.idx,
  };
};

/** @hime5 effect-three.io.svg.handler */
type SvgStepHandler = (tokens: readonly string[], state: SvgState, cmd: string) => SvgState;

/** @hime5 effect-three.io.svg.handlers */
const SVG_STEP_HANDLERS: ReadonlyMap<string, SvgStepHandler> = new Map<string, SvgStepHandler>([
  ["M", stepSvgMove],
  ["m", stepSvgMove],
  ["L", stepSvgLine],
  ["l", stepSvgLine],
  ["H", stepSvgAxis],
  ["h", stepSvgAxis],
  ["V", stepSvgAxis],
  ["v", stepSvgAxis],
  ["Q", stepSvgQuad],
  ["q", stepSvgQuad],
  ["C", stepSvgCubic],
  ["c", stepSvgCubic],
  ["Z", stepSvgClose],
  ["z", stepSvgClose],
]);

const stepSvgToken = (tokens: readonly string[], state: SvgState): SvgState => {
  const token = tokens[state.idx] ?? "";
  if (isSvgCmdToken(token)) {
    const advanced = { ...state, activeCmd: token, idx: state.idx + STEP };
    if (token === "Z" || token === "z") {
      return stepSvgClose(tokens, advanced);
    }
    return advanced;
  }
  const handler = SVG_STEP_HANDLERS.get(state.activeCmd);
  if (typeof handler === "function") {
    return handler(tokens, state, state.activeCmd);
  }
  return { ...state, idx: state.idx + STEP };
};

export const parseSvgPathData = (data: string): readonly SvgContour[] => {
  const tokens = tokenizeSvgPath(data);
  let state: SvgState = {
    contours: [],
    points: [],
    cur: { x: 0, y: 0 },
    start: { x: 0, y: 0 },
    activeCmd: "",
    idx: 0,
  };
  while (state.idx < tokens.length) {
    state = stepSvgToken(tokens, state);
  }
  if (state.points.length > NO_ITEMS) {
    return [...state.contours, { points: state.points, closed: false }];
  }
  return state.contours;
};

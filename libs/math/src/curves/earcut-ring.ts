import { NEG_ONE, ONE, THREE, TWO, ZERO } from "@effect-three/core/numbers";
import { Number as EffNumber } from "effect";

import { vec2 } from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

/** @hime5 effect-three.curves.earcut-ring.face */
export type Face = readonly [number, number, number];

/** @hime5 effect-three.curves.earcut-ring.tri-coords */
export interface TriCoords {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly cx: number;
  readonly cy: number;
}

export const pointInTri = (tri: TriCoords, px: number, py: number): boolean =>
  (tri.cx - px) * (tri.ay - py) >= (tri.ax - px) * (tri.cy - py) &&
  (tri.ax - px) * (tri.by - py) >= (tri.bx - px) * (tri.ay - py) &&
  (tri.bx - px) * (tri.cy - py) >= (tri.cx - px) * (tri.by - py);

export const pointInTriExceptFirst = (tri: TriCoords, px: number, py: number): boolean =>
  !(tri.ax === px && tri.ay === py) && pointInTri(tri, px, py);

const signOf = (value: number): number => {
  if (value > ZERO) {
    return ONE;
  }
  if (value < ZERO) {
    return NEG_ONE;
  }
  return ZERO;
};

const signedRingArea = (points: readonly Vec2[]): number => {
  let sum = ZERO;
  const count = points.length;
  for (let idx = ZERO, prev = count - ONE; idx < count; prev = idx, idx += ONE) {
    const first = points[prev] ?? vec2();
    const second = points[idx] ?? vec2();
    sum += (first.x - second.x) * (first.y + second.y);
  }
  return sum;
};

export const trimDupEndPt = (points: readonly Vec2[]): readonly Vec2[] => {
  const count = points.length;
  if (count <= TWO) {
    return points;
  }
  const first = points[ZERO] ?? vec2();
  const last = points[count - ONE] ?? vec2();
  if (first.x === last.x && first.y === last.y) {
    return points.slice(ZERO, count - ONE);
  }
  return points;
};

export const buildBridgeTri = (hole: Vec2, bridge: Vec2, qx: number): TriCoords => {
  if (hole.y < bridge.y) {
    return { ax: hole.x, ay: hole.y, bx: bridge.x, by: bridge.y, cx: qx, cy: hole.y };
  }
  return { ax: qx, ay: hole.y, bx: bridge.x, by: bridge.y, cx: hole.x, cy: hole.y };
};

export class EarcutRing {
  readonly #idxs: number[] = [];
  readonly #xs: number[] = [];
  readonly #ys: number[] = [];
  readonly #prev: number[] = [];
  readonly #next: number[] = [];
  readonly #faces: Face[] = [];

  public get faces(): readonly Face[] {
    return this.#faces;
  }

  public pushFace(prev: number, ear: number, next: number): void {
    this.#faces.push([this.vidx(prev), this.vidx(ear), this.vidx(next)]);
  }

  public alloc(vertIdx: number, x: number, y: number): number {
    const id = this.#idxs.length;
    this.#idxs.push(vertIdx);
    this.#xs.push(x);
    this.#ys.push(y);
    this.#prev.push(id);
    this.#next.push(id);
    return id;
  }

  public vx(id: number): number {
    return this.#xs[id] ?? ZERO;
  }

  public vy(id: number): number {
    return this.#ys[id] ?? ZERO;
  }

  public vidx(id: number): number {
    return this.#idxs[id] ?? ZERO;
  }

  public prevOf(id: number): number {
    return this.#prev[id] ?? id;
  }

  public nextOf(id: number): number {
    return this.#next[id] ?? id;
  }

  public link(prevId: number, nextId: number): void {
    this.#next[prevId] = nextId;
    this.#prev[nextId] = prevId;
  }

  public insertNode(vertIdx: number, point: Vec2, last: number): number {
    const id = this.alloc(vertIdx, point.x, point.y);
    if (last === NEG_ONE) {
      return id;
    }
    const after = this.nextOf(last);
    this.link(last, id);
    this.link(id, after);
    return id;
  }

  public removeNode(id: number): void {
    this.link(this.prevOf(id), this.nextOf(id));
  }

  public samePt(first: number, second: number): boolean {
    return this.vx(first) === this.vx(second) && this.vy(first) === this.vy(second);
  }

  public area(first: number, second: number, third: number): number {
    return (
      (this.vy(second) - this.vy(first)) * (this.vx(third) - this.vx(second)) -
      (this.vx(second) - this.vx(first)) * (this.vy(third) - this.vy(second))
    );
  }

  #onSegment(first: number, middle: number, second: number): boolean {
    const xOk = EffNumber.between(this.vx(middle), {
      minimum: Math.min(this.vx(first), this.vx(second)),
      maximum: Math.max(this.vx(first), this.vx(second)),
    });
    const yOk = EffNumber.between(this.vy(middle), {
      minimum: Math.min(this.vy(first), this.vy(second)),
      maximum: Math.max(this.vy(first), this.vy(second)),
    });
    return xOk && yOk;
  }

  #collinearOnSeg(ori: number, seg: readonly [number, number], pt: number): boolean {
    return ori === ZERO && this.#onSegment(seg[ZERO], pt, seg[ONE]);
  }

  #anyCollinearHit(
    oris: readonly [number, number, number, number],
    first: readonly [number, number],
    second: readonly [number, number],
  ): boolean {
    return (
      this.#collinearOnSeg(oris[ZERO], first, second[ZERO]) ||
      this.#collinearOnSeg(oris[ONE], first, second[ONE]) ||
      this.#collinearOnSeg(oris[TWO], second, first[ZERO]) ||
      this.#collinearOnSeg(oris[THREE], second, first[ONE])
    );
  }

  public segmentsCross(
    first: readonly [number, number],
    second: readonly [number, number],
  ): boolean {
    const [p1, q1] = first;
    const [p2, q2] = second;
    const o1 = signOf(this.area(p1, q1, p2));
    const o2 = signOf(this.area(p1, q1, q2));
    const o3 = signOf(this.area(p2, q2, p1));
    const o4 = signOf(this.area(p2, q2, q1));
    if (o1 !== o2 && o3 !== o4) {
      return true;
    }
    return this.#anyCollinearHit([o1, o2, o3, o4], first, second);
  }

  public locallyInside(first: number, second: number): boolean {
    const prev = this.prevOf(first);
    const next = this.nextOf(first);
    if (this.area(prev, first, next) < ZERO) {
      return this.area(first, second, next) >= ZERO && this.area(first, prev, second) >= ZERO;
    }
    return this.area(first, second, prev) < ZERO || this.area(first, next, second) < ZERO;
  }

  public sectorContains(first: number, second: number): boolean {
    return (
      this.area(this.prevOf(first), first, this.prevOf(second)) < ZERO &&
      this.area(this.nextOf(second), first, this.nextOf(first)) < ZERO
    );
  }

  #buildRingDir(points: readonly Vec2[], startIdx: number, forward: boolean): number {
    let last = NEG_ONE;
    if (forward) {
      for (let idx = ZERO; idx < points.length; idx += ONE) {
        last = this.insertNode(startIdx + idx, points[idx] ?? vec2(), last);
      }
      return last;
    }
    for (let idx = points.length - ONE; idx >= ZERO; idx -= ONE) {
      last = this.insertNode(startIdx + idx, points[idx] ?? vec2(), last);
    }
    return last;
  }

  public buildRing(points: readonly Vec2[], startIdx: number, clockwise: boolean): number {
    const forward = clockwise === signedRingArea(points) < ZERO;
    const last = this.#buildRingDir(points, startIdx, forward);
    if (last !== NEG_ONE && this.samePt(last, this.nextOf(last))) {
      this.removeNode(last);
      return this.nextOf(last);
    }
    return last;
  }

  #shouldDrop(id: number): boolean {
    const next = this.nextOf(id);
    return this.samePt(id, next) || this.area(this.prevOf(id), id, next) === ZERO;
  }

  #stepFilter(cur: number, end: number): Readonly<{ cur: number; end: number; again: boolean }> {
    if (!this.#shouldDrop(cur)) {
      return { cur: this.nextOf(cur), end, again: false };
    }
    this.removeNode(cur);
    const prev = this.prevOf(cur);
    if (prev === this.nextOf(prev)) {
      return { cur: NEG_ONE, end: NEG_ONE, again: false };
    }
    return { cur: prev, end: prev, again: true };
  }

  public filterPoints(start: number, stopAt = start): number {
    if (start === NEG_ONE) {
      return NEG_ONE;
    }
    let state: Readonly<{ cur: number; end: number; again: boolean }> = {
      cur: start,
      end: stopAt,
      again: false,
    };
    do {
      state = this.#stepFilter(state.cur, state.end);
      if (state.cur === NEG_ONE) {
        return NEG_ONE;
      }
    } while (state.again || state.cur !== state.end);
    return state.end;
  }

  public splitPolygon(first: number, second: number): number {
    const copyFirst = this.alloc(this.vidx(first), this.vx(first), this.vy(first));
    const copySecond = this.alloc(this.vidx(second), this.vx(second), this.vy(second));
    const firstNext = this.nextOf(first);
    const secondPrev = this.prevOf(second);
    this.link(first, second);
    this.link(copyFirst, firstNext);
    this.link(copySecond, copyFirst);
    this.link(secondPrev, copySecond);
    return copySecond;
  }

  public findLeftmost(start: number): number {
    let cur = start;
    let best = start;
    do {
      const cx = this.vx(cur);
      const bx = this.vx(best);
      if (cx < bx || (cx === bx && this.vy(cur) < this.vy(best))) {
        best = cur;
      }
      cur = this.nextOf(cur);
    } while (cur !== start);
    return best;
  }
}

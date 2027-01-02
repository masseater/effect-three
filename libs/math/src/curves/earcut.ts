import { FLIPPED, NOTHING, TRIANGLE_CORNERS, TWICE, VEC2_SIZE, WHOLE } from "@effect-three/numbers";
import { Number as EffNumber } from "effect";

import { vec2 } from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

import {
  EarcutRing,
  buildBridgeTri,
  pointInTri,
  pointInTriExceptFirst,
  trimDupEndPt,
} from "./earcut-ring.ts";
import type { Face, TriCoords } from "./earcut-ring.ts";

/** @hime5 effect-three.curves.earcut.tri-bounds */
interface TriBounds {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

/** @hime5 effect-three.curves.earcut.ray-scan */
interface RayScanResult {
  readonly qx: number;
  readonly bridge: number;
  readonly exact: boolean;
}

const triBoundsOf = (tri: TriCoords): TriBounds => ({
  xMin: Math.min(tri.ax, tri.bx, tri.cx),
  xMax: Math.max(tri.ax, tri.bx, tri.cx),
  yMin: Math.min(tri.ay, tri.by, tri.cy),
  yMax: Math.max(tri.ay, tri.by, tri.cy),
});

class EarcutSolver {
  readonly #ring = new EarcutRing();

  #pickLeftNode(first: number, second: number): number {
    if (this.#ring.vx(first) < this.#ring.vx(second)) {
      return first;
    }
    return second;
  }

  #edgeSlope(node: number): number {
    const next = this.#ring.nextOf(node);
    return (
      (this.#ring.vy(next) - this.#ring.vy(node)) / (this.#ring.vx(next) - this.#ring.vx(node))
    );
  }

  #compareXYSlope(first: number, second: number): number {
    const dx = this.#ring.vx(first) - this.#ring.vx(second);
    if (dx !== NOTHING) {
      return dx;
    }
    const dy = this.#ring.vy(first) - this.#ring.vy(second);
    if (dy !== NOTHING) {
      return dy;
    }
    return this.#edgeSlope(first) - this.#edgeSlope(second);
  }

  #rayEdgeIntersect(cur: number, next: number, hole: number): number {
    const hy = this.#ring.vy(hole);
    const cy = this.#ring.vy(cur);
    const ny = this.#ring.vy(next);
    if (ny === cy || !EffNumber.between(hy, { minimum: ny, maximum: cy })) {
      return Number.NEGATIVE_INFINITY;
    }
    return (
      this.#ring.vx(cur) + ((hy - cy) * (this.#ring.vx(next) - this.#ring.vx(cur))) / (ny - cy)
    );
  }

  #stepOuterRay(cur: number, hole: number, best: RayScanResult): RayScanResult {
    const next = this.#ring.nextOf(cur);
    if (this.#ring.samePt(hole, next)) {
      return { qx: this.#ring.vx(hole), bridge: next, exact: true };
    }
    const ix = this.#rayEdgeIntersect(cur, next, hole);
    const hx = this.#ring.vx(hole);
    if (ix <= hx && ix > best.qx) {
      return { qx: ix, bridge: this.#pickLeftNode(cur, next), exact: ix === hx };
    }
    return best;
  }

  #scanOuterRay(hole: number, outer: number): RayScanResult {
    if (this.#ring.samePt(hole, outer)) {
      return { qx: this.#ring.vx(hole), bridge: outer, exact: true };
    }
    let best: RayScanResult = { qx: Number.NEGATIVE_INFINITY, bridge: -1, exact: false };
    let cur = outer;
    do {
      best = this.#stepOuterRay(cur, hole, best);
      if (best.exact) {
        return best;
      }
      cur = this.#ring.nextOf(cur);
    } while (cur !== outer);
    return best;
  }

  #isBetterBridge(
    cur: number,
    best: number,
    metrics: Readonly<{ tan: number; tanMin: number }>,
  ): boolean {
    if (metrics.tan < metrics.tanMin) {
      return true;
    }
    if (metrics.tan > metrics.tanMin) {
      return false;
    }
    const cx = this.#ring.vx(cur);
    const bx = this.#ring.vx(best);
    return cx > bx || (cx === bx && this.#ring.sectorContains(best, cur));
  }

  #candidateTan(
    cur: number,
    hole: number,
    spec: Readonly<{ initial: number; tri: TriCoords }>,
  ): number {
    const cx = this.#ring.vx(cur);
    const hx = this.#ring.vx(hole);
    const inRange =
      cx !== hx && EffNumber.between(cx, { minimum: this.#ring.vx(spec.initial), maximum: hx });
    if (!inRange || !pointInTri(spec.tri, cx, this.#ring.vy(cur))) {
      return Number.POSITIVE_INFINITY;
    }
    if (!this.#ring.locallyInside(cur, hole)) {
      return Number.POSITIVE_INFINITY;
    }
    return Math.abs(this.#ring.vy(hole) - this.#ring.vy(cur)) / (hx - cx);
  }

  #refineBridge(hole: number, initial: number, qx: number): number {
    const tri = buildBridgeTri(
      vec2(this.#ring.vx(hole), this.#ring.vy(hole)),
      vec2(this.#ring.vx(initial), this.#ring.vy(initial)),
      qx,
    );
    let best = { node: initial, tanMin: Number.POSITIVE_INFINITY };
    let cur = initial;
    do {
      const tan = this.#candidateTan(cur, hole, { initial, tri });
      if (
        Number.isFinite(tan) &&
        this.#isBetterBridge(cur, best.node, { tan, tanMin: best.tanMin })
      ) {
        best = { node: cur, tanMin: tan };
      }
      cur = this.#ring.nextOf(cur);
    } while (cur !== initial);
    return best.node;
  }

  #findHoleBridge(hole: number, outer: number): number {
    const scan = this.#scanOuterRay(hole, outer);
    if (scan.bridge === FLIPPED || scan.exact) {
      return scan.bridge;
    }
    return this.#refineBridge(hole, scan.bridge, scan.qx);
  }

  #eliminateHole(hole: number, outer: number): number {
    const bridge = this.#findHoleBridge(hole, outer);
    if (bridge === FLIPPED) {
      return outer;
    }
    const split = this.#ring.splitPolygon(bridge, hole);
    this.#ring.filterPoints(split, this.#ring.nextOf(split));
    const filtered = this.#ring.filterPoints(bridge, this.#ring.nextOf(bridge));
    if (filtered === FLIPPED) {
      return outer;
    }
    return filtered;
  }

  #earBlocksPoint(cur: number, tri: TriCoords, bounds: TriBounds): boolean {
    const cx = this.#ring.vx(cur);
    const cy = this.#ring.vy(cur);
    const inBox =
      EffNumber.between(cx, { minimum: bounds.xMin, maximum: bounds.xMax }) &&
      EffNumber.between(cy, { minimum: bounds.yMin, maximum: bounds.yMax });
    return (
      inBox &&
      pointInTriExceptFirst(tri, cx, cy) &&
      this.#ring.area(this.#ring.prevOf(cur), cur, this.#ring.nextOf(cur)) >= NOTHING
    );
  }

  #earTriCoords(prev: number, ear: number, next: number): TriCoords {
    return {
      ax: this.#ring.vx(prev),
      ay: this.#ring.vy(prev),
      bx: this.#ring.vx(ear),
      by: this.#ring.vy(ear),
      cx: this.#ring.vx(next),
      cy: this.#ring.vy(next),
    };
  }

  #hasBlockingVertex(start: number, limit: number, tri: TriCoords): boolean {
    const bounds = triBoundsOf(tri);
    let cur = start;
    while (cur !== limit) {
      if (this.#earBlocksPoint(cur, tri, bounds)) {
        return true;
      }
      cur = this.#ring.nextOf(cur);
    }
    return false;
  }

  #isEar(ear: number): boolean {
    const prev = this.#ring.prevOf(ear);
    const next = this.#ring.nextOf(ear);
    if (this.#ring.area(prev, ear, next) >= NOTHING) {
      return false;
    }
    return !this.#hasBlockingVertex(
      this.#ring.nextOf(next),
      prev,
      this.#earTriCoords(prev, ear, next),
    );
  }

  #edgeCrossesDiagonal(cur: number, first: number, second: number): boolean {
    const next = this.#ring.nextOf(cur);
    const cIdx = this.#ring.vidx(cur);
    const nIdx = this.#ring.vidx(next);
    const fIdx = this.#ring.vidx(first);
    const sIdx = this.#ring.vidx(second);
    const disjoint = cIdx !== fIdx && nIdx !== fIdx && cIdx !== sIdx && nIdx !== sIdx;
    return disjoint && this.#ring.segmentsCross([cur, next], [first, second]);
  }

  #intersectsRing(first: number, second: number): boolean {
    let cur = first;
    do {
      if (this.#edgeCrossesDiagonal(cur, first, second)) {
        return true;
      }
      cur = this.#ring.nextOf(cur);
    } while (cur !== first);
    return false;
  }

  #rayCrossesEdge(cur: number, px: number, py: number): boolean {
    const next = this.#ring.nextOf(cur);
    const cy = this.#ring.vy(cur);
    const ny = this.#ring.vy(next);
    if (cy > py === ny > py || ny === cy) {
      return false;
    }
    return (
      px < ((this.#ring.vx(next) - this.#ring.vx(cur)) * (py - cy)) / (ny - cy) + this.#ring.vx(cur)
    );
  }

  #middleInside(first: number, second: number): boolean {
    let cur = first;
    let inside = false;
    const px = (this.#ring.vx(first) + this.#ring.vx(second)) / TWICE;
    const py = (this.#ring.vy(first) + this.#ring.vy(second)) / TWICE;
    do {
      if (this.#rayCrossesEdge(cur, px, py)) {
        inside = !inside;
      }
      cur = this.#ring.nextOf(cur);
    } while (cur !== first);
    return inside;
  }

  #isNonAdjacentDiagonal(first: number, second: number): boolean {
    const sIdx = this.#ring.vidx(second);
    return (
      this.#ring.vidx(this.#ring.nextOf(first)) !== sIdx &&
      this.#ring.vidx(this.#ring.prevOf(first)) !== sIdx &&
      !this.#intersectsRing(first, second)
    );
  }

  #hasInteriorTurn(first: number, second: number): boolean {
    const interior =
      this.#ring.locallyInside(first, second) &&
      this.#ring.locallyInside(second, first) &&
      this.#middleInside(first, second);
    if (!interior) {
      return false;
    }
    return (
      this.#ring.area(this.#ring.prevOf(first), first, this.#ring.prevOf(second)) !== NOTHING ||
      this.#ring.area(first, this.#ring.prevOf(second), second) !== NOTHING
    );
  }

  #isTouchingReflexPair(first: number, second: number): boolean {
    return (
      this.#ring.samePt(first, second) &&
      this.#ring.area(this.#ring.prevOf(first), first, this.#ring.nextOf(first)) > NOTHING &&
      this.#ring.area(this.#ring.prevOf(second), second, this.#ring.nextOf(second)) > NOTHING
    );
  }

  #isValidDiagonal(first: number, second: number): boolean {
    if (!this.#isNonAdjacentDiagonal(first, second)) {
      return false;
    }
    return this.#hasInteriorTurn(first, second) || this.#isTouchingReflexPair(first, second);
  }

  #tryCureAt(cur: number): number {
    const prev = this.#ring.prevOf(cur);
    const mid = this.#ring.nextOf(cur);
    const next = this.#ring.nextOf(mid);
    const crosses =
      !this.#ring.samePt(prev, next) &&
      this.#ring.segmentsCross([prev, cur], [mid, next]) &&
      this.#ring.locallyInside(prev, next) &&
      this.#ring.locallyInside(next, prev);
    if (!crosses) {
      return FLIPPED;
    }
    this.#ring.pushFace(prev, cur, next);
    this.#ring.removeNode(cur);
    this.#ring.removeNode(mid);
    return next;
  }

  #cureLocal(start: number): number {
    let cur = start;
    let entry = start;
    do {
      const cured = this.#tryCureAt(cur);
      if (cured !== FLIPPED) {
        entry = cured;
        cur = cured;
      }
      cur = this.#ring.nextOf(cur);
    } while (cur !== entry);
    return this.#ring.filterPoints(cur);
  }

  #trySplitFrom(first: number): boolean {
    let second = this.#ring.nextOf(this.#ring.nextOf(first));
    const limit = this.#ring.prevOf(first);
    while (second !== limit) {
      if (
        this.#ring.vidx(first) !== this.#ring.vidx(second) &&
        this.#isValidDiagonal(first, second)
      ) {
        const split = this.#ring.splitPolygon(first, second);
        this.#earcut(this.#ring.filterPoints(first, this.#ring.nextOf(first)), NOTHING);
        this.#earcut(this.#ring.filterPoints(split, this.#ring.nextOf(split)), NOTHING);
        return true;
      }
      second = this.#ring.nextOf(second);
    }
    return false;
  }

  #splitEarcut(start: number): void {
    let first = start;
    do {
      if (this.#trySplitFrom(first)) {
        return;
      }
      first = this.#ring.nextOf(first);
    } while (first !== start);
  }

  #handleStuck(ear: number, pass: number): void {
    if (pass === NOTHING) {
      this.#earcut(this.#ring.filterPoints(ear), WHOLE);
      return;
    }
    if (pass === WHOLE) {
      this.#earcut(this.#cureLocal(ear), VEC2_SIZE);
      return;
    }
    if (pass === VEC2_SIZE) {
      this.#splitEarcut(ear);
    }
  }

  #clipOneEar(ear: number): number {
    const prev = this.#ring.prevOf(ear);
    const next = this.#ring.nextOf(ear);
    this.#ring.pushFace(prev, ear, next);
    this.#ring.removeNode(ear);
    return this.#ring.nextOf(next);
  }

  #stepEarcut(
    state: Readonly<{ ear: number; stop: number }>,
    pass: number,
  ): Readonly<{ ear: number; stop: number; done: boolean }> {
    if (this.#isEar(state.ear)) {
      const nextEar = this.#clipOneEar(state.ear);
      return { ear: nextEar, stop: nextEar, done: false };
    }
    const nextEar = this.#ring.nextOf(state.ear);
    if (nextEar === state.stop) {
      this.#handleStuck(nextEar, pass);
      return { ear: nextEar, stop: state.stop, done: true };
    }
    return { ear: nextEar, stop: state.stop, done: false };
  }

  #earcut(start: number, pass: number): void {
    if (start === FLIPPED) {
      return;
    }
    let state = { ear: start, stop: start, done: false };
    while (!state.done && this.#ring.prevOf(state.ear) !== this.#ring.nextOf(state.ear)) {
      state = this.#stepEarcut(state, pass);
    }
  }

  #addHoleRing(
    rawHole: readonly Vec2[],
    offset: number,
  ): Readonly<{ nextOffset: number; leftmost: number }> {
    const hole = trimDupEndPt(rawHole);
    let leftmost = -1;
    if (hole.length >= TRIANGLE_CORNERS) {
      const list = this.#ring.buildRing(hole, offset, true);
      if (list !== FLIPPED) {
        leftmost = this.#ring.findLeftmost(list);
      }
    }
    return { nextOffset: offset + hole.length, leftmost };
  }

  #collectHoles(holes: readonly (readonly Vec2[])[], initialOffset: number): readonly number[] {
    const queue: number[] = [];
    let offset = initialOffset;
    for (const rawHole of holes) {
      const added = this.#addHoleRing(rawHole, offset);
      if (added.leftmost !== FLIPPED) {
        queue.push(added.leftmost);
      }
      offset = added.nextOffset;
    }
    queue.sort((left, right) => this.#compareXYSlope(left, right));
    return queue;
  }

  public triangulate(
    rawContour: readonly Vec2[],
    holes: readonly (readonly Vec2[])[],
  ): readonly Face[] {
    const contour = trimDupEndPt(rawContour);
    if (contour.length < TRIANGLE_CORNERS) {
      return [];
    }
    let outer = this.#ring.buildRing(contour, NOTHING, false);
    if (outer === FLIPPED || this.#ring.nextOf(outer) === this.#ring.prevOf(outer)) {
      return [];
    }
    for (const holeNode of this.#collectHoles(holes, contour.length)) {
      outer = this.#eliminateHole(holeNode, outer);
    }
    this.#earcut(outer, NOTHING);
    return this.#ring.faces;
  }
}

export const earcutTriangulateShape = (
  rawContour: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = [],
): readonly Face[] => new EarcutSolver().triangulate(rawContour, holes);

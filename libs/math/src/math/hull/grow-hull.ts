import { NOTHING, PAIR_SIZE, STEP, TRIANGLE_CORNERS } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, pipe } from "effect";

import { vec3 } from "#/math/vec3.ts";
import type { Vec3 } from "#/types.ts";

import type { CornerTriple, FirstHull } from "./first-hull.ts";
import { convexHullFace, faceDistance } from "./hull-face.ts";
import type { HullFace } from "./hull-face.ts";

/** @hime5 effect-three.math.grow-hull.clear-margin */
const CLEAR_MARGIN = 1000;

/** @hime5 effect-three.math.grow-hull.working-face */
interface WorkingFace {
  readonly face: HullFace;
  readonly corners: CornerTriple;
}

/** @hime5 effect-three.math.grow-hull.directed-edge */
interface DirectedEdge {
  readonly tail: number;
  readonly head: number;
}

/** @hime5 effect-three.math.grow-hull.entry */
interface Entry {
  readonly at: number;
  readonly edges: number;
}

/** @hime5 effect-three.math.grow-hull.face-pick */
interface FacePick {
  readonly candidates: Iterable<WorkingFace>;
  readonly stopAt: number;
}

const edgesOf = ({ corners: [first, second, third] }: WorkingFace): readonly DirectedEdge[] => [
  { tail: third, head: first },
  { tail: first, head: second },
  { tail: second, head: third },
];

class GrowingHull {
  readonly #points: readonly Vec3[];
  readonly #tolerance: number;
  readonly #faces = new Set<WorkingFace>();
  readonly #outside = new Map<WorkingFace, number[]>();
  readonly #faceOfEdge = new Map<string, WorkingFace>();
  readonly #orphans: number[] = [];

  public constructor(points: readonly Vec3[], tolerance: number, { faces, used }: FirstHull) {
    this.#points = points;
    this.#tolerance = tolerance;
    for (const corners of faces) {
      this.#addFace(corners);
    }
    const first = [...this.#faces];
    for (const index of points.keys()) {
      if (!used.includes(index)) {
        this.#assign(index, { candidates: first, stopAt: Number.POSITIVE_INFINITY });
      }
    }
  }

  #pointAt(index: number): Vec3 {
    return this.#points[index] ?? vec3();
  }

  #addFace(corners: CornerTriple): WorkingFace {
    const [first, second, third] = corners;
    const face = convexHullFace(this.#pointAt(first), this.#pointAt(second), this.#pointAt(third));
    const working = { face, corners };
    this.#faces.add(working);
    for (const { head, tail } of edgesOf(working)) {
      this.#faceOfEdge.set(`${tail}:${head}`, working);
    }
    return working;
  }

  #ownerOf(point: Vec3, { candidates, stopAt }: FacePick): Option.Option<WorkingFace> {
    let reached = this.#tolerance;
    let owner: Option.Option<WorkingFace> = Option.none();
    for (const working of candidates) {
      const distance = faceDistance(working.face, point);
      if (distance > reached) {
        reached = distance;
        owner = Option.some(working);
      }
      if (reached > stopAt) {
        break;
      }
    }
    return owner;
  }

  #assign(index: number, pick: FacePick): void {
    for (const working of Option.toArray(this.#ownerOf(this.#pointAt(index), pick))) {
      this.#outside.getOrInsertComputed(working, () => []).push(index);
    }
  }

  #eye(): Option.Option<Readonly<{ index: number; from: WorkingFace }>> {
    return EffArray.head([...this.#outside]).pipe(
      Option.map(([from, waiting]) => {
        let reached = 0;
        let index = waiting.length;
        for (const candidate of EffArray.reverse(waiting)) {
          const distance = faceDistance(from.face, this.#pointAt(candidate));
          if (distance > reached) {
            reached = distance;
            index = candidate;
          }
        }
        return { index, from };
      }),
    );
  }

  #horizon(eye: Vec3, working: WorkingFace, entered: Entry): readonly DirectedEdge[] {
    this.#orphans.push(...EffArray.reverse(this.#outside.get(working) ?? []));
    this.#outside.delete(working);
    this.#faces.delete(working);
    const edges = edgesOf(working);
    const from = edges.length - entered.edges;
    return EffArray.flatMap((turn: number) =>
      EffArray.flatMap((edge: DirectedEdge) => this.#cross(eye, edge))(
        pipe(edges, EffArray.drop((entered.at + turn) % edges.length), EffArray.take(STEP)),
      ),
    )(EffArray.range(from, edges.length - STEP));
  }

  #cross(eye: Vec3, edge: DirectedEdge): readonly DirectedEdge[] {
    const beyond = this.#faceOfEdge.get(`${edge.head}:${edge.tail}`);
    if (Predicate.isUndefined(beyond) || !this.#faces.has(beyond)) {
      return [];
    }
    if (faceDistance(beyond.face, eye) <= this.#tolerance) {
      return [edge];
    }
    const at = EffArray.findFirstIndex(edgesOf(beyond), ({ tail }) => tail === edge.head);
    return this.#horizon(eye, beyond, {
      at: Option.getOrElse(at, () => NOTHING),
      edges: PAIR_SIZE,
    });
  }

  #addVertex(eye: number, from: WorkingFace): void {
    this.#orphans.length = NOTHING;
    const entry = { at: 0, edges: TRIANGLE_CORNERS };
    const horizon = this.#horizon(this.#pointAt(eye), from, entry);
    const candidates = EffArray.map(({ head, tail }: DirectedEdge) =>
      this.#addFace([eye, tail, head]),
    )(horizon);
    const stopAt = CLEAR_MARGIN * this.#tolerance;
    for (const index of this.#orphans) {
      if (index !== eye) {
        this.#assign(index, { candidates, stopAt });
      }
    }
  }

  public grow(): readonly HullFace[] {
    let next = this.#eye();
    while (Option.isSome(next)) {
      this.#addVertex(next.value.index, next.value.from);
      next = this.#eye();
    }
    return EffArray.map(({ face }: WorkingFace) => face)([...this.#faces]);
  }
}

export const growHull = (
  points: readonly Vec3[],
  tolerance: number,
  first: FirstHull,
): readonly HullFace[] => new GrowingHull(points, tolerance, first).grow();

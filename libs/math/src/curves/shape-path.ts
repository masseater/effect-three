import {
  MIDPOINT,
  NOTHING,
  PAIR_SIZE,
  TRIANGLE_CORNERS,
  WHOLE,
  Y_OFFSET,
} from "@effect-three/numbers";
import { Array as EffArray, Option, Order, Predicate, pipe } from "effect";

import {
  box2Center,
  box2ContainsBox,
  box2FromPoints,
  color,
  createColor,
  vec2,
} from "#/math/index.ts";
import type { Vec2 } from "#/types.ts";

import type { Path } from "./path.ts";
import { PathBase, createPath } from "./path.ts";
import type { Shape } from "./shape.ts";
import { shapeFromCurves } from "./shape.ts";
import { shapeArea } from "./shapes.ts";

/** @hime5 effect-three.curves.shape-path.fill-rule */
type FillRule = "nonzero" | "evenodd";

/** @hime5 effect-three.curves.shape-path.handle */
export interface ShapePath {
  readonly color: ReturnType<typeof createColor>;
  readonly subPaths: readonly Path[];
  readonly currentPath: Option.Option<Path>;
  readonly moveTo: (point: Vec2) => ShapePath;
  readonly lineTo: (point: Vec2) => ShapePath;
  readonly quadraticCurveTo: (control: Vec2, end: Vec2) => ShapePath;
  readonly bezierCurveTo: (first: Vec2, second: Vec2, end: Vec2) => ShapePath;
  readonly splineThru: (points: readonly Vec2[]) => ShapePath;
  readonly toShapes: (fillRule?: FillRule) => readonly Shape[];
}

/** @hime5 effect-three.curves.shape-path.outline */
interface Outline {
  readonly path: Path;
  readonly points: readonly Vec2[];
  readonly box: ReturnType<typeof box2FromPoints>;
  readonly inside: Vec2;
  readonly size: number;
  readonly winding: number;
}

/** @hime5 effect-three.curves.shape-path.nested */
interface NestedOutline extends Outline {
  readonly container: Option.Option<NestedOutline>;
  readonly excluded: boolean;
  readonly isHole: boolean;
}

const crossingsAt = (polygon: readonly Vec2[], height: number): readonly number[] => {
  const crossings: number[] = [];
  for (const [index, from] of polygon.entries()) {
    const to = polygon[(index + Y_OFFSET) % polygon.length] ?? from;
    if (from.y > height !== to.y > height) {
      crossings.push(from.x + ((height - from.y) * (to.x - from.x)) / (to.y - from.y));
    }
  }
  return crossings;
};

const isInsidePolygon = (point: Vec2, polygon: readonly Vec2[]): boolean => {
  let inside = false;
  for (const crossing of crossingsAt(polygon, point.y)) {
    inside = inside !== point.x < crossing;
  }
  return inside;
};

const interiorPoint = (polygon: readonly Vec2[], box: Outline["box"]): Vec2 => {
  const center = box2Center(box);
  if (isInsidePolygon(center, polygon)) {
    return center;
  }
  const [first, second] = EffArray.sortBy<readonly number[]>(Order.Number)(
    crossingsAt(polygon, center.y),
  );
  if (Predicate.isNotUndefined(first) && Predicate.isNotUndefined(second)) {
    return vec2((first + second) * MIDPOINT, center.y);
  }
  return center;
};

const outlineOf = (path: Path): Option.Option<Outline> => {
  const points = path.getPoints();
  const area = shapeArea(points);
  if (points.length < TRIANGLE_CORNERS || area === NOTHING) {
    return Option.none();
  }
  const box = box2FromPoints(points);
  return Option.some({
    path,
    points,
    box,
    inside: interiorPoint(points, box),
    size: Math.abs(area),
    winding: Math.sign(area),
  });
};

const isFilled = (winding: number, fillRule: FillRule): boolean => {
  if (fillRule === "nonzero") {
    return winding !== NOTHING;
  }
  return winding % PAIR_SIZE !== NOTHING;
};

const innermostContainer = (
  outline: Outline,
  larger: readonly NestedOutline[],
): Option.Option<NestedOutline> =>
  pipe(
    larger,
    EffArray.findLast(
      (candidate) =>
        box2ContainsBox(candidate.box, outline.box) &&
        isInsidePolygon(outline.inside, candidate.points),
    ),
  );

const visibleContainer = (found: NestedOutline): Option.Option<NestedOutline> => {
  if (found.excluded) {
    return found.container;
  }
  return Option.some(found);
};

const nestOutline = (
  outline: Outline,
  larger: readonly NestedOutline[],
  fillRule: FillRule,
): NestedOutline => {
  const found = innermostContainer(outline, larger);
  const outer = Option.match(found, { onNone: () => NOTHING, onSome: ({ winding }) => winding });
  const winding = outline.winding + outer;
  const container = pipe(found, Option.flatMap(visibleContainer));
  return {
    ...outline,
    winding,
    container,
    excluded: isFilled(winding, fillRule) === isFilled(outer, fillRule),
    isHole: pipe(
      container,
      Option.exists(({ isHole }) => !isHole),
    ),
  };
};

const nestOutlines = (
  outlines: readonly Outline[],
  fillRule: FillRule,
): readonly NestedOutline[] => {
  const nested: NestedOutline[] = [];
  for (const outline of outlines) {
    nested.push(nestOutline(outline, nested, fillRule));
  }
  return EffArray.filter<NestedOutline>(({ excluded }) => !excluded)(nested);
};

const isHoleOf = ({ container, isHole }: NestedOutline, { path }: Outline): boolean =>
  isHole && Option.exists(container, (outer) => outer.path === path);

const assembleShapes = (outlines: readonly NestedOutline[]): readonly Shape[] => {
  const shapes: Shape[] = [];
  for (const outline of outlines) {
    if (!outline.isHole) {
      const holes = EffArray.filter<NestedOutline>((inner) => isHoleOf(inner, outline))(outlines);
      shapes.push(
        shapeFromCurves(
          outline.path.curves,
          EffArray.map(({ path }: NestedOutline) => new PathBase(path.curves))(holes),
        ),
      );
    }
  }
  return shapes;
};

const LARGEST_FIRST = Order.flip(Order.mapInput(Order.Number, ({ size }: Outline) => size));

class ShapePathBase implements ShapePath {
  public readonly color = createColor(color(WHOLE, WHOLE, WHOLE));
  #subPaths: readonly Path[] = [];

  public get subPaths(): readonly Path[] {
    return this.#subPaths;
  }

  public get currentPath(): Option.Option<Path> {
    return EffArray.last(this.#subPaths);
  }

  public moveTo(point: Vec2): this {
    this.#subPaths = [...this.#subPaths, createPath([point])];
    return this;
  }

  public lineTo(point: Vec2): this {
    return this.#draw((path) => path.lineTo(point));
  }

  public quadraticCurveTo(control: Vec2, end: Vec2): this {
    return this.#draw((path) => path.quadraticCurveTo(control, end));
  }

  public bezierCurveTo(first: Vec2, second: Vec2, end: Vec2): this {
    return this.#draw((path) => path.bezierCurveTo(first, second, end));
  }

  public splineThru(points: readonly Vec2[]): this {
    return this.#draw((path) => path.splineThru(points));
  }

  public toShapes(fillRule: FillRule = "nonzero"): readonly Shape[] {
    const outlines: Outline[] = [];
    for (const path of this.#subPaths) {
      outlines.push(...Option.toArray(outlineOf(path)));
    }
    const ordered = EffArray.sortBy<readonly Outline[]>(LARGEST_FIRST)(outlines);
    return assembleShapes(nestOutlines(ordered, fillRule));
  }

  #draw(extend: (path: Path) => Path): this {
    for (const path of Option.toArray(this.currentPath)) {
      extend(path);
    }
    return this;
  }
}

export const createShapePath = (): ShapePath => new ShapePathBase();

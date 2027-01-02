import { MIDPOINT, NOTHING, STEP, TRIANGLE_CORNERS, VEC3_SIZE } from "@effect-three/numbers";
import { Array as EffArray, Option, Predicate, Record as EffRecord } from "effect";

import { toNonIndexed } from "#/geometry/attributes.ts";
import { bufferAttribute, bufferGeometry, withBounds } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry } from "#/types.ts";

/** @hime5 effect-three.geometry.tessellate.defaults */
const TESSELLATE = { maxEdgeLength: 0.1, maxIterations: 6 } as const;

/** @hime5 effect-three.geometry.tessellate.column-sizes */
const COLUMN_SIZES = { position: 3, normal: 3, color: 3, uv: 2, uv1: 2 } as const;

/** @hime5 effect-three.geometry.tessellate.vertex */
type VertexRow = readonly number[];

/** @hime5 effect-three.geometry.tessellate.cell */
type Cell = readonly [VertexRow, VertexRow, VertexRow];

/** @hime5 effect-three.geometry.tessellate.column */
interface VertexColumn {
  readonly name: string;
  readonly size: number;
  readonly offset: number;
  readonly attribute: BufferAttribute;
}

const columnsOf = (geometry: BufferGeometry): readonly VertexColumn[] => {
  const columns: VertexColumn[] = [];
  let offset = 0;
  for (const [name, size] of EffRecord.toEntries(COLUMN_SIZES)) {
    const attribute = geometry.attributes[name];
    if (Predicate.isNotUndefined(attribute)) {
      columns.push({ name, size, offset, attribute });
      offset += size;
    }
  }
  return columns;
};

const edgeSquare = (own: VertexRow, other: VertexRow): number => {
  let square = 0;
  for (let axis = 0; axis < VEC3_SIZE; axis += STEP) {
    const gap = (own[axis] ?? NOTHING) - (other[axis] ?? NOTHING);
    square += gap * gap;
  }
  return square;
};

const middleOf = (own: VertexRow, other: VertexRow): VertexRow =>
  EffArray.zipWith(own, other, (from, to) => from + (to - from) * MIDPOINT);

const cutFar = ([first, second, third]: Cell): readonly Cell[] => {
  const middle = middleOf(second, third);
  return [
    [first, second, middle],
    [middle, third, first],
  ];
};

const cutClosing = ([first, second, third]: Cell): readonly Cell[] => {
  const middle = middleOf(first, third);
  return [
    [first, second, middle],
    [middle, second, third],
  ];
};

const cutCell = ([first, second, third]: Cell): readonly Cell[] => {
  const closing = edgeSquare(first, third);
  const far = edgeSquare(second, third);
  const opening = edgeSquare(first, second);
  if (opening >= Math.max(far, closing)) {
    const middle = middleOf(first, second);
    return [
      [first, middle, third],
      [middle, second, third],
    ];
  }
  if (far >= Math.max(opening, closing)) {
    return cutFar([first, second, third]);
  }
  return cutClosing([first, second, third]);
};

const isSmall = ([first, second, third]: Cell, limit: number): boolean =>
  edgeSquare(first, second) <= limit &&
  edgeSquare(second, third) <= limit &&
  edgeSquare(first, third) <= limit;

const divide = (cell: Cell, limit: number, rounds: number): readonly VertexRow[] => {
  if (rounds <= NOTHING || isSmall(cell, limit)) {
    return cell;
  }
  return EffArray.flatMap((half: Cell) => divide(half, limit, rounds - STEP))(cutCell(cell));
};

const cellsOf = (columns: readonly VertexColumn[], count: number): readonly Cell[] => {
  const rowAt = (vertex: number): VertexRow =>
    EffArray.flatMap(({ attribute, size }: VertexColumn) => [
      ...attribute.array.subarray(vertex * size, vertex * size + size),
    ])(columns);
  return EffArray.makeBy(Math.floor(count / TRIANGLE_CORNERS), (triangle) => {
    const start = triangle * TRIANGLE_CORNERS;
    return [rowAt(start), rowAt(start + STEP), rowAt(start + STEP + STEP)];
  });
};

export const tessellateGeometry = (
  geometry: BufferGeometry,
  maxEdgeLength: number = TESSELLATE.maxEdgeLength,
  maxIterations: number = TESSELLATE.maxIterations,
): BufferGeometry => {
  const flat = toNonIndexed(geometry);
  const columns = columnsOf(flat);
  const count = EffRecord.get(flat.attributes, "position").pipe(
    Option.map((position) => position.count),
    Option.getOrElse(() => NOTHING),
  );
  if (count < TRIANGLE_CORNERS) {
    return flat;
  }
  const limit = maxEdgeLength * maxEdgeLength;
  const rows = EffArray.flatMap((cell: Cell) => divide(cell, limit, maxIterations))(
    cellsOf(columns, count),
  );
  const attributes = EffArray.map(({ name, offset, size }: VertexColumn) => {
    const values = EffArray.flatMap((row: VertexRow) => row.slice(offset, offset + size))(rows);
    return [name, bufferAttribute(new Float32Array(values), size)] as const;
  })(columns);
  return withBounds(bufferGeometry(EffRecord.fromEntries(attributes)));
};

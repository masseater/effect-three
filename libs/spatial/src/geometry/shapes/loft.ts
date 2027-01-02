import { vec3Add, vec3Distance, vec3Normalize, vec3ToArray } from "@effect-three/math/math";
import { NOTHING, STEP, VEC3_SIZE } from "@effect-three/numbers";
import { Array as EffArray, Option, Record as EffRecord, pipe } from "effect";

import { computeVertexNormals } from "#/geometry/attributes.ts";
import { bufferAttribute, bufferGeometry, readVec3, writeVec3 } from "#/geometry/mesh-helpers.ts";
import type { BufferGeometry, Vec3 } from "#/types.ts";

import { assembleSurface } from "./assemble.ts";
import { loftCap } from "./loft-cap.ts";
import { surfaceGridCorners } from "./surface-grid.ts";

/** @hime5 effect-three.geometry.loft.fewest-sections */
const FEWEST_SECTIONS = 2;

/** @hime5 effect-three.geometry.loft.options */
interface LoftOptions {
  readonly isClosed?: boolean;
  readonly hasStartCap?: boolean;
  readonly hasEndCap?: boolean;
}

/** @hime5 effect-three.geometry.loft.section */
type Section = readonly Vec3[];

const ratiosAlong = (steps: readonly number[]): readonly number[] => {
  const marks = [NOTHING];
  let total = 0;
  for (const step of steps) {
    total += step;
    marks.push(total);
  }
  return EffArray.map((mark: number, index) => {
    if (total > NOTHING) {
      return mark / total;
    }
    return index / steps.length;
  })(marks);
};

const rowGap = (own: Section, previous: Section): number => {
  let distance = 0;
  for (const [index, point] of own.entries()) {
    distance += vec3Distance(point, previous[index] ?? point);
  }
  return distance / own.length;
};

const gapsBetween = <Item>(
  items: readonly Item[],
  gap: (own: Item, previous: Item) => number,
): readonly number[] => EffArray.zipWith(items.slice(STEP), items, gap);

const closeRow =
  (isClosed: boolean) =>
  (section: Section): Section => {
    if (isClosed) {
      return [...section, ...section.slice(NOTHING, STEP)];
    }
    return section;
  };

const loftWalls = (sections: readonly Section[], isClosed: boolean): ReturnType<typeof loftCap> => {
  const rows = EffArray.map(closeRow(isClosed))(sections);
  const across = ratiosAlong(gapsBetween(sections, rowGap));
  const uvs = EffArray.flatMap((row: Section, index) =>
    EffArray.flatMap((ratio: number) => [across[index] ?? NOTHING, ratio])(
      ratiosAlong(gapsBetween(row, vec3Distance)),
    ),
  )(rows);
  const [firstRow = []] = rows;
  return {
    points: rows.flat(),
    uvs,
    indices: surfaceGridCorners(rows.length - STEP, firstRow.length - STEP),
  };
};

const addCap = (
  mesh: ReturnType<typeof loftCap>,
  section: Section = [],
  neighbor: Section = [],
): ReturnType<typeof loftCap> => {
  const cap = loftCap(section, neighbor);
  const offset = mesh.points.length;
  return {
    points: [...mesh.points, ...cap.points],
    uvs: [...mesh.uvs, ...cap.uvs],
    indices: [...mesh.indices, ...EffArray.map((corner: number) => corner + offset)(cap.indices)],
  };
};

const capEnds = (
  mesh: ReturnType<typeof loftCap>,
  sections: readonly Section[],
  { hasEndCap = false, hasStartCap = false }: LoftOptions,
): ReturnType<typeof loftCap> => {
  let capped = mesh;
  if (hasStartCap) {
    const [first, second] = sections;
    capped = addCap(capped, first, second);
  }
  if (hasEndCap) {
    const [last, previous] = EffArray.reverse(sections);
    capped = addCap(capped, last, previous);
  }
  return capped;
};

const closeSeam = (geometry: BufferGeometry, rows: number, stride: number): BufferGeometry =>
  EffRecord.get(geometry.attributes, "normal").pipe(
    Option.map(({ array }) => {
      const normals = new Float32Array(array);
      for (let row = 0; row < rows; row += STEP) {
        const first = row * stride;
        const last = first + stride - STEP;
        const shared = vec3Normalize(vec3Add(readVec3(normals, first), readVec3(normals, last)));
        writeVec3(normals, first, shared);
        writeVec3(normals, last, shared);
      }
      const normal = bufferAttribute(normals, VEC3_SIZE);
      return { ...geometry, attributes: { ...geometry.attributes, normal } };
    }),
    Option.getOrElse(() => geometry),
  );

const meshGeometry = ({ indices, points, uvs }: ReturnType<typeof loftCap>): BufferGeometry =>
  computeVertexNormals(
    assembleSurface({ places: EffArray.flatMap(vec3ToArray)(points), uvs, corners: indices }),
  );

export const loftGeometry = (
  sections: readonly Section[],
  options: LoftOptions = {},
): BufferGeometry => {
  const { isClosed = true } = options;
  const [firstSection = []] = sections;
  const isEven = pipe(
    sections,
    EffArray.every(({ length }) => length === firstSection.length),
  );
  if (sections.length < FEWEST_SECTIONS || !isEven) {
    return bufferGeometry({});
  }
  const geometry = meshGeometry(capEnds(loftWalls(sections, isClosed), sections, options));
  if (!isClosed) {
    return geometry;
  }
  return closeSeam(geometry, sections.length, firstSection.length + STEP);
};

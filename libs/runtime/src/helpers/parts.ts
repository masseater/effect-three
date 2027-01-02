import { THREE } from "@effect-three/core/numbers";
import { createColor } from "@effect-three/math/math";
import type { vec3 } from "@effect-three/math/math";
import type { createPointLight } from "@effect-three/shading/lights";
import { lineBasicMaterial } from "@effect-three/shading/materials";
import { createBufferGeometryHandle } from "@effect-three/spatial/geometry";
import type { createLine, createObject3D } from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Predicate } from "effect";

export type HelperColor = NonNullable<Parameters<typeof createColor>[0]>;

export type Point = ReturnType<typeof vec3>;

export type NodeHandle = ReturnType<typeof createObject3D>;

export type LineHandle = ReturnType<typeof createLine>;

export type HelperGeometry = ReturnType<typeof createBufferGeometryHandle>;

type MaterialOptions = NonNullable<Parameters<typeof lineBasicMaterial>[0]>;

export type HelperMaterial = ReturnType<typeof lineBasicMaterial>;

export type WatchedLight = ReturnType<typeof createPointLight>;

type Tint = ReturnType<ReturnType<typeof createColor>["toImmutable"]>;

export const tintOf = (color: HelperColor): Tint => createColor(color).toImmutable();

export const pointRows = (points: readonly Point[]): Float32Array =>
  Float32Array.from(EffArray.flatMap(({ x: px, y: py, zz }: Point) => [px, py, zz])(points));

export const colorRows = (colors: readonly Tint[]): Float32Array =>
  Float32Array.from(EffArray.flatMap(({ red, green, blue }: Tint) => [red, green, blue])(colors));

const rowsAttribute = (array: Float32Array): Parameters<HelperGeometry["setAttribute"]>[1] => ({
  array,
  itemSize: THREE,
  normalized: false,
  usage: "static-draw",
});

export const helperGeometry = (points: readonly Point[]): HelperGeometry =>
  createBufferGeometryHandle({ attributes: { position: rowsAttribute(pointRows(points)) } });

export const paintGeometry = (geometry: HelperGeometry, colors: readonly Tint[]): void => {
  geometry.setAttribute("color", rowsAttribute(colorRows(colors)));
};

export const writeRows = (
  geometry: Readonly<Pick<HelperGeometry, "getAttribute">>,
  name: "color" | "position",
  rows: Float32Array,
): void => {
  const attribute = geometry.getAttribute(name);
  if (Option.isSome(attribute)) {
    attribute.value.array.set(rows);
    Object.assign(attribute.value, { needsUpdate: true });
  }
};

export const plainLine = (options: MaterialOptions): HelperMaterial =>
  lineBasicMaterial({ ...options, toneMapped: false });

export const chosenTint = (
  color: HelperColor | undefined,
  light: Readonly<{ color: Tint }>,
): Tint => {
  if (Predicate.isUndefined(color)) {
    return tintOf(light.color);
  }
  return tintOf(color);
};

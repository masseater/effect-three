import { VEC2_SIZE, VEC3_SIZE, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { bufferAttribute, bufferGeometry, withBounds } from "#/geometry/mesh-helpers.ts";
import type { BufferAttribute, BufferGeometry } from "#/types.ts";

/** @hime5 effect-three.geometry.assemble.surface */
interface SurfaceNumbers {
  readonly places: ArrayLike<number>;
  readonly normals?: ArrayLike<number>;
  readonly uvs?: ArrayLike<number>;
  readonly corners?: ArrayLike<number>;
}

const optionalAttribute = (
  name: string,
  numbers: ArrayLike<number> | undefined,
  itemSize: number,
): Readonly<Record<string, BufferAttribute>> => {
  if (Predicate.isUndefined(numbers)) {
    return {};
  }
  return { [name]: bufferAttribute(new Float32Array(numbers), itemSize) };
};

export const assembleSurface = ({
  corners,
  normals,
  places,
  uvs,
}: SurfaceNumbers): BufferGeometry => {
  const index = Option.fromUndefinedOr(corners).pipe(
    Option.map((numbers) => bufferAttribute(new Uint32Array(numbers), WHOLE)),
  );
  const attributes = {
    ...optionalAttribute("position", places, VEC3_SIZE),
    ...optionalAttribute("normal", normals, VEC3_SIZE),
    ...optionalAttribute("uv", uvs, VEC2_SIZE),
  };
  return withBounds(bufferGeometry(attributes, { index }));
};

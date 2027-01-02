import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Number as EffNumber, Option, Predicate } from "effect";

export const resolveHeadlessQuadBounds = (
  dims: Readonly<{ width: number; height: number }>,
  viewport: Option.Option<Readonly<{ x: number; y: number; width: number; height: number }>>,
): Readonly<{
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  vpW: number;
  vpH: number;
}> => {
  if (Option.isSome(viewport)) {
    const vp = viewport.value;
    const minX = EffNumber.clamp(Math.floor(vp.x), { minimum: 0, maximum: dims.width });
    const minY = EffNumber.clamp(Math.floor(vp.y), { minimum: 0, maximum: dims.height });
    const maxX = EffNumber.clamp(Math.ceil(vp.x + vp.width), {
      minimum: minX,
      maximum: dims.width,
    });
    const maxY = EffNumber.clamp(Math.ceil(vp.y + vp.height), {
      minimum: minY,
      maximum: dims.height,
    });
    return {
      minX,
      minY,
      maxX,
      maxY,
      vpW: Math.max(WHOLE, vp.width),
      vpH: Math.max(WHOLE, vp.height),
    };
  }
  return {
    minX: 0,
    minY: 0,
    maxX: dims.width,
    maxY: dims.height,
    vpW: dims.width,
    vpH: dims.height,
  };
};

export const sampleHeadlessTexSize = (
  tex: Readonly<{ width: number; height: number }> | undefined,
): readonly number[] => {
  if (Predicate.isUndefined(tex)) {
    return [WHOLE, WHOLE];
  }
  return [tex.width, tex.height];
};

export const compareSampledDepth = (refVal: number, stored: number): readonly number[] => {
  if (refVal <= stored) {
    return [WHOLE];
  }
  return [NOTHING];
};

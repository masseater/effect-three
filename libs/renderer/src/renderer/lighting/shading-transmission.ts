import {
  COLOR_CHANNELS,
  CUBE_FACES,
  MIDPOINT,
  NOTHING,
  TWICE,
  VEC2_SIZE,
  VEC3_SIZE,
  WHOLE,
} from "@effect-three/numbers";
import {
  tslCameraPosition,
  tslCeil,
  tslExp,
  tslExpr,
  tslFloat,
  tslFloor,
  tslFract,
  tslInt,
  tslLog,
  tslLog2,
  tslMix,
  tslRefract,
  tslSelect,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";

import {
  behindSize,
  local,
  modelScale,
  outAlpha,
  sampleBehind,
  surfaceInput,
  surfaceValue,
} from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import { shadedNormal, worldPosition } from "./shading-surface.ts";
import type { ShadingBodySpec } from "./shading-surface.ts";

/** @hime5 effect-three.renderer.shading-transmission.dispersion-step */
const DISPERSION_STEP = 0.025;

/** @hime5 effect-three.renderer.shading-transmission.spline */
const SPLINE = { four: 4 } as const;

/** @hime5 effect-three.renderer.shading-transmission.weights */
interface SplineWeights {
  readonly near: SurfaceNode;
  readonly far: SurfaceNode;
  readonly before: SurfaceNode;
  readonly after: SurfaceNode;
}

const splineWeights = (part: SurfaceNode): SplineWeights => {
  const square = local(part.mul(part));
  const cube = local(square.mul(part));
  const first = part.oneMinus().mul(part.oneMinus()).mul(part.oneMinus()).div(CUBE_FACES);
  const second = local(
    cube.mul(VEC3_SIZE).sub(square.mul(CUBE_FACES)).add(SPLINE.four).div(CUBE_FACES),
  );
  const third = square
    .mul(VEC3_SIZE)
    .add(part.mul(VEC3_SIZE))
    .sub(cube.mul(VEC3_SIZE))
    .add(WHOLE)
    .div(CUBE_FACES);
  const fourth = local(cube.div(CUBE_FACES));
  const near = local(first.add(second));
  const far = local(third.add(fourth));
  return {
    near,
    far,
    before: local(second.div(near).sub(WHOLE)),
    after: local(fourth.div(far).add(WHOLE)),
  };
};

/** @hime5 effect-three.renderer.shading-transmission.level */
interface SampledLevel {
  readonly size: SurfaceNode;
  readonly level: SurfaceNode;
}

const splineSample = (
  material: ShadingBodySpec["material"],
  place: SurfaceNode,
  { size, level }: SampledLevel,
): SurfaceNode => {
  const scaled = local(place.mul(size).add(MIDPOINT));
  const whole = local(tslFloor(scaled));
  const part = local(tslFract(scaled));
  const { near, far, before, after } = splineWeights(part);
  const low = local(whole.add(before).sub(MIDPOINT).div(size));
  const high = local(whole.add(after).sub(MIDPOINT).div(size));
  const read = (across: SurfaceNode, up: SurfaceNode): SurfaceNode =>
    sampleBehind(material, tslExpr(tslVec2(across, up)), level);
  const row = (up: SurfaceNode): SurfaceNode =>
    read(low.x, up).mul(near.x).add(read(high.x, up).mul(far.x));
  const upper = row(high.y).mul(far.y);
  return local(row(low.y).mul(near.y).add(upper));
};

const blurredBehind = (
  material: ShadingBodySpec["material"],
  place: SurfaceNode,
  lod: SurfaceNode,
): SurfaceNode => {
  const sizeAt = (level: SurfaceNode): SurfaceNode => {
    const whole = tslExpr(tslInt(level));
    return local(behindSize(material, whole));
  };
  const near = { size: sizeAt(lod), level: local(tslFloor(lod)) };
  const far = { size: sizeAt(lod.add(WHOLE)), level: local(tslCeil(lod)) };
  const sharp = splineSample(material, place, near);
  const soft = splineSample(material, place, far);
  return tslMix(sharp, soft, tslFract(lod));
};

/** @hime5 effect-three.renderer.shading-transmission.volume */
interface Volume {
  readonly material: ShadingBodySpec["material"];
  readonly normal: SurfaceNode;
  readonly view: SurfaceNode;
  readonly rough: SurfaceNode;
  readonly thickness: SurfaceNode;
  readonly tint: SurfaceNode;
  readonly distance: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-transmission.refracted */
interface Refracted {
  readonly light: SurfaceNode;
  readonly kept: SurfaceNode;
}

const screenPlace = (point: SurfaceNode): SurfaceNode => {
  const seen = surfaceInput("view").mul(tslVec4(point, WHOLE));
  const clip = local(surfaceInput("projection").mul(seen));
  const half = local(clip.xy.div(clip.ww).add(WHOLE).div(TWICE));
  return local(tslVec2(half.x, half.y.oneMinus()));
};

const keptLight = ({ tint, distance }: Volume, travelled: SurfaceNode): SurfaceNode => {
  const coefficient = tslLog(tint).negate().div(distance);
  const faded = tslExp(coefficient.negate().mul(travelled));
  return local(tslSelect(distance.equal(NOTHING), tslVec3(WHOLE), faded));
};

const refract = (volume: Volume, ior: SurfaceNode): Refracted => {
  const { material, normal, view, rough, thickness } = volume;
  const bent = tslRefract(view.negate(), normal, ior.reciprocal()).normalize();
  const ray = local(bent.mul(modelScale().mul(thickness)));
  const spread = ior.mul(TWICE).sub(VEC2_SIZE).clamp(NOTHING, WHOLE);
  const lod = local(tslLog2(surfaceInput("resolution").x).mul(rough.mul(spread)));
  const place = screenPlace(worldPosition().add(ray));
  return {
    light: local(blurredBehind(material, place, lod)),
    kept: keptLight(volume, ray.length()),
  };
};

const disperse = (volume: Volume, ior: SurfaceNode): Refracted => {
  const amount = surfaceValue(volume.material, "dispersion").mul(DISPERSION_STEP);
  const spread = local(ior.sub(WHOLE).mul(amount));
  const red = refract(volume, local(ior.sub(spread)));
  const green = refract(volume, ior);
  const blue = refract(volume, local(ior.add(spread)));
  const alpha = red.light.ww.add(green.light.ww).add(blue.light.ww).div(COLOR_CHANNELS);
  return {
    light: local(tslVec4(red.light.x, green.light.y, blue.light.zz, alpha)),
    kept: local(tslVec3(red.kept.x, green.kept.y, blue.kept.zz)),
  };
};

/** @hime5 effect-three.renderer.shading-transmission.seen */
export interface SeenThrough {
  readonly color: SurfaceNode;
  readonly amount: SurfaceNode;
}

const openVolume = ({ material }: ShadingBodySpec, rough: SurfaceNode): Volume => ({
  material,
  rough,
  normal: shadedNormal(),
  view: local(tslCameraPosition().sub(worldPosition()).normalize()),
  thickness: local(surfaceValue(material, "thickness")),
  tint: local(surfaceValue(material, "attenuationColor")),
  distance: local(surfaceValue(material, "attenuationDistance")),
});

export const seeThrough = (
  spec: ShadingBodySpec,
  layer: Readonly<{ rough: SurfaceNode; diffuse: SurfaceNode; reflected: SurfaceNode }>,
): SeenThrough => {
  const volume = openVolume(spec, layer.rough);
  const ior = local(surfaceValue(spec.material, "ior"));
  const bend = { true: disperse, false: refract }[`${spec.features.dispersion}`];
  const { light, kept } = bend(volume, ior);
  const passed = local(layer.diffuse.mul(kept));
  const mean = passed.x.add(passed.y).add(passed.zz).div(COLOR_CHANNELS);
  const alpha = light.ww.oneMinus().mul(mean).oneMinus();
  const amount = local(surfaceValue(spec.material, "transmission"));
  outAlpha().mulAssign(tslMix(tslFloat(WHOLE), alpha, amount));
  return { color: local(layer.reflected.oneMinus().mul(passed).mul(light.xyz)), amount };
};

import { MIDPOINT, NOTHING, QUARTER_SHARE, TWICE, VEC2_SIZE, WHOLE } from "@effect-three/numbers";
import {
  textureLevelNode,
  tslDFdx,
  tslDFdy,
  tslExpr,
  tslFloat,
  tslIf,
  tslMix,
  tslSaturate,
  tslSelect,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";

import { local, namedNode, surfaceInput } from "#/renderer/surface-nodes/index.ts";
import type { NodeInput, SurfaceNode } from "#/renderer/surface-nodes/index.ts";

/** @hime5 effect-three.renderer.shading-functions.inv-pi */
export const INV_PI = WHOLE / Math.PI;

/** @hime5 effect-three.renderer.shading-functions.min-roughness */
export const MIN_ROUGHNESS = 0.045;

/** @hime5 effect-three.renderer.shading-functions.tiny */
const TINY = { visibility: 1e-6, powBase: 1e-8, distance: 1e-4, decay: 0.01, edge: 2e-4 } as const;

/** @hime5 effect-three.renderer.shading-functions.light-type */
const LIGHT_TYPE = { local: 1.5, spot: 2.5 } as const;

/** @hime5 effect-three.renderer.shading-functions.schlick */
const SCHLICK = { slope: -5.55473, offset: -6.98316 } as const;

/** @hime5 effect-three.renderer.shading-functions.scatter-average */
const SCATTER_AVERAGE = 0.047619;

/** @hime5 effect-three.renderer.shading-functions.occlusion-fit */
const OCCLUSION_FIT = {
  cubic: { slope: 2.0404, offset: -0.3324 },
  square: { slope: -4.7951, offset: 0.6417 },
  linear: { slope: 2.7552, offset: 0.6903 },
  roughness: 16,
} as const;

/** @hime5 effect-three.renderer.shading-functions.smoothstep-fit */
const SMOOTHSTEP_FIT = { offset: 3, slope: 2 } as const;

export const saturatedDot = (left: NodeInput, right: NodeInput): SurfaceNode =>
  tslSaturate(tslVec3(left).dot(right));

export const isLocalLight = (posType: SurfaceNode): SurfaceNode =>
  posType.ww.greaterThanEqual(LIGHT_TYPE.local);

export const isSpotLight = (posType: SurfaceNode): SurfaceNode =>
  posType.ww.greaterThanEqual(LIGHT_TYPE.spot);

/** @hime5 effect-three.renderer.shading-functions.light-path */
interface LightPath {
  readonly direction: SurfaceNode;
  readonly distance: SurfaceNode;
}

export const lightPath = (posType: SurfaceNode): LightPath => {
  const delta = local(posType.xyz.sub(namedNode("vec3", "vWorldPos")));
  const distance = local(delta.length().max(TINY.distance));
  const direction = tslSelect(
    isLocalLight(posType),
    delta.div(distance),
    posType.xyz.normalize(),
  ).toVar("lightDir");
  return { direction, distance };
};

/** @hime5 effect-three.renderer.shading-functions.light-record */
export interface LightRecord {
  readonly posType: SurfaceNode;
  readonly colorInt: SurfaceNode;
  readonly dirDecay: SurfaceNode;
  readonly spotParams: SurfaceNode;
}

const fadeByRange = (atten: SurfaceNode, light: LightRecord, distance: SurfaceNode): void => {
  tslIf(light.colorInt.ww.greaterThan(NOTHING), () => {
    const ratio = local(distance.div(light.colorInt.ww));
    const fade = local(tslSaturate(ratio.mul(ratio).mul(ratio).mul(ratio).oneMinus()));
    atten.mulAssign(fade.mul(fade));
  });
};

const fadeByCone = (atten: SurfaceNode, light: LightRecord, direction: SurfaceNode): void => {
  tslIf(isSpotLight(light.posType), () => {
    const inner = light.spotParams.x;
    const span = light.spotParams.y.sub(inner).max(TINY.visibility);
    const cosAngle = direction.dot(light.dirDecay.xyz.normalize());
    const ramp = local(tslSaturate(cosAngle.sub(inner).div(span)));
    const smooth = tslFloat(SMOOTHSTEP_FIT.offset).sub(ramp.mul(SMOOTHSTEP_FIT.slope));
    atten.mulAssign(ramp.mul(ramp).mul(smooth));
  });
};

export const lightAttenuation = (light: LightRecord, path: LightPath): SurfaceNode => {
  const atten = tslFloat(WHOLE).toVar("atten");
  tslIf(isLocalLight(light.posType), () => {
    atten.assign(path.distance.pow(light.dirDecay.ww).max(TINY.decay).reciprocal());
    fadeByRange(atten, light, path.distance);
    fadeByCone(atten, light, path.direction);
  });
  return atten;
};

export const schlick = (f0: SurfaceNode, f90: NodeInput, dotVh: SurfaceNode): SurfaceNode => {
  const curve = dotVh.mul(SCHLICK.slope).add(SCHLICK.offset).mul(dotVh);
  const fresnel = local(curve.exp2());
  return f0.mul(fresnel.oneMinus()).add(fresnel.mul(f90));
};

/** @hime5 effect-three.renderer.shading-functions.phong-spec */
interface BlinnPhongSpec {
  readonly lightDir: SurfaceNode;
  readonly viewDir: SurfaceNode;
  readonly normal: SurfaceNode;
  readonly specular: SurfaceNode;
  readonly shininess: SurfaceNode;
}

export const blinnPhong = (spec: BlinnPhongSpec): SurfaceNode => {
  const halfDir = local(spec.lightDir.add(spec.viewDir).normalize());
  const dotNh = saturatedDot(spec.normal, halfDir).max(TINY.powBase);
  const dotVh = local(saturatedDot(spec.viewDir, halfDir));
  const scale = spec.shininess.mul(MIDPOINT).add(WHOLE).mul(INV_PI);
  const spread = scale.mul(dotNh.pow(spec.shininess));
  return schlick(spec.specular, WHOLE, dotVh).mul(spread.mul(QUARTER_SHARE));
};

export const ggxAlpha = (rough: SurfaceNode): SurfaceNode => {
  const bounded = local(rough.max(MIN_ROUGHNESS));
  return local(bounded.mul(bounded));
};

/** @hime5 effect-three.renderer.shading-functions.lobe-dots */
interface LobeDots {
  readonly dotNl: SurfaceNode;
  readonly dotNv: SurfaceNode;
  readonly dotNh: SurfaceNode;
}

const smithTerm = (a2: SurfaceNode, outer: SurfaceNode, inner: SurfaceNode): SurfaceNode => {
  const slope = a2.add(a2.oneMinus().mul(inner).mul(inner));
  return outer.mul(slope.sqrt());
};

export const halfOverVisibility = (left: SurfaceNode, right: SurfaceNode): SurfaceNode =>
  tslFloat(MIDPOINT).div(left.add(right).max(TINY.visibility));

const ggxSpread = (a2: SurfaceNode, dotNh: SurfaceNode): SurfaceNode => {
  const denom = local(dotNh.mul(dotNh).mul(a2.oneMinus()).oneMinus());
  return a2.div(denom.mul(denom)).mul(INV_PI);
};

export const ggxLobe = (rough: SurfaceNode, dots: LobeDots): SurfaceNode => {
  const alpha = ggxAlpha(rough);
  const a2 = local(alpha.mul(alpha));
  const dotNl = local(dots.dotNl);
  const dotNv = local(dots.dotNv);
  const shadowed = smithTerm(a2, dotNl, dotNv);
  const masked = smithTerm(a2, dotNv, dotNl);
  const spread = ggxSpread(a2, local(dots.dotNh));
  return local(halfOverVisibility(shadowed, masked).mul(spread));
};

export const dfgLookup = (rough: SurfaceNode, dotNv: SurfaceNode): SurfaceNode => {
  const coord = tslVec2(rough, dotNv);
  const sampled = textureLevelNode("uDfgLut", coord, tslFloat(NOTHING));
  return local(tslExpr(sampled).xy);
};

export const envMultiScatter = (
  specular: SurfaceNode,
  f90: NodeInput,
  dfg: SurfaceNode,
): SurfaceNode => {
  const single = local(specular.mul(dfg.x).add(dfg.y.mul(f90)));
  const missing = local(dfg.x.add(dfg.y).oneMinus());
  const average = local(specular.add(specular.oneMinus().mul(SCATTER_AVERAGE)));
  const multi = single.mul(average).div(missing.mul(average).oneMinus());
  return local(single.add(multi.mul(missing)));
};

const fitLine = (
  albedo: SurfaceNode,
  line: Readonly<{ slope: number; offset: number }>,
): SurfaceNode => albedo.mul(line.slope).add(line.offset);

export const multiBounceOcclusion = (visibility: SurfaceNode, albedo: SurfaceNode): SurfaceNode =>
  fitLine(albedo, OCCLUSION_FIT.cubic)
    .mul(visibility)
    .add(fitLine(albedo, OCCLUSION_FIT.square))
    .mul(visibility)
    .add(fitLine(albedo, OCCLUSION_FIT.linear))
    .mul(visibility)
    .max(tslVec3(visibility));

export const specularOcclusion = (
  dotNv: SurfaceNode,
  ao: SurfaceNode,
  rough: SurfaceNode,
): SurfaceNode => {
  const exponent = rough.mul(OCCLUSION_FIT.roughness).add(WHOLE).negate().exp2();
  const reach = dotNv.add(ao).max(TINY.powBase).pow(exponent);
  return tslSaturate(ao.sub(reach.oneMinus()));
};

/** @hime5 effect-three.renderer.shading-functions.lookup */
export interface RadianceLookup {
  readonly direction: SurfaceNode;
  readonly normal: SurfaceNode;
  readonly rough: SurfaceNode;
}

const bentLookup = (lookup: RadianceLookup, alpha: SurfaceNode): SurfaceNode =>
  local(tslMix(lookup.direction, lookup.normal, alpha.mul(alpha)).normalize());

const hypotenuse = (side: SurfaceNode, width2: SurfaceNode): SurfaceNode =>
  side.mul(side).add(width2).sqrt();

export const hemiRadiance = (
  lookup: RadianceLookup,
  { up, sky, ground }: Readonly<Record<"up" | "sky" | "ground", SurfaceNode>>,
): SurfaceNode => {
  const alpha = local(lookup.rough.mul(lookup.rough));
  const lobe = local(alpha.mul(TWICE).div(alpha.add(WHOLE)));
  const dotRl = local(bentLookup(lookup, alpha).dot(up));
  const halfWidth = local(tslVec2(tslDFdx(dotRl), tslDFdy(dotRl)).length().mul(MIDPOINT));
  const width2 = local(lobe.mul(lobe).mul(dotRl.mul(dotRl).oneMinus()));
  const upper = hypotenuse(local(dotRl.add(halfWidth)), width2);
  const lower = hypotenuse(local(dotRl.sub(halfWidth)), width2);
  const weight = tslSaturate(dotRl.div(upper.add(lower).max(TINY.edge)).add(MIDPOINT));
  const blended = tslMix(ground, sky, weight);
  return local(blended.mul(INV_PI));
};

export const envRadiance = (lookup: RadianceLookup): SurfaceNode => {
  const rough = local(lookup.rough);
  const environment = surfaceInput("environment");
  const direction = bentLookup(lookup, local(rough.mul(rough)));
  const turned = tslVec3(surfaceInput("envRotation").mul(tslVec4(direction, NOTHING)).xyz);
  const lod = tslFloat(environment.y.mul(rough).mul(tslFloat(VEC2_SIZE).sub(rough)));
  const sampled = tslExpr(textureLevelNode("uEnvMap", turned, lod));
  return local(sampled.xyz.mul(environment.x));
};

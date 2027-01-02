import { MIDPOINT, NOTHING, TWICE, VEC2_SIZE, VEC4_SIZE, WHOLE } from "@effect-three/numbers";
import {
  tslFloat,
  tslIf,
  tslMat3,
  tslMix,
  tslSaturate,
  tslSelect,
  tslSmoothstep,
  tslVec3,
} from "@effect-three/tsl/tsl";

import { local } from "#/renderer/surface-nodes/index.ts";
import type { SurfaceNode } from "#/renderer/surface-nodes/index.ts";

import { INV_PI, ggxAlpha, halfOverVisibility, schlick } from "./shading-functions.ts";

/** @hime5 effect-three.renderer.shading-layers.sheen-fit */
const SHEEN_FIT = {
  minSine: 0.0078125,
  bias: 0.1,
  slope: { base: -1.9362, linear: 1.0678, square: 0.4573, inverse: -0.8469 },
  offset: { base: -0.6014, linear: 0.5538, square: -0.467, inverse: -0.1255 },
} as const;

/** @hime5 effect-three.renderer.shading-layers.sheen-dots */
interface SheenDots {
  readonly dotNl: SurfaceNode;
  readonly dotNv: SurfaceNode;
  readonly dotNh: SurfaceNode;
}

export const sheenLobe = (rough: SurfaceNode, dots: SheenDots): SurfaceNode => {
  const invAlpha = local(rough.mul(rough).reciprocal());
  const dotNh = local(dots.dotNh);
  const sine2 = dotNh.mul(dotNh).oneMinus().max(SHEEN_FIT.minSine);
  const spread = invAlpha.add(VEC2_SIZE).mul(sine2.pow(invAlpha.mul(MIDPOINT)));
  const overlap = dots.dotNl.add(dots.dotNv).sub(dots.dotNl.mul(dots.dotNv));
  const visibility = tslSaturate(overlap.mul(VEC4_SIZE).reciprocal());
  return spread.mul(MIDPOINT * INV_PI).mul(visibility);
};

const sheenLine = (
  rough: SurfaceNode,
  fit: Readonly<{ base: number; linear: number; square: number; inverse: number }>,
): SurfaceNode => {
  const inverse = rough.add(SHEEN_FIT.bias).reciprocal();
  return rough
    .mul(fit.linear)
    .add(fit.base)
    .add(rough.mul(rough).mul(fit.square))
    .add(inverse.mul(fit.inverse));
};

export const sheenAlbedo = (dotNv: SurfaceNode, rough: SurfaceNode): SurfaceNode => {
  const offset = sheenLine(rough, SHEEN_FIT.offset);
  const exponent = sheenLine(rough, SHEEN_FIT.slope).mul(dotNv).add(offset);
  return local(tslSaturate(exponent.exp()));
};

/** @hime5 effect-three.renderer.shading-layers.tangent-dirs */
export interface TangentDirections {
  readonly light: SurfaceNode;
  readonly view: SurfaceNode;
  readonly half: SurfaceNode;
}

const stretchedSpread = (
  alphaT: SurfaceNode,
  alphaB: SurfaceNode,
  half: SurfaceNode,
): SurfaceNode => {
  const a2 = local(alphaT.mul(alphaB));
  const depth = a2.mul(tslSaturate(half.zz));
  const scaled = local(tslVec3(alphaB.mul(half.x), alphaT.mul(half.y), depth));
  const w2 = local(a2.div(scaled.dot(scaled)));
  return a2.mul(w2).mul(w2).mul(INV_PI);
};

export const ggxAnisotropicLobe = (
  rough: SurfaceNode,
  alphaTangent: SurfaceNode,
  dirs: TangentDirections,
): SurfaceNode => {
  const alphaB = ggxAlpha(rough);
  const alphaT = local(alphaTangent.max(alphaB));
  const dotNl = local(tslSaturate(dirs.light.zz));
  const dotNv = local(tslSaturate(dirs.view.zz));
  const stretch = (dir: SurfaceNode, depth: SurfaceNode): SurfaceNode =>
    tslVec3(alphaT.mul(dir.x), alphaB.mul(dir.y), depth).length();
  const visibility = halfOverVisibility(
    dotNl.mul(stretch(dirs.view, dotNv)),
    dotNv.mul(stretch(dirs.light, dotNl)),
  );
  return local(visibility.mul(stretchedSpread(alphaT, alphaB, dirs.half)));
};

/** @hime5 effect-three.renderer.shading-layers.eon-fit */
const EON_FIT = {
  scale: 0.2877934092,
  average: 0.0724882125,
  floor: 1e-7,
  fourth: 0.0714429953,
  cubic: -0.332181442,
  square: 0.491881867,
  linear: 0.0571085289,
} as const;

const fonAlbedo = (mu: SurfaceNode, rough: SurfaceNode, coefA: SurfaceNode): SurfaceNode => {
  const mc = local(mu.oneMinus());
  const inner = mc.mul(EON_FIT.fourth).add(EON_FIT.cubic).mul(mc).add(EON_FIT.square);
  const overPi = mc.mul(mc.mul(inner).add(EON_FIT.linear));
  return coefA.mul(rough.mul(overPi).add(WHOLE));
};

/** @hime5 effect-three.renderer.shading-layers.eon-base */
interface EonBase {
  readonly rho: SurfaceNode;
  readonly coefA: SurfaceNode;
  readonly average: SurfaceNode;
}

const eonBase = (albedo: SurfaceNode, rough: SurfaceNode): EonBase => {
  const coefA = local(rough.mul(EON_FIT.scale).add(WHOLE).reciprocal());
  return {
    rho: local(tslSaturate(albedo)),
    coefA,
    average: local(coefA.mul(rough.mul(EON_FIT.average).add(WHOLE))),
  };
};

const eonMultiAlbedo = ({ rho, average }: EonBase): SurfaceNode => {
  const bottom = rho.mul(average.oneMinus()).oneMinus().max(EON_FIT.floor);
  return rho.mul(rho).mul(average).div(bottom);
};

/** @hime5 effect-three.renderer.shading-layers.eon-dots */
interface EonDots {
  readonly dotNl: SurfaceNode;
  readonly dotNv: SurfaceNode;
  readonly dotLv: SurfaceNode;
}

export const brdfEon = (albedo: SurfaceNode, rough: SurfaceNode, dots: EonDots): SurfaceNode => {
  const base = eonBase(albedo, rough);
  const { coefA, average } = base;
  const spread = local(dots.dotLv.sub(dots.dotNl.mul(dots.dotNv)));
  const bounded = spread.div(dots.dotNl.max(dots.dotNv).max(EON_FIT.floor));
  const ratio = tslSelect(spread.greaterThan(NOTHING), bounded, spread);
  const miss = (mu: SurfaceNode): SurfaceNode =>
    fonAlbedo(mu, rough, coefA).oneMinus().max(EON_FIT.floor);
  const missing = miss(dots.dotNv).mul(miss(dots.dotNl));
  const multi = eonMultiAlbedo(base).mul(missing.div(average.oneMinus().max(EON_FIT.floor)));
  const single = base.rho.mul(coefA.mul(rough.mul(ratio).add(WHOLE)));
  return single.add(multi).mul(INV_PI);
};

export const eonAlbedo = (
  albedo: SurfaceNode,
  rough: SurfaceNode,
  dotNv: SurfaceNode,
): SurfaceNode => {
  const base = eonBase(albedo, rough);
  const directional = local(fonAlbedo(dotNv, rough, base.coefA));
  return base.rho.mul(directional).add(eonMultiAlbedo(base).mul(directional.oneMinus()));
};

/** @hime5 effect-three.renderer.shading-layers.film-curve */
const FILM_CURVE = {
  phase: 6.283185307179586e-9,
  amplitude: { red: 5.4856e-13, green: 4.4201e-13, blue: 5.2481e-13 },
  position: { red: 1.681e6, green: 1.7953e6, blue: 2.2084e6 },
  variance: { red: 4.3278e9, green: 9.3046e9, blue: 6.6121e9 },
  extra: { scale: 1.6440828550896444e-8, position: 2.2399e6, variance: 4.5282e9 },
  normalize: 1.0685e-7,
} as const;

/** @hime5 effect-three.renderer.shading-layers.xyz-to-rec709 */
const XYZ_TO_REC709 = {
  red: { red: 3.2404542, green: -0.969266, blue: 0.0556434 },
  green: { red: -1.5371385, green: 1.8760108, blue: -0.2040259 },
  blue: { red: -0.4985314, green: 0.041556, blue: 1.0572252 },
} as const;

/** @hime5 effect-three.renderer.shading-layers.film-limits */
const FILM_LIMITS = { thickness: 0.03, reflectance: 0.9999, floor: 1e-5 } as const;

const tint = (color: Readonly<{ red: number; green: number; blue: number }>): SurfaceNode =>
  tslVec3(color.red, color.green, color.blue);

const filmRedTail = (phase: SurfaceNode, decay: SurfaceNode, shift: SurfaceNode): SurfaceNode => {
  const { extra } = FILM_CURVE;
  const wave = phase.mul(extra.position).add(shift.x).cos();
  return wave.mul(extra.scale).mul(decay.mul(extra.variance).exp());
};

const xyzToRec709 = (): SurfaceNode => {
  const { red, green, blue } = XYZ_TO_REC709;
  return tslMat3(tint(red), tint(green), tint(blue));
};

const filmSensitivity = (opd: SurfaceNode, shift: SurfaceNode): SurfaceNode => {
  const phase = local(opd.mul(FILM_CURVE.phase));
  const decay = local(phase.mul(phase).negate());
  const variance = local(tint(FILM_CURVE.variance));
  const waves = tint(FILM_CURVE.position).mul(phase).add(shift).cos();
  const height = tint(FILM_CURVE.amplitude).mul(variance.mul(TWICE * Math.PI).sqrt());
  const gauss = height.mul(waves).mul(decay.mul(variance).exp());
  const red = filmRedTail(phase, decay, shift);
  const xyz = gauss.add(tslVec3(red, NOTHING, NOTHING)).div(FILM_CURVE.normalize);
  return local(xyzToRec709().mul(xyz));
};

/** @hime5 effect-three.renderer.shading-layers.film-spec */
interface FilmSpec {
  readonly eta2: SurfaceNode;
  readonly cosTheta: SurfaceNode;
  readonly thickness: SurfaceNode;
  readonly baseF0: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-layers.film-path */
interface FilmPath {
  readonly filmIor: SurfaceNode;
  readonly cosTheta2: SurfaceNode;
  readonly r12: SurfaceNode;
  readonly t121: SurfaceNode;
}

/** @hime5 effect-three.renderer.shading-layers.film-base */
interface FilmBase {
  readonly r23: SurfaceNode;
  readonly phi: SurfaceNode;
}

const filmBaseReflection = (baseF0: SurfaceNode, path: FilmPath): FilmBase => {
  const { filmIor } = path;
  const root = local(baseF0.clamp(NOTHING, FILM_LIMITS.reflectance).sqrt());
  const baseIor = local(root.add(WHOLE).div(root.oneMinus()));
  const r1Root = local(baseIor.sub(filmIor).div(baseIor.add(filmIor)));
  const turn = (ior: SurfaceNode): SurfaceNode =>
    tslSelect(ior.lessThan(filmIor), tslFloat(Math.PI), NOTHING);
  const phi21 = tslSelect(filmIor.lessThan(WHOLE), tslFloat(NOTHING), Math.PI);
  return {
    r23: local(schlick(r1Root.mul(r1Root), WHOLE, path.cosTheta2)),
    phi: local(tslVec3(turn(baseIor.x), turn(baseIor.y), turn(baseIor.zz)).add(phi21)),
  };
};

const filmInterference = (path: FilmPath, spec: FilmSpec): SurfaceNode => {
  const { r12, t121 } = path;
  const { r23, phi } = filmBaseReflection(spec.baseF0, path);
  const opd = local(path.filmIor.mul(TWICE).mul(spec.thickness).mul(path.cosTheta2));
  const r123 = local(r23.mul(r12).clamp(FILM_LIMITS.floor, FILM_LIMITS.reflectance));
  const root = local(r123.sqrt());
  const rs = local(r23.mul(t121.mul(t121)).div(r123.oneMinus()));
  const cm1 = local(rs.sub(t121).mul(root));
  const second = root.mul(filmSensitivity(opd.mul(TWICE), phi.mul(TWICE)));
  const waves = filmSensitivity(opd, phi).add(second).mul(TWICE);
  return rs.add(r12).add(cm1.mul(waves)).max(NOTHING);
};

export const filmFresnel = (spec: FilmSpec): SurfaceNode => {
  const blend = tslSmoothstep(NOTHING, FILM_LIMITS.thickness, spec.thickness);
  const filmIor = local(tslMix(tslFloat(WHOLE), spec.eta2, blend));
  const sine2 = spec.cosTheta.mul(spec.cosTheta).oneMinus();
  const cos2Sq = local(sine2.div(filmIor.mul(filmIor)).oneMinus());
  const result = local(tslVec3(WHOLE));
  tslIf(cos2Sq.greaterThanEqual(NOTHING), () => {
    const r0Root = local(filmIor.sub(WHOLE).div(filmIor.add(WHOLE)));
    const r12 = local(schlick(r0Root.mul(r0Root), WHOLE, spec.cosTheta));
    const cosTheta2 = local(cos2Sq.sqrt());
    const path = { filmIor, cosTheta2, r12, t121: local(r12.oneMinus()) };
    result.assign(filmInterference(path, spec));
  });
  return result;
};

export const schlickToF0 = (fresnel: SurfaceNode, dotVh: SurfaceNode): SurfaceNode => {
  const miss = local(tslSaturate(dotVh.oneMinus()));
  const x5 = local(
    miss.mul(miss).mul(miss).mul(miss).mul(miss).clamp(NOTHING, FILM_LIMITS.reflectance),
  );
  return local(fresnel.sub(x5).div(x5.oneMinus()));
};

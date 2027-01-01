import {
  HALF,
  NEG_ONE,
  ONE,
  SIX,
  SIXTEEN,
  THREE,
  TWO,
  TWO_PI,
  ZERO,
} from "@effect-three/core/numbers";
import { createNodeMaterial } from "@effect-three/shading/materials";
import { createCubeTextureHandle, dataTexture } from "@effect-three/shading/textures";
import {
  tslCubeTexture,
  tslDFdx,
  tslDFdy,
  tslEquirectUV,
  tslFloat,
  tslFn,
  tslIf,
  tslLog,
  tslLoop,
  tslSelect,
  tslTexture,
  tslUInt,
  tslUniform,
  tslUv,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";

import type { CubeTextureHandle, NodeMaterialHandle, TextureInput } from "#/types.ts";

/** @hime5 effect-three.renderer.pmrem-filters.axis */
type Axis = readonly [number, number, number];

/** @hime5 effect-three.renderer.pmrem-filters.face-axes */
export interface CubeFaceAxes {
  readonly right: Axis;
  readonly down: Axis;
  readonly forward: Axis;
}

/** @hime5 effect-three.renderer.pmrem-filters.face-table */
export const CUBE_FACE_AXES: readonly CubeFaceAxes[] = [
  { right: [ZERO, ZERO, NEG_ONE], down: [ZERO, NEG_ONE, ZERO], forward: [ONE, ZERO, ZERO] },
  { right: [ZERO, ZERO, ONE], down: [ZERO, NEG_ONE, ZERO], forward: [NEG_ONE, ZERO, ZERO] },
  { right: [ONE, ZERO, ZERO], down: [ZERO, ZERO, ONE], forward: [ZERO, ONE, ZERO] },
  { right: [ONE, ZERO, ZERO], down: [ZERO, ZERO, NEG_ONE], forward: [ZERO, NEG_ONE, ZERO] },
  { right: [ONE, ZERO, ZERO], down: [ZERO, NEG_ONE, ZERO], forward: [ZERO, ZERO, ONE] },
  { right: [NEG_ONE, ZERO, ZERO], down: [ZERO, NEG_ONE, ZERO], forward: [ZERO, ZERO, NEG_ONE] },
];

/** @hime5 effect-three.renderer.pmrem-filters.sampling */
const SAMPLING = {
  blurSamples: 20,
  ggxSamples: 256,
  goldenAngle: 2.399963229728653,
  lobeWidths: 3,
  poleLimit: 0.999,
  mirrorRoughness: 0.001,
  inverseUint: 2.3283064365386963e-10,
} as const;

/** @hime5 effect-three.renderer.pmrem-filters.bit-swaps */
const BIT_SWAPS: readonly Readonly<{ mask: number; shift: number }>[] = [
  { mask: 1_431_655_765, shift: 1 },
  { mask: 858_993_459, shift: 2 },
  { mask: 252_645_135, shift: 4 },
  { mask: 16_711_935, shift: 8 },
];

/** @hime5 effect-three.renderer.pmrem-filters.integration-size */
export const INTEGRATION_SIZE = SIXTEEN;

type Direction = ReturnType<typeof tslVec3>;

type Scalar = ReturnType<typeof tslFloat>;

export interface CubeFilter<TSource = CubeTextureHandle> {
  readonly material: NodeMaterialHandle;
  readonly aim: (face: CubeFaceAxes, downSign: number) => void;
  readonly read: (source: TSource) => void;
}

/** @hime5 effect-three.renderer.pmrem-filters.filters */
export interface PmremFilters {
  readonly copy: CubeFilter & Readonly<{ setMirror: (isMirrored: boolean) => void }>;
  readonly unroll: CubeFilter<TextureInput> & Readonly<{ setSpread: (spread: number) => void }>;
  readonly blur: CubeFilter & Readonly<{ setSigma: (sigma: number) => void }>;
  readonly convolve: CubeFilter &
    Readonly<{ setLobe: (roughness: number, lodBias: number) => void }>;
  readonly integrate: CubeFilter &
    Readonly<{ setLobe: (roughness: number, sourceLod: number) => void }>;
}

type EnvMap = ReturnType<typeof tslCubeTexture>;

const axisUniform = (name: string): ReturnType<typeof tslUniform<Axis>> =>
  tslUniform<Axis>([ZERO, ZERO, ZERO], "vec3", name);

const createFaceFilter = (
  id: string,
  shade: (direction: Direction) => ReturnType<typeof tslVec4>,
): Pick<CubeFilter, "material" | "aim"> => {
  const right = axisUniform("uCubeRight");
  const down = axisUniform("uCubeDown");
  const forward = axisUniform("uCubeForward");
  const outputNode = tslFn(() => {
    const corner = tslUv().mul(TWO).sub(ONE);
    const direction = forward.add(right.mul(corner.x)).add(down.mul(corner.y)).normalize();
    return shade(tslVec3(direction));
  })();
  const material = createNodeMaterial({
    id,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    outputNode,
  });
  return {
    material,
    aim: (face, downSign): void => {
      right.value = face.right;
      down.value = [
        face.down[ZERO] * downSign,
        face.down[ONE] * downSign,
        face.down[TWO] * downSign,
      ];
      forward.value = face.forward;
    },
  };
};

const createCubeFilter = (
  id: string,
  shade: (direction: Direction, envMap: EnvMap) => ReturnType<typeof tslVec4>,
): CubeFilter => {
  const placeholder = createCubeTextureHandle({
    id: `${id}-source`,
    isRenderTargetTexture: true,
  });
  const envMap = tslCubeTexture(placeholder);
  return {
    ...createFaceFilter(id, (direction) => shade(direction, envMap)),
    read: (source): void => {
      envMap.value = source;
    },
  };
};

const createCopyFilter = (): PmremFilters["copy"] => {
  const mirror = tslUniform<number>(ONE, "float", "uCubeMirror");
  const filter = createCubeFilter("pmrem-copy", (direction, envMap) => {
    const towards = direction.mul(tslVec3(mirror, ONE, ONE));
    return tslVec4(envMap.sample(towards).level(ZERO).rgb, ONE);
  });
  return {
    ...filter,
    setMirror: (isMirrored): void => {
      mirror.value = ONE;
      if (isMirrored) {
        mirror.value = NEG_ONE;
      }
    },
  };
};

/** @hime5 effect-three.renderer.pmrem-filters.unroll-corners */
const UNROLL_CORNERS = [
  { across: -1, down: -1 },
  { across: 1, down: -1 },
  { across: -1, down: 1 },
  { across: 1, down: 1 },
] as const;

const createUnrollFilter = (): PmremFilters["unroll"] => {
  const spread = tslUniform<number>(ZERO, "float", "uUnrollSpread");
  const sheet = tslTexture(dataTexture({ id: "pmrem-unroll-source" }), tslVec2(ZERO));
  const filter = createFaceFilter("pmrem-unroll", (towards) => {
    const direction = towards.toVar();
    const across = tslVec3(tslDFdx(direction).mul(spread)).toVar();
    const down = tslVec3(tslDFdy(direction).mul(spread)).toVar();
    const color = tslVec3(ZERO).toVar();
    for (const corner of UNROLL_CORNERS) {
      const nudged = direction.add(across.mul(corner.across)).add(down.mul(corner.down));
      const place = tslEquirectUV(nudged.normalize());
      color.addAssign(sheet.sample(place).level(ZERO).rgb);
    }
    return tslVec4(color.div(UNROLL_CORNERS.length), ONE);
  });
  return {
    ...filter,
    read: (source): void => {
      sheet.value = source;
    },
    setSpread: (value): void => {
      spread.value = value;
    },
  };
};

const tangentFrame = (
  direction: Direction,
): Readonly<{ tangent: Direction; bitangent: Direction }> => {
  const up = tslSelect(
    direction.zz.abs().lessThan(SAMPLING.poleLimit),
    tslVec3(ZERO, ZERO, ONE),
    tslVec3(ONE, ZERO, ZERO),
  );
  const tangent = tslVec3(up.cross(direction).normalize()).toVar();
  return { tangent, bitangent: tslVec3(direction.cross(tangent)).toVar() };
};

const createBlurFilter = (): PmremFilters["blur"] => {
  const sigma = tslUniform<number>(ONE, "float", "uBlurSigma");
  const filter = createCubeFilter("pmrem-blur", (towards, envMap) => {
    const direction = towards.toVar();
    const { tangent, bitangent } = tangentFrame(direction);
    const thetaMax = sigma.mul(SAMPLING.lobeWidths).min(Math.PI);
    const truncation = thetaMax
      .mul(thetaMax)
      .mul(-HALF)
      .div(sigma.mul(sigma))
      .exp()
      .oneMinus()
      .toVar();
    const color = tslVec3(ZERO).toVar();
    const total = tslFloat(ZERO).toVar();
    tslLoop(SAMPLING.blurSamples, ({ index }) => {
      const step = tslFloat(index);
      const stratum = step.add(HALF).div(SAMPLING.blurSamples);
      const spread = tslFloat(tslLog(stratum.mul(truncation).oneMinus()))
        .mul(-TWO)
        .sqrt();
      const theta = sigma.mul(spread).toVar();
      const phi = step.mul(SAMPLING.goldenAngle).toVar();
      const offset = tangent.mul(phi.cos()).add(bitangent.mul(phi.sin()));
      const weight = theta.sin().div(theta).toVar();
      const towardsSample = direction.mul(theta.cos()).add(offset.mul(theta.sin()));
      color.addAssign(envMap.sample(towardsSample).level(ZERO).rgb.mul(weight));
      total.addAssign(weight);
    });
    return tslVec4(color.div(total), ONE);
  });
  return {
    ...filter,
    setSigma: (value): void => {
      sigma.value = value;
    },
  };
};

const swapBits = (
  bits: ReturnType<typeof tslUInt>,
  swap: (typeof BIT_SWAPS)[number],
): ReturnType<typeof tslUInt> => {
  const mask = tslUInt(swap.mask);
  const shift = tslUInt(swap.shift);
  const low = bits.bitAnd(mask).shiftLeft(shift);
  const high = bits.shiftRight(shift).bitAnd(mask);
  return tslUInt(low.bitOr(high));
};

const radicalInverse = (index: Parameters<typeof tslUInt>[0]): Scalar => {
  const bits = tslUInt(index).toVar();
  const half = tslUInt(SIXTEEN);
  const upper = bits.shiftRight(half);
  bits.assign(bits.shiftLeft(half).bitOr(upper));
  for (const swap of BIT_SWAPS) {
    bits.assign(swapBits(bits, swap));
  }
  return tslFloat(tslFloat(bits).mul(SAMPLING.inverseUint));
};

const gatherLobe = (
  spec: Readonly<{ direction: Direction; envMap: EnvMap; roughness: Scalar; lodBias: Scalar }>,
  color: Direction,
): void => {
  const { direction, envMap } = spec;
  const alpha = spec.roughness.mul(spec.roughness).toVar();
  const alpha2 = alpha.mul(alpha).toVar();
  const { tangent, bitangent } = tangentFrame(direction);
  const total = tslFloat(ZERO).toVar();
  tslLoop(SAMPLING.ggxSamples, ({ index }) => {
    const along = tslFloat(index).div(SAMPLING.ggxSamples).toVar();
    const around = radicalInverse(index).toVar();
    const inverse = tslFloat(ONE)
      .div(along.oneMinus().add(alpha2.mul(along)))
      .toVar();
    const dotNl = along.oneMinus().sub(alpha2.mul(along)).mul(inverse).toVar();
    tslIf(dotNl.greaterThan(ZERO), () => {
      const phi = around.mul(TWO_PI).toVar();
      const sine = alpha.mul(TWO).mul(along.mul(along.oneMinus()).sqrt()).mul(inverse);
      const offset = tangent.mul(phi.cos()).add(bitangent.mul(phi.sin()));
      const lod = alpha2.mul(inverse).log2().add(spec.lodBias).max(ZERO);
      const towardsLight = direction.mul(dotNl).add(offset.mul(sine));
      color.addAssign(envMap.sample(towardsLight).level(lod).rgb.mul(dotNl));
      total.addAssign(dotNl);
    });
  });
  color.assign(color.div(total));
};

const createConvolveFilter = (): PmremFilters["convolve"] => {
  const roughness = tslUniform<number>(ZERO, "float", "uLobeRoughness");
  const lodBias = tslUniform<number>(ZERO, "float", "uLobeLodBias");
  const filter = createCubeFilter("pmrem-convolve", (towards, envMap) => {
    const direction = towards.toVar();
    const color = tslVec3(ZERO).toVar();
    tslIf(roughness.lessThan(SAMPLING.mirrorRoughness), () => {
      color.assign(envMap.sample(direction).level(ZERO).rgb);
    }).Else(() => {
      gatherLobe(
        { direction, envMap, roughness: tslFloat(roughness), lodBias: tslFloat(lodBias) },
        color,
      );
    });
    return tslVec4(color, ONE);
  });
  return {
    ...filter,
    setLobe: (rough, bias): void => {
      roughness.value = rough;
      lodBias.value = bias;
    },
  };
};

const addTexel = (
  spec: Readonly<{ direction: Direction; envMap: EnvMap; alpha2: Scalar; sourceLod: Scalar }>,
  texel: Readonly<{ corner: ReturnType<typeof tslVec2>; towards: Direction }>,
  sums: Readonly<{ color: Direction; total: Scalar }>,
): void => {
  const towards = texel.towards.toVar();
  const falloff = texel.corner.dot(texel.corner).add(ONE).inverseSqrt().toVar();
  const dotNl = spec.direction.dot(towards).toVar();
  towards.mulAssign(tslSelect(dotNl.lessThan(ZERO), NEG_ONE, ONE));
  dotNl.assign(dotNl.abs().mul(falloff));
  const lobe = spec.alpha2.add(ONE).add(spec.alpha2.sub(ONE).mul(dotNl));
  const weight = dotNl.mul(falloff).mul(falloff).mul(falloff).div(lobe.mul(lobe)).toVar();
  sums.color.addAssign(spec.envMap.sample(towards).level(spec.sourceLod).rgb.mul(weight));
  sums.total.addAssign(weight);
};

const createIntegrateFilter = (): PmremFilters["integrate"] => {
  const roughness = tslUniform<number>(ONE, "float", "uLobeRoughness");
  const sourceLod = tslUniform<number>(ZERO, "float", "uLobeSourceLod");
  const filter = createCubeFilter("pmrem-integrate", (towards, envMap) => {
    const direction = towards.toVar();
    const alpha = roughness.mul(roughness).toVar();
    const alpha2 = tslFloat(alpha.mul(alpha)).toVar();
    const spec = { direction, envMap, alpha2, sourceLod: tslFloat(sourceLod) };
    const sums = { color: tslVec3(ZERO).toVar(), total: tslFloat(ZERO).toVar() };
    tslLoop(INTEGRATION_SIZE, ({ index: row }) => {
      tslLoop(INTEGRATION_SIZE, ({ index: column }) => {
        const texel = tslVec2(tslFloat(column), tslFloat(row)).add(HALF);
        const corner = tslVec2(texel.mul(TWO / INTEGRATION_SIZE).sub(ONE)).toVar();
        for (const facing of [
          tslVec3(ONE, corner.x, corner.y),
          tslVec3(corner.x, ONE, corner.y),
          tslVec3(corner.x, corner.y, ONE),
        ]) {
          addTexel(spec, { corner, towards: facing }, sums);
        }
      });
    });
    return tslVec4(sums.color.div(sums.total), ONE);
  });
  return {
    ...filter,
    setLobe: (rough, lod): void => {
      roughness.value = rough;
      sourceLod.value = lod;
    },
  };
};

export const createPmremFilters = (): PmremFilters => ({
  copy: createCopyFilter(),
  unroll: createUnrollFilter(),
  blur: createBlurFilter(),
  convolve: createConvolveFilter(),
  integrate: createIntegrateFilter(),
});

const levelRoughness = (lod: number, maxLod: number): number => {
  if (maxLod <= ZERO) {
    return ZERO;
  }
  return ONE - Math.sqrt(ONE - lod / maxLod);
};

const lobeLodBias = (size: number, roughness: number): number => {
  if (roughness <= ZERO) {
    return ZERO;
  }
  const texels = SIX / (SAMPLING.ggxSamples * roughness ** (TWO * TWO));
  return Math.log2(size) + HALF * Math.log2(texels) + HALF;
};

export const filterForLevel = (
  filters: PmremFilters,
  level: Readonly<{ lod: number; maxLod: number; size: number }>,
): CubeFilter => {
  const roughness = levelRoughness(level.lod, level.maxLod);
  if (roughness > ZERO && level.lod > level.maxLod - THREE) {
    filters.integrate.setLobe(roughness, Math.log2(level.size / INTEGRATION_SIZE));
    return filters.integrate;
  }
  filters.convolve.setLobe(roughness, lobeLodBias(level.size, roughness));
  return filters.convolve;
};

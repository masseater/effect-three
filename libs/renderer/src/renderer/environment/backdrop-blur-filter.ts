import {
  CUBE_FACES,
  FLIPPED,
  LAST_OFFSET,
  MIDPOINT,
  NOTHING,
  STEP,
  TRIANGLE_CORNERS,
  TWICE,
  WHOLE,
} from "@effect-three/numbers";
import {
  tslAcos,
  tslAtan,
  tslExp,
  tslFloat,
  tslIf,
  tslInt,
  tslLoop,
  tslSelect,
  tslUniform,
  tslVec2,
  tslVec3,
  tslVec4,
} from "@effect-three/tsl/tsl";

import { createCubeFilter, tangentFrame } from "./pmrem-filters.ts";
import type { CubeFilter, Direction, EnvMap } from "./pmrem-filters.ts";

type Scalar = ReturnType<typeof tslFloat>;

type Whole = ReturnType<typeof tslInt>;

/** @hime5 effect-three.renderer.backdrop-blur-filter.plan */
export interface BlurPlan {
  readonly falloff: number;
  readonly level: number;
  readonly sourceSize: number;
  readonly radius: number;
}

/** @hime5 effect-three.renderer.backdrop-blur-filter.shade */
interface BlurShade {
  readonly direction: Direction;
  readonly envMap: EnvMap;
  readonly falloff: Scalar;
  readonly level: Scalar;
  readonly sourceSize: Whole;
  readonly spacing: Scalar;
  readonly color: Direction;
  readonly total: Scalar;
}

const gaussian = ({ falloff }: BlurShade, theta: Scalar): Scalar =>
  tslFloat(tslExp(falloff.mul(theta).mul(theta)));

const addTap = (shade: BlurShade, towards: Direction, weight: Scalar): void => {
  const reach = tslVec3(towards.abs()).toVar();
  const longest = reach.x.max(reach.y).max(reach.zz).toVar();
  const finest = shade.level.sub(longest.log2().mul(TWICE));
  const lod = tslSelect(longest.lessThan(WHOLE), finest, shade.level);
  shade.color.addAssign(shade.envMap.sample(towards).level(lod).rgb.mul(weight));
  shade.total.addAssign(weight);
};

const gatherDisc = (shade: BlurShade, radius: Whole): void => {
  const { direction, spacing } = shade;
  const { tangent, bitangent } = tangentFrame(direction);
  const squared = radius.mul(radius).toVar();
  tslLoop({ start: radius.negate(), end: radius.add(STEP) }, ({ index: column }) => {
    const open = tslFloat(squared.sub(tslInt(column).mul(column))).add(MIDPOINT);
    const rows = tslInt(open.sqrt()).toVar();
    const across = tslFloat(column).mul(spacing).toVar();
    const middle = tslVec3(direction.add(tangent.mul(across))).toVar();
    tslLoop({ start: NOTHING, end: rows.add(STEP) }, ({ index: row }) => {
      const along = tslFloat(row).mul(spacing).toVar();
      const spread = across.mul(across).add(along.mul(along)).toVar();
      const theta = tslFloat(tslAtan(spread.sqrt())).toVar();
      const falling = spread.add(WHOLE).inverseSqrt().toVar();
      const solid = falling.mul(falling).mul(falling);
      const weight = tslFloat(gaussian(shade, theta).mul(solid)).toVar();
      const aside = tslVec3(bitangent.mul(along)).toVar();
      addTap(shade, tslVec3(middle.add(aside)).toVar(), weight);
      tslIf(row.greaterThan(NOTHING), () => {
        addTap(shade, tslVec3(middle.sub(aside)).toVar(), weight);
      });
    });
  });
};

const addPole = (
  shade: BlurShade,
  towards: Direction,
  part: Readonly<{ theta: Scalar; solid: Scalar }>,
): void => {
  const weight = tslFloat(gaussian(shade, part.theta).mul(part.solid)).toVar();
  shade.color.addAssign(shade.envMap.sample(towards).level(shade.level).rgb.mul(weight));
  shade.total.addAssign(weight);
};

const texelDirection = (axis: Whole, place: ReturnType<typeof tslVec2>): Direction => {
  const corner = place.toVar();
  const beside = tslSelect(
    axis.equal(STEP),
    tslVec3(corner.x, WHOLE, corner.y),
    tslVec3(corner, WHOLE),
  );
  return tslVec3(tslSelect(axis.equal(NOTHING), tslVec3(WHOLE, corner), beside)).toVar();
};

const gatherSphere = (shade: BlurShade): void => {
  const { direction, sourceSize, spacing } = shade;
  tslLoop(TRIANGLE_CORNERS, ({ index: axis }) => {
    tslLoop({ start: NOTHING, end: sourceSize }, ({ index: row }) => {
      tslLoop({ start: NOTHING, end: sourceSize }, ({ index: column }) => {
        const texel = tslVec2(tslFloat(column), tslFloat(row)).add(MIDPOINT);
        const towards = texelDirection(tslInt(axis), tslVec2(texel.mul(spacing).sub(WHOLE)));
        const length = tslFloat(towards.dot(towards)).toVar();
        const solid = length.mul(length).mul(length).inverseSqrt().toVar();
        const aligned = direction.dot(towards.mul(length.inverseSqrt()));
        const theta = tslFloat(tslAcos(aligned.clamp(FLIPPED, WHOLE))).toVar();
        addPole(shade, towards, { theta, solid: tslFloat(solid) });
        const behind = tslFloat(tslFloat(Math.PI).sub(theta)).toVar();
        addPole(shade, tslVec3(towards.negate()).toVar(), {
          theta: behind,
          solid: tslFloat(solid),
        });
      });
    });
  });
};

export const createBackdropBlurFilter = (): CubeFilter &
  Readonly<{ setPlan: (plan: BlurPlan) => void }> => {
  const falloff = tslUniform<number>(FLIPPED, "float", "uBlurFalloff");
  const level = tslUniform<number>(NOTHING, "float", "uBlurLevel");
  const sourceSize = tslUniform<number>(CUBE_FACES, "float", "uBlurSourceSize");
  const radius = tslUniform<number>(LAST_OFFSET, "float", "uBlurRadius");
  const filter = createCubeFilter("backdrop-blur", (towards, envMap) => {
    const shade: BlurShade = {
      direction: towards.toVar(),
      envMap,
      falloff: tslFloat(falloff),
      level: tslFloat(level),
      sourceSize: tslInt(sourceSize),
      spacing: tslFloat(tslFloat(TWICE).div(sourceSize)).toVar(),
      color: tslVec3(NOTHING).toVar(),
      total: tslFloat(NOTHING).toVar(),
    };
    tslIf(radius.greaterThan(NOTHING), () => {
      gatherDisc(shade, tslInt(radius).toVar());
    }).Else(() => {
      gatherSphere(shade);
    });
    return tslVec4(shade.color.div(shade.total), WHOLE);
  });
  return {
    ...filter,
    setPlan: (plan): void => {
      falloff.value = plan.falloff;
      level.value = plan.level;
      sourceSize.value = plan.sourceSize;
      radius.value = plan.radius;
    },
  };
};

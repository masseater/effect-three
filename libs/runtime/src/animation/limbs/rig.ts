import type { mat4Identity } from "@effect-three/math/math";
import type { createObject3D } from "@effect-three/spatial/scene";
import { Array as EffArray, Option, Predicate } from "effect";

import type { Vec3 } from "#/types.ts";

import type { Bone } from "./ik-chain.ts";

type Placement = ReturnType<typeof mat4Identity>;

/** @hime5 effect-three.runtime.animation.limbs.rig */
export interface Rig {
  readonly bones: readonly Bone[];
  readonly root?: ReturnType<typeof createObject3D>;
  readonly boneInverses?: readonly Placement[];
}

/** @hime5 effect-three.runtime.animation.limbs.retarget-options */
export interface RetargetOptions {
  readonly names?: Readonly<Record<string, string>>;
  readonly hip?: string;
  readonly hipInfluence?: Vec3;
  readonly hipPosition?: Vec3;
  readonly scale?: number;
  readonly localOffsets?: Readonly<Record<string, Placement>>;
  readonly isTargetMatrixUsed?: boolean;
  readonly isBoneMatrixKept?: boolean;
  readonly isBonePositionKept?: boolean;
}

/** @hime5 effect-three.runtime.animation.limbs.hip-name */
export const DEFAULT_HIP = "hip";

type Named = Readonly<Pick<Bone, "name">>;

export const sourceNameOf = (
  { name }: Named,
  { names = {} }: RetargetOptions,
): Option.Option<string> => Option.fromUndefinedOr(names[name]);

export const isHip = (bone: Named, options: RetargetOptions): boolean =>
  Option.contains(sourceNameOf(bone, options), options.hip ?? DEFAULT_HIP);

export const boneNamed = (bones: readonly Bone[], name: string): Option.Option<Bone> =>
  EffArray.findFirst(bones, (bone) => bone.name === name);

export const hasRoot = ({ root }: Readonly<Pick<Rig, "root">>): boolean =>
  Predicate.isNotUndefined(root);

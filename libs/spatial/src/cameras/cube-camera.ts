import { createVec3, vec3 } from "@effect-three/math/math";
import { FLIPPED, NOTHING, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Option } from "effect";

import { objectClass } from "#/scene/index.ts";
import type { MutableObject3D, Vec3 } from "#/types.ts";

import type { MutablePerspectiveCamera } from "./mutable-perspective-camera.ts";
import { createPerspectiveCameraHandle } from "./mutable-perspective-camera.ts";

/** @hime5 effect-three.cameras.cube.quarter-turn */
const FACE_FOV = -90;

/** @hime5 effect-three.cameras.cube.facing */
interface FaceAim {
  readonly toward: Vec3;
  readonly up: Vec3;
}

/** @hime5 effect-three.cameras.cube.aims */
const FACE_AIMS = {
  webgl: [
    { toward: vec3(WHOLE, NOTHING, NOTHING), up: vec3(NOTHING, WHOLE, NOTHING) },
    { toward: vec3(FLIPPED, NOTHING, NOTHING), up: vec3(NOTHING, WHOLE, NOTHING) },
    { toward: vec3(NOTHING, WHOLE, NOTHING), up: vec3(NOTHING, NOTHING, FLIPPED) },
    { toward: vec3(NOTHING, FLIPPED, NOTHING), up: vec3(NOTHING, NOTHING, WHOLE) },
    { toward: vec3(NOTHING, NOTHING, WHOLE), up: vec3(NOTHING, WHOLE, NOTHING) },
    { toward: vec3(NOTHING, NOTHING, FLIPPED), up: vec3(NOTHING, WHOLE, NOTHING) },
  ],
  webgpu: [
    { toward: vec3(FLIPPED, NOTHING, NOTHING), up: vec3(NOTHING, FLIPPED, NOTHING) },
    { toward: vec3(WHOLE, NOTHING, NOTHING), up: vec3(NOTHING, FLIPPED, NOTHING) },
    { toward: vec3(NOTHING, WHOLE, NOTHING), up: vec3(NOTHING, NOTHING, WHOLE) },
    { toward: vec3(NOTHING, FLIPPED, NOTHING), up: vec3(NOTHING, NOTHING, FLIPPED) },
    { toward: vec3(NOTHING, NOTHING, WHOLE), up: vec3(NOTHING, FLIPPED, NOTHING) },
    { toward: vec3(NOTHING, NOTHING, FLIPPED), up: vec3(NOTHING, FLIPPED, NOTHING) },
  ],
} as const;

type CubeCoordinates = keyof typeof FACE_AIMS;

interface CubeCameraOptions<TTarget> {
  readonly near: number;
  readonly far: number;
  readonly renderTarget: TTarget;
}

interface CubeCamera<TTarget> extends MutableObject3D {
  readonly isCubeCamera: true;
  readonly faces: readonly MutablePerspectiveCamera[];
  renderTarget: TTarget;
  coordinateSystem: Option.Option<CubeCoordinates>;
  activeMipmapLevel: number;
  readonly updateCoordinateSystem: (system: CubeCoordinates) => void;
}

class CubeCameraImpl<TTarget> extends objectClass() implements CubeCamera<TTarget> {
  public readonly isCubeCamera = true;
  public readonly faces: readonly MutablePerspectiveCamera[];
  public renderTarget: TTarget;
  public coordinateSystem: Option.Option<CubeCoordinates> = Option.none();
  public activeMipmapLevel = NOTHING;

  public constructor({ near, far, renderTarget }: CubeCameraOptions<TTarget>) {
    super("object");
    this.renderTarget = renderTarget;
    this.faces = EffArray.map(() => {
      const face = createPerspectiveCameraHandle({ fov: FACE_FOV, near, far });
      face.layers = this.layers;
      return face;
    })(FACE_AIMS.webgl);
    this.add(...this.faces);
  }

  public updateCoordinateSystem(system: CubeCoordinates): void {
    this.coordinateSystem = Option.some(system);
    this.remove(...this.faces);
    const aimed = EffArray.zip(this.faces, FACE_AIMS[system] satisfies readonly FaceAim[]);
    for (const [face, { toward, up }] of aimed) {
      face.up.copy(up);
      face.lookAt(createVec3(toward.x, toward.y, toward.zz));
      this.add(face);
      face.updateMatrixWorld();
    }
  }
}

export const createCubeCamera = <TTarget>(
  options: CubeCameraOptions<TTarget>,
): CubeCamera<TTarget> => new CubeCameraImpl(options);

import { VEC3_SIZE, VEC4_SIZE } from "@effect-three/numbers";
import { lineBasicMaterial } from "@effect-three/shading/materials";
import { createFloat32BufferAttribute } from "@effect-three/spatial/geometry";

import { HelperLines } from "./helper-lines.ts";
import { helperGeometry } from "./parts.ts";
import type { LineHandle } from "./parts.ts";

/** @hime5 effect-three.helpers.physics.debug-lines */
interface DebugLines {
  readonly vertices: Float32Array;
  readonly colors: Float32Array;
}

/** @hime5 effect-three.helpers.physics.world */
interface PhysicsWorld {
  readonly debugRender: () => DebugLines;
}

/** @hime5 effect-three.helpers.physics.handle */
interface PhysicsHelper extends LineHandle {
  readonly world: PhysicsWorld;
  readonly update: () => void;
}

class PhysicsHelperImpl extends HelperLines implements PhysicsHelper {
  public readonly world: PhysicsWorld;

  public constructor(world: PhysicsWorld) {
    super("line-segments", helperGeometry([]), lineBasicMaterial({ vertexColors: true }));
    this.world = world;
    this.frustumCulled = false;
  }

  public update(): void {
    const { colors, vertices } = this.world.debugRender();
    this.geometry.setAttribute("position", createFloat32BufferAttribute(vertices, VEC3_SIZE));
    this.geometry.setAttribute("color", createFloat32BufferAttribute(colors, VEC4_SIZE));
  }
}

export const createPhysicsHelper = (world: PhysicsWorld): PhysicsHelper =>
  new PhysicsHelperImpl(world);

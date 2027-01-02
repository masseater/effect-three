import { createVec3 } from "@effect-three/math/math";
import { MIDPOINT, WHOLE } from "@effect-three/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import { createBufferGeometryHandle, octahedronGeometry } from "@effect-three/spatial/geometry";
import { createMesh, objectClass } from "@effect-three/spatial/scene";
import { Option, Predicate } from "effect";

import { chosenTint, paintGeometry, tintOf } from "#/scene-guides/parts.ts";
import type { HelperColor, NodeHandle } from "#/scene-guides/parts.ts";

import type { WatchedLight } from "./watched-light.ts";

/** @hime5 effect-three.helpers.hemisphere-light.options */
interface HemisphereOptions {
  readonly size?: number;
  readonly color?: HelperColor;
}

/** @hime5 effect-three.helpers.hemisphere-light.look */
const LOOK = { wireframe: true, fog: false, toneMapped: false } as const;

/** @hime5 effect-three.helpers.hemisphere-light.handle */
interface HemisphereLightHelper extends NodeHandle {
  readonly light: WatchedLight;
  color: HelperColor | undefined;
  readonly update: () => void;
}

class HemisphereLightHelperImpl extends objectClass() implements HemisphereLightHelper {
  public readonly light: WatchedLight;
  public color: HelperColor | undefined;
  readonly #mesh: ReturnType<typeof createMesh>;

  public constructor(light: WatchedLight, { size = WHOLE, color }: HemisphereOptions) {
    super("object", { matrixAutoUpdate: false });
    this.light = light;
    this.matrix = light.matrixWorld;
    this.color = color;
    const shape = createBufferGeometryHandle(octahedronGeometry(size)).rotateY(Math.PI * MIDPOINT);
    this.#mesh = createMesh(shape);
    this.add(this.#mesh);
    this.update();
  }

  #paintHalves(): void {
    const { geometry } = this.#mesh;
    const { count } = Option.getOrElse(geometry.getAttribute("position"), () => ({ count: 0 }));
    const sky = tintOf(this.light.color);
    const ground = tintOf(this.light.groundColor);
    const half = { length: Math.ceil(count * MIDPOINT) };
    paintGeometry(geometry, [
      ...Array.from(half, () => sky),
      ...Array.from({ length: count - half.length }, () => ground),
    ]);
  }

  public update(): void {
    if (Predicate.isUndefined(this.color)) {
      this.#paintHalves();
      this.#mesh.material = basicMaterial({ ...LOOK, vertexColors: true });
    } else {
      this.#mesh.material = basicMaterial({ ...LOOK, color: chosenTint(this.color, this.light) });
    }
    this.matrixWorldNeedsUpdate = true;
    this.light.updateWorldMatrix(true, false);
    this.#mesh.lookAt(createVec3().setFromMatrixPosition(this.light.matrixWorld).negate());
  }

  public override dispose(): void {
    super.dispose();
    this.#mesh.geometry.dispose();
  }
}

export const createHemisphereLightHelper = (
  light: WatchedLight,
  options: HemisphereOptions = {},
): HemisphereLightHelper => new HemisphereLightHelperImpl(light, options);

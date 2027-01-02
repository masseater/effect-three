import { vec3 } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import { basicMaterial } from "@effect-three/shading/materials";
import { coneGeometry, createBufferGeometryHandle } from "@effect-three/spatial/geometry";
import { createLine, createMesh, objectClass } from "@effect-three/spatial/scene";

import { helperGeometry, plainLine, tintOf } from "./parts.ts";
import type { HelperColor, LineHandle, NodeHandle, Point } from "./parts.ts";

/** @hime5 effect-three.helpers.arrow.defaults */
const ARROW = { headShare: 0.2, straight: 0.99999, shortest: 0.0001, color: "#ffff00" } as const;

/** @hime5 effect-three.helpers.arrow.size */
interface ArrowSize {
  readonly length?: number;
  readonly headLength?: number;
  readonly headWidth?: number;
}

/** @hime5 effect-three.helpers.arrow.options */
interface ArrowOptions extends ArrowSize {
  readonly direction?: Point;
  readonly origin?: Point;
  readonly color?: HelperColor;
}

type CopySource = Parameters<ReturnType<typeof createMesh>["copy"]>[0];

/** @hime5 effect-three.helpers.arrow.handle */
interface ArrowHelper extends NodeHandle {
  readonly line: LineHandle;
  readonly cone: ReturnType<typeof createMesh>;
  readonly setDirection: (direction: Point) => void;
  readonly setLength: (size: ArrowSize) => void;
  readonly setColor: (color: HelperColor) => void;
  readonly clone: () => ArrowHelper;
}

class ArrowHelperImpl extends objectClass() implements ArrowHelper {
  public readonly line = createLine(
    helperGeometry([vec3(NOTHING, NOTHING, NOTHING), vec3(NOTHING, WHOLE, NOTHING)]),
    "",
    { matrixAutoUpdate: false },
  );
  public readonly cone = createMesh(
    createBufferGeometryHandle(
      coneGeometry({ radius: 0.5, height: 1, radialSegments: 5, heightSegments: 1 }),
    ).translate(NOTHING, -MIDPOINT, NOTHING),
    "",
    { matrixAutoUpdate: false },
  );

  public constructor(options: ArrowOptions) {
    super("object", { position: options.origin ?? vec3(NOTHING, NOTHING, NOTHING) });
    this.add(this.line, this.cone);
    this.setColor(options.color ?? ARROW.color);
    this.setDirection(options.direction ?? vec3(NOTHING, NOTHING, WHOLE));
    this.setLength(options);
  }

  public setDirection(direction: Point): void {
    const { x: px, y: py, zz } = direction;
    if (py > ARROW.straight) {
      this.quaternion.set(NOTHING, NOTHING, { zz: 0, ww: 1 });
      return;
    }
    if (py < -ARROW.straight) {
      this.quaternion.set(WHOLE, NOTHING, { zz: 0, ww: 0 });
      return;
    }
    const reach = Math.hypot(zz, px);
    this.quaternion.setFromAxisAngle(vec3(zz / reach, NOTHING, -px / reach), Math.acos(py));
  }

  public setLength({
    length = WHOLE,
    headLength = length * ARROW.headShare,
    headWidth = headLength * ARROW.headShare,
  }: ArrowSize): void {
    this.line.scale.set(WHOLE, Math.max(ARROW.shortest, length - headLength), WHOLE);
    this.line.updateMatrix();
    this.cone.scale.set(headWidth, headLength, headWidth);
    this.cone.position.y = length;
    this.cone.updateMatrix();
  }

  public setColor(color: HelperColor): void {
    const tint = tintOf(color);
    this.line.material = plainLine({ color: tint });
    this.cone.material = basicMaterial({ color: tint, toneMapped: false });
  }

  public override copy(source: CopySource): this {
    super.copy(source, false);
    if (source instanceof ArrowHelperImpl) {
      this.line.copy(source.line);
      this.cone.copy(source.cone);
    }
    return this;
  }

  public override clone(): ArrowHelper {
    return new ArrowHelperImpl({}).copy(this);
  }

  public override dispose(): void {
    super.dispose();
    this.line.geometry.dispose();
    this.cone.geometry.dispose();
  }
}

export const createArrowHelper = (options: ArrowOptions = {}): ArrowHelper =>
  new ArrowHelperImpl(options);

import { degToRad, vec3 } from "@effect-three/math/math";
import { MIDPOINT, NOTHING, PAIR_SIZE, STEP, WHOLE } from "@effect-three/numbers";
import { lineBasicMaterial } from "@effect-three/shading/materials";
import { lineClass } from "@effect-three/spatial/scene";
import { Array as EffArray } from "effect";

import { BOX_COLOR } from "./box-lines.ts";
import { helperGeometry, tintOf } from "./parts.ts";
import type { HelperMaterial, LineHandle, Point } from "./parts.ts";

/** @hime5 effect-three.helpers.sound-cone.sound */
interface ConedSound {
  readonly panner: Readonly<Pick<PannerNode, "coneInnerAngle" | "coneOuterAngle">>;
}

/** @hime5 effect-three.helpers.sound-cone.options */
interface ConeOptions {
  readonly range?: number;
  readonly innerDivisions?: number;
  readonly outerDivisions?: number;
}

/** @hime5 effect-three.helpers.sound-cone.sweep */
interface Sweep {
  readonly from: number;
  readonly to: number;
  readonly divisions: number;
}

/** @hime5 effect-three.helpers.sound-cone.handle */
interface SoundConeHelper extends LineHandle {
  readonly sound: ConedSound;
  range: number;
  innerDivisions: number;
  outerDivisions: number;
  readonly update: () => void;
}

/** @hime5 effect-three.helpers.sound-cone.colors */
const CONE_COLORS = { inner: "#00ff00", outer: BOX_COLOR };

const coneMaterials = (): readonly HelperMaterial[] => [
  lineBasicMaterial({ color: tintOf(CONE_COLORS.outer) }),
  lineBasicMaterial({ color: tintOf(CONE_COLORS.inner) }),
];

const sweepPoints = ({ divisions, from, to }: Sweep, range: number): readonly Point[] => {
  const share = (to - from) / divisions;
  const rimAt = (step: number): Point => {
    const angle = from + step * share;
    return vec3(Math.sin(angle) * range, NOTHING, Math.cos(angle) * range);
  };
  const slices = EffArray.makeBy(Math.max(divisions, WHOLE), (step) => [
    rimAt(step),
    rimAt(step + STEP),
    vec3(),
  ]);
  return [vec3(), ...slices.slice(NOTHING, divisions).flat()];
};

class SoundConeHelperImpl extends lineClass() implements SoundConeHelper {
  public readonly sound: ConedSound;
  public range: number;
  public innerDivisions: number;
  public outerDivisions: number;

  public constructor(sound: ConedSound, options: Required<ConeOptions>) {
    super({ kind: "line", geometry: helperGeometry([]), material: "", options: {} });
    this.sound = sound;
    this.range = options.range;
    this.innerDivisions = options.innerDivisions;
    this.outerDivisions = options.outerDivisions;
    this.update();
  }

  #sweeps(): readonly Sweep[] {
    const { coneInnerAngle, coneOuterAngle } = this.sound.panner;
    const inner = degToRad(coneInnerAngle) * MIDPOINT;
    const outer = degToRad(coneOuterAngle) * MIDPOINT;
    const edge = { divisions: this.outerDivisions };
    return [
      { ...edge, from: -outer, to: -inner },
      { from: -inner, to: inner, divisions: this.innerDivisions },
      { ...edge, from: inner, to: outer },
    ];
  }

  #group(parts: readonly (readonly Point[])[]): void {
    const { coneInnerAngle, coneOuterAngle } = this.sound.panner;
    let start = 0;
    for (const [order, { length }] of parts.entries()) {
      const face = order % PAIR_SIZE;
      if (face === STEP || coneInnerAngle !== coneOuterAngle) {
        this.geometry.addGroup(start, length, face);
      }
      start += length;
    }
  }

  public update(): void {
    const parts = EffArray.map((sweep: Sweep) => sweepPoints(sweep, this.range))(this.#sweeps());
    this.geometry.dispose();
    this.geometry = helperGeometry(parts.flat());
    this.#group(parts);
    this.material = coneMaterials();
  }

  public override dispose(): void {
    super.dispose();
    this.geometry.dispose();
  }
}

/** @hime5 effect-three.helpers.sound-cone.defaults */
const CONE_DEFAULTS: Required<ConeOptions> = { innerDivisions: 16, outerDivisions: 2, range: 1 };

export const createSoundConeHelper = (
  sound: ConedSound,
  options: ConeOptions = {},
): SoundConeHelper => new SoundConeHelperImpl(sound, { ...CONE_DEFAULTS, ...options });

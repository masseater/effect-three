import { NOTHING } from "@effect-three/numbers";
import { uniform } from "three/tsl";
import { PointLight } from "three/webgpu";

export class FlashLight extends PointLight {
  public readonly reach = uniform(NOTHING);
}

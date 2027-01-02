import { createUuid } from "@effect-three/math/math";
import { Option } from "effect";

export class Identified {
  #uuid: Option.Option<string> = Option.none();

  public get uuid(): string {
    const known = Option.getOrElse(this.#uuid, () => createUuid(Math.random));
    this.#uuid = Option.some(known);
    return known;
  }

  public set uuid(value: string) {
    this.#uuid = Option.some(value);
  }
}

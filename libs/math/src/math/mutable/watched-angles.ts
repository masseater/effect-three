import { Option } from "effect";

import type { Vec3 } from "#/types.ts";

export class WatchedAngles {
  #x: number;
  #y: number;
  #zz: number;
  #listener: Option.Option<() => void> = Option.none();

  public constructor({ x, y, zz }: Vec3) {
    this.#x = x;
    this.#y = y;
    this.#zz = zz;
  }

  protected listen(listener: () => void): void {
    this.#listener = Option.some(listener);
  }

  protected emit(): void {
    if (Option.isSome(this.#listener)) {
      this.#listener.value();
    }
  }

  protected write({ x, y, zz }: Vec3): void {
    this.#x = x;
    this.#y = y;
    this.#zz = zz;
    this.emit();
  }

  public get x(): number {
    return this.#x;
  }

  public set x(value: number) {
    this.#x = value;
    this.emit();
  }

  public get y(): number {
    return this.#y;
  }

  public set y(value: number) {
    this.#y = value;
    this.emit();
  }

  public get zz(): number {
    return this.#zz;
  }

  public set zz(value: number) {
    this.#zz = value;
    this.emit();
  }
}

import { NOTHING } from "@effect-three/numbers";

export class UseCounter<TItem> {
  readonly #counts = new Map<TItem, number>();

  public change(mixer: TItem, change: number): number {
    const count = (this.#counts.get(mixer) ?? NOTHING) + change;
    this.#counts.set(mixer, count);
    return count;
  }

  public forget(mixer: TItem): void {
    this.#counts.delete(mixer);
  }
}

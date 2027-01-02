import { LAST_OFFSET, NOTHING, STEP } from "@effect-three/numbers";
import { Predicate } from "effect";

export class Partition<TItem> {
  readonly #items: TItem[] = [];
  readonly #places = new Map<TItem, number>();
  #boundary = NOTHING;

  public get boundary(): number {
    return this.#boundary;
  }

  public get size(): number {
    return this.#items.length;
  }

  public get items(): readonly TItem[] {
    return this.#items;
  }

  public has(item: TItem): boolean {
    return this.#places.has(item);
  }

  public isFront(item: TItem): boolean {
    return (this.#places.get(item) ?? this.#items.length) < this.#boundary;
  }

  #place(item: TItem, index: number): void {
    this.#items[index] = item;
    this.#places.set(item, index);
  }

  #swap(item: TItem, index: number): void {
    const other = this.#items[index];
    const place = this.#places.get(item);
    if (Predicate.isNotUndefined(other) && Predicate.isNotUndefined(place)) {
      this.#place(other, place);
      this.#place(item, index);
    }
  }

  public append(item: TItem): void {
    this.#place(item, this.#items.length);
  }

  public moveToFront(item: TItem): void {
    this.#swap(item, this.#boundary);
    this.#boundary += STEP;
  }

  public moveToBack(item: TItem): void {
    this.#boundary -= STEP;
    this.#swap(item, this.#boundary);
  }

  public remove(item: TItem): void {
    if (this.isFront(item)) {
      this.moveToBack(item);
    }
    this.#swap(item, this.#items.length - LAST_OFFSET);
    this.#items.pop();
    this.#places.delete(item);
  }
}

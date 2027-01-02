import { Effect } from "effect";

export const createCanvasElement: Effect.Effect<HTMLCanvasElement> = Effect.sync(() => {
  const canvas = document.createElement("canvas");
  canvas.style.display = "block";
  return canvas;
});

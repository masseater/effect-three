import { CUBE_FACES, MIDPOINT, NOTHING, WHOLE } from "@effect-three/numbers";
import { Array as EffArray, Effect, Option } from "effect";

/** @hime5 effect-three.pixel-match.picture-size */
const SIZE = { side: 32, stripe: 5, slant: 3 } as const;

/** @hime5 effect-three.pixel-match.picture-hue */
const HUE = { step: 47, turn: 360, spread: 60 } as const;

/** @hime5 effect-three.pixel-match.stripe-tops */
const STRIPE_TOPS = EffArray.makeBy(
  Math.ceil(SIZE.side / SIZE.stripe),
  (index) => index * SIZE.stripe,
);

/** @hime5 effect-three.pixel-match.picture-paint */
interface PicturePaint {
  readonly seed: number;
  readonly opacity: number;
}

const paintStripe = (
  pen: CanvasRenderingContext2D,
  top: number,
  { seed, opacity }: PicturePaint,
): Effect.Effect<void> =>
  Effect.sync(() => {
    const hue = (seed * HUE.step + top * SIZE.slant) % HUE.turn;
    pen.fillStyle = `hsl(${String(hue)} 80% 55% / ${String(opacity)})`;
    pen.fillRect(NOTHING, top, SIZE.side, SIZE.stripe);
    pen.fillStyle = `hsl(${String(hue + HUE.spread)} 70% 40%)`;
    pen.fillRect(top, top, SIZE.stripe * SIZE.slant, SIZE.stripe);
  });

export const paintedCanvas = Effect.fn(function* paintedCanvas(
  paint: PicturePaint,
  canvas: HTMLCanvasElement = document.createElement("canvas"),
) {
  canvas.width = SIZE.side;
  canvas.height = SIZE.side;
  const pen = yield* Effect.fromOption(Option.fromNullOr(canvas.getContext("2d")));
  yield* Effect.forEach(STRIPE_TOPS, (top) => paintStripe(pen, top, paint), {
    concurrency: 1,
    discard: true,
  });
  return canvas;
}, Effect.orDie);

const drawPicture = (paint: PicturePaint): Effect.Effect<string> =>
  paintedCanvas(paint).pipe(Effect.map((canvas) => canvas.toDataURL("image/png")));

/** @hime5 effect-three.pixel-match.draw-faces */
const drawFaces = Effect.forEach(
  EffArray.range(NOTHING, CUBE_FACES - WHOLE),
  (seed) => drawPicture({ seed, opacity: WHOLE }),
  { concurrency: 1 },
);

/** @hime5 effect-three.pixel-match.draw-pictures */
const drawPictures = Effect.all(
  {
    solid: drawPicture({ seed: 0, opacity: 1 }),
    sheer: drawPicture({ seed: 0, opacity: MIDPOINT }),
    faces: drawFaces,
  },
  { concurrency: 1 },
);

/** @hime5 effect-three.pixel-match.pictures */
export const PICTURES = await Effect.runPromise(drawPictures);

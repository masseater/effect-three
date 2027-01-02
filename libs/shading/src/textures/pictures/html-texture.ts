import { NOTHING, WHOLE } from "@effect-three/numbers";
import { Option, Predicate } from "effect";

import { MutableTextureCore } from "#/textures/handle-base.ts";
import type { MutableTextureHandle, TextureHandleOptions } from "#/textures/handle-base.ts";

/** @hime5 effect-three.textures.html.options */
interface HtmlTextureOptions extends Omit<TextureHandleOptions, "source" | "width" | "height"> {
  readonly element: HTMLElement;
}

/** @hime5 effect-three.textures.html.handle */
interface HtmlTextureHandle extends MutableTextureHandle {
  readonly kind: "canvas";
  readonly element: HTMLElement;
}

/** @hime5 effect-three.textures.html.paint-board */
interface PaintBoard {
  readonly requestPaint: () => void;
}

/** @hime5 effect-three.textures.html.element-pen */
interface ElementPen {
  readonly drawElementImage: (element: HTMLElement, ...place: readonly number[]) => unknown;
}

const isPaintBoard = Predicate.compose(
  Predicate.isObject,
  (board): board is PaintBoard & typeof board => "requestPaint" in board,
);

const isElementPen = Predicate.compose(
  Predicate.isObject,
  (pen): pen is ElementPen & typeof pen => "drawElementImage" in pen,
);

/** @hime5 effect-three.textures.html.board-style */
const BOARD_STYLE = {
  position: "fixed",
  top: "0",
  left: "0",
  zIndex: "-1",
  pointerEvents: "none",
} as const;

class HtmlTextureCore extends MutableTextureCore<"canvas"> implements HtmlTextureHandle {
  public readonly element: HTMLElement;
  readonly #board: HTMLCanvasElement = document.createElement("canvas");
  readonly #onPaint = (): void => {
    this.#drawElement();
  };

  public constructor({ element, ...options }: HtmlTextureOptions) {
    super("canvas", { mipmaps: false, ...options });
    this.element = element;
    this.source = this.#board;
    this.#hangElement();
    this.#resize();
    this.#board.addEventListener("paint", this.#onPaint);
    if (isPaintBoard(this.#board)) {
      this.#board.requestPaint();
    }
  }

  #hangElement(): void {
    this.#board.setAttribute("content", "drawable");
    Object.assign(this.#board.style, BOARD_STYLE);
    this.element.setAttribute("drawable", "");
    this.#board.append(this.element);
    document.body.append(this.#board);
  }

  #resize(): void {
    const width = Math.max(WHOLE, this.element.offsetWidth);
    const height = Math.max(WHOLE, this.element.offsetHeight);
    if (this.#board.width !== width || this.#board.height !== height) {
      Object.assign(this.#board, { width, height });
    }
    this.setSize(width, height);
  }

  #drawElement(): void {
    this.#resize();
    const { width, height } = this.#board;
    const pen = Option.fromNullOr(this.#board.getContext("2d"));
    if (Option.isSome(pen) && isElementPen(pen.value)) {
      pen.value.clearRect(NOTHING, NOTHING, width, height);
      pen.value.drawElementImage(this.element, NOTHING, NOTHING, width, height);
      this.needsUpdate = true;
    }
  }

  public override dispose(): void {
    this.#board.removeEventListener("paint", this.#onPaint);
    this.#board.remove();
    super.dispose();
  }
}

export const createHtmlTexture = (options: HtmlTextureOptions): HtmlTextureHandle =>
  new HtmlTextureCore(options);

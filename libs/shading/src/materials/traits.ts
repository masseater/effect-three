import { markDefaults } from "./marks.ts";
import type { MaterialMarks } from "./marks.ts";

/** @hime5 effect-three.materials.traits.line-end */
type LineEnd = "butt" | "round" | "square";

/** @hime5 effect-three.materials.traits.line-corner */
type LineCorner = "round" | "bevel" | "miter";

/** @hime5 effect-three.materials.traits.fields */
export interface MaterialTraits extends MaterialMarks {
  readonly name: string;
  readonly userData: Readonly<Record<string, unknown>>;
  readonly visible: boolean;
  readonly allowOverride: boolean;
  readonly alphaToCoverage: boolean;
  readonly dithering: boolean;
  readonly clipIntersection: boolean;
  readonly clipShadows: boolean;
  readonly linewidth: number;
  readonly linecap: LineEnd;
  readonly linejoin: LineCorner;
  readonly wireframeLinewidth: number;
  readonly wireframeLinecap: LineEnd;
  readonly wireframeLinejoin: LineCorner;
}

/** @hime5 effect-three.materials.traits.defaults */
const DEFAULTS: Omit<MaterialTraits, keyof MaterialMarks> = {
  name: "",
  userData: {},
  visible: true,
  allowOverride: true,
  alphaToCoverage: false,
  dithering: false,
  clipIntersection: false,
  clipShadows: false,
  linewidth: 1,
  linecap: "round",
  linejoin: "round",
  wireframeLinewidth: 1,
  wireframeLinecap: "round",
  wireframeLinejoin: "round",
};

const strokeDefaults = ({
  linewidth = DEFAULTS.linewidth,
  linecap = DEFAULTS.linecap,
  linejoin = DEFAULTS.linejoin,
  wireframeLinewidth = DEFAULTS.wireframeLinewidth,
  wireframeLinecap = DEFAULTS.wireframeLinecap,
  wireframeLinejoin = DEFAULTS.wireframeLinejoin,
}: Partial<MaterialTraits>): Pick<
  MaterialTraits,
  | "linewidth"
  | "linecap"
  | "linejoin"
  | "wireframeLinewidth"
  | "wireframeLinecap"
  | "wireframeLinejoin"
> => ({
  linewidth,
  linecap,
  linejoin,
  wireframeLinewidth,
  wireframeLinecap,
  wireframeLinejoin,
});

export const traitDefaults = (options: Partial<MaterialTraits>): MaterialTraits => ({
  ...markDefaults(options),
  ...strokeDefaults(options),
  name: options.name ?? DEFAULTS.name,
  userData: options.userData ?? DEFAULTS.userData,
  visible: options.visible ?? DEFAULTS.visible,
  allowOverride: options.allowOverride ?? DEFAULTS.allowOverride,
  alphaToCoverage: options.alphaToCoverage ?? DEFAULTS.alphaToCoverage,
  dithering: options.dithering ?? DEFAULTS.dithering,
  clipIntersection: options.clipIntersection ?? DEFAULTS.clipIntersection,
  clipShadows: options.clipShadows ?? DEFAULTS.clipShadows,
});

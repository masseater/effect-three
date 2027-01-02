import type { Mat3 } from "#/types.ts";

/** @hime5 effect-three.renderer.tm-mat.aces-in-0 */
const AI0 = 0.59719;

/** @hime5 effect-three.renderer.tm-mat.aces-in-1 */
const AI1 = 0.076;

/** @hime5 effect-three.renderer.tm-mat.aces-in-2 */
const AI2 = 0.0284;

/** @hime5 effect-three.renderer.tm-mat.aces-in-3 */
const AI3 = 0.35458;

/** @hime5 effect-three.renderer.tm-mat.aces-in-4 */
const AI4 = 0.90834;

/** @hime5 effect-three.renderer.tm-mat.aces-in-5 */
const AI5 = 0.13383;

/** @hime5 effect-three.renderer.tm-mat.aces-in-6 */
const AI6 = 0.04823;

/** @hime5 effect-three.renderer.tm-mat.aces-in-7 */
const AI7 = 0.01566;

/** @hime5 effect-three.renderer.tm-mat.aces-in-8 */
const AI8 = 0.83777;

/** @hime5 effect-three.renderer.tm-mat.aces-out-0 */
const AO0 = 1.60475;

/** @hime5 effect-three.renderer.tm-mat.aces-out-1 */
const AO1 = -0.10208;

/** @hime5 effect-three.renderer.tm-mat.aces-out-2 */
const AO2 = -0.00327;

/** @hime5 effect-three.renderer.tm-mat.aces-out-3 */
const AO3 = -0.53108;

/** @hime5 effect-three.renderer.tm-mat.aces-out-4 */
const AO4 = 1.10813;

/** @hime5 effect-three.renderer.tm-mat.aces-out-5 */
const AO5 = -0.07276;

/** @hime5 effect-three.renderer.tm-mat.aces-out-6 */
const AO6 = -0.07367;

/** @hime5 effect-three.renderer.tm-mat.aces-out-7 */
const AO7 = -0.00605;

/** @hime5 effect-three.renderer.tm-mat.aces-out-8 */
const AO8 = 1.07602;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-0 */
const SR0 = 0.6274;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-1 */
const SR1 = 0.0691;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-2 */
const SR2 = 0.0164;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-3 */
const SR3 = 0.3293;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-4 */
const SR4 = 0.9195;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-5 */
const SR5 = 0.088;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-6 */
const SR6 = 0.0433;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-7 */
const SR7 = 0.0113;

/** @hime5 effect-three.renderer.tm-mat.srgb-rec2020-8 */
const SR8 = 0.8956;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-0 */
const RS0 = 1.6605;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-1 */
const RS1 = -0.1246;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-2 */
const RS2 = -0.0182;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-3 */
const RS3 = -0.5876;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-4 */
const RS4 = 1.1329;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-5 */
const RS5 = -0.1006;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-6 */
const RS6 = -0.0728;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-7 */
const RS7 = -0.0083;

/** @hime5 effect-three.renderer.tm-mat.rec2020-srgb-8 */
const RS8 = 1.1187;

/** @hime5 effect-three.renderer.tm-mat.agx-in-0 */
const GI0 = 0.856627153315983;

/** @hime5 effect-three.renderer.tm-mat.agx-in-1 */
const GI1 = 0.137318972929847;

/** @hime5 effect-three.renderer.tm-mat.agx-in-2 */
const GI2 = 0.11189821299995;

/** @hime5 effect-three.renderer.tm-mat.agx-in-3 */
const GI3 = 0.0951212405381588;

/** @hime5 effect-three.renderer.tm-mat.agx-in-4 */
const GI4 = 0.761241990602591;

/** @hime5 effect-three.renderer.tm-mat.agx-in-5 */
const GI5 = 0.0767994186031903;

/** @hime5 effect-three.renderer.tm-mat.agx-in-6 */
const GI6 = 0.0482516061458583;

/** @hime5 effect-three.renderer.tm-mat.agx-in-7 */
const GI7 = 0.101439036467562;

/** @hime5 effect-three.renderer.tm-mat.agx-in-8 */
const GI8 = 0.811302368396859;

/** @hime5 effect-three.renderer.tm-mat.agx-out-0 */
const GO0 = 1.1271005818144368;

/** @hime5 effect-three.renderer.tm-mat.agx-out-1 */
const GO1 = -0.1413297634984383;

/** @hime5 effect-three.renderer.tm-mat.agx-out-2 */
const GO2 = -0.14132976349843826;

/** @hime5 effect-three.renderer.tm-mat.agx-out-3 */
const GO3 = -0.11060664309660323;

/** @hime5 effect-three.renderer.tm-mat.agx-out-4 */
const GO4 = 1.157823702216272;

/** @hime5 effect-three.renderer.tm-mat.agx-out-5 */
const GO5 = -0.11060664309660294;

/** @hime5 effect-three.renderer.tm-mat.agx-out-6 */
const GO6 = -0.016493938717834573;

/** @hime5 effect-three.renderer.tm-mat.agx-out-7 */
const GO7 = -0.016493938717834257;

/** @hime5 effect-three.renderer.tm-mat.agx-out-8 */
const GO8 = 1.2519364065950405;

/** @hime5 effect-three.renderer.tone-mapping.aces-in */
export const ACES_INPUT_MAT: Mat3 = [AI0, AI1, AI2, AI3, AI4, AI5, AI6, AI7, AI8];

/** @hime5 effect-three.renderer.tone-mapping.aces-out */
export const ACES_OUTPUT_MAT: Mat3 = [AO0, AO1, AO2, AO3, AO4, AO5, AO6, AO7, AO8];

/** @hime5 effect-three.renderer.tone-mapping.srgb-to-rec2020 */
export const SRGB_TO_REC2020: Mat3 = [SR0, SR1, SR2, SR3, SR4, SR5, SR6, SR7, SR8];

/** @hime5 effect-three.renderer.tone-mapping.rec2020-to-srgb */
export const REC2020_TO_SRGB: Mat3 = [RS0, RS1, RS2, RS3, RS4, RS5, RS6, RS7, RS8];

/** @hime5 effect-three.renderer.tone-mapping.agx-inset */
export const AGX_INSET_MAT: Mat3 = [GI0, GI1, GI2, GI3, GI4, GI5, GI6, GI7, GI8];

/** @hime5 effect-three.renderer.tone-mapping.agx-outset */
export const AGX_OUTSET_MAT: Mat3 = [GO0, GO1, GO2, GO3, GO4, GO5, GO6, GO7, GO8];

// Standalone JS bundle entry exporting all Crustfuscate modules and synthesized dependencies.
export * from "./utils.js";
export { Pack } from "./pack.js";
export { Container } from "./container.js";
export { BC } from "./bc.js";
export { CFF } from "./cff.js";
export { CompilerMod } from "./compiler.js";
export { Poly } from "./poly.js";
export { Protect } from "./protect.js";
export { Shell, Assemble } from "./shell.js";
export { Squish } from "./squish.js";
export {
  buildDefaultAssets,
  buildS2Flag,
  buildS2Consts,
  buildS2Prefix,
  buildMetaLua,
  buildTemplateLua,
  buildVmLua,
  buildAntitamperLua,
  buildAtMetaLua,
  buildAtCasesLua,
  buildAtErrorsLua,
  exportAssetsAsJsModule,
} from "./assets.js";
export {
  FIXED_WATERMARK,
  SAMPLES,
  PROTECTED_LAYERS,
  generateRandomSeed,
  runProtectedPipeline,
  verifyBuildRoundtrip,
  inspectContainerBytes,
} from "./pipeline.js";

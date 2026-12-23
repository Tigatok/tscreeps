// esbuild injects this binding only into headless and standalone bundles.
// Existing, locally declared variables named debug still take precedence.
export const debug = { watch() {}, pauseIf() {} }

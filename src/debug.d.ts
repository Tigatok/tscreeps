/** Local TScreeps probes. Standalone builds and headless tests use no-ops. */
declare const debug: {
  /** Snapshot these locals at this line. A repeated name replaces its earlier value this tick. */
  watch(values: Record<string, unknown>): void
  /** Snapshot a single value, including nested objects and arrays. */
  watch(name: string, value: unknown): void
  /** Pause this world after the current tick if the condition is true. */
  pauseIf(condition: boolean, reason?: string): void
}

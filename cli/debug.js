// One per world. Keep history out of /state so normal polling stays cheap.
export class WatchHistory {
  #frames = []
  #bytes = 0
  get first() {
    return this.#frames[0]?.tick
  }
  add(frame) {
    const size = Buffer.byteLength(JSON.stringify(frame))
    this.#frames.push({ ...frame, size })
    this.#bytes += size
    while (
      this.#frames.length > 500 ||
      (this.#frames.length > 1 && this.#bytes > 4 * 1024 * 1024)
    ) {
      this.#bytes -= this.#frames.shift().size
    }
  }
  read(tick) {
    const index = tick - this.first
    const frame = this.#frames[index]
    if (!frame) return
    const recent = this.#frames.slice(Math.max(0, index - 39), index + 1)
    const series = frame.rows.map((row) => {
      if (typeof row.value !== 'number') return null
      return recent.map((old) => {
        const item = old.rows.find(
          (other) => other.name === row.name && other.pin === row.pin,
        )
        return typeof item?.value === 'number' ? item.value : null
      })
    })
    return {
      ...frame,
      series,
      first: this.first,
      last: this.#frames.at(-1).tick,
    }
  }
}

export function expression(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 1024)
    throw Error('Enter a JavaScript expression of 1–1,024 characters.')
  return text.trim()
}

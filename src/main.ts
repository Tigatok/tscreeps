// Save a change to the color or label, then open the room in the dashboard.
export function loop() {
  Memory.runs = (Memory.runs ?? 0) + 1
  const spawn = Object.values(Game.spawns)[0]
  if (!spawn) return

  const { x, y } = spawn.pos
  const color = '#77e3bd'
  // Inspect these locals in Watches. Pause on a condition with debug.pauseIf(...).
  debug.watch({ runs: Memory.runs, color, position: { x, y } })
  spawn.room.visual.circle(x, y, {
    radius: 1.5 + (Game.time % 6) / 8,
    fill: 'transparent',
    stroke: color,
    strokeWidth: 0.12,
  })
  spawn.room.visual.text(`Local · tick ${Game.time}`, x, y - 3, {
    color,
    backgroundColor: '#141a25',
    font: 1,
  })
  if (Game.time % 10 === 0)
    console.log('Hello from', spawn.room.name, 'at tick', Game.time)
}

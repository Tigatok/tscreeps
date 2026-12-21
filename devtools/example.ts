// This visual makes it easy to see which tick the game has just run.
// Change the color or label, save, and look at the center of W0N1.
declare global {
  interface Memory {
    runs?: number;
  }
}

export function loop() {
  Memory.runs = (Memory.runs ?? 0) + 1;
  const view = new RoomVisual("W0N1");
  const color = "#61f6cc";
  view.circle(24, 18, {
    radius: 1.4 + (Game.time % 5) / 6,
    fill: "transparent",
    stroke: color,
    strokeWidth: 0.12,
  });
  view.text(`Local · tick ${Game.time}`, 24, 15, {
    font: 1,
    color,
    backgroundColor: "#101318",
    opacity: 1,
  });
  console.log(`Live from tick ${Game.time}`);
  // if (Game.time === 7) throw new Error("Check the stack trace")
}

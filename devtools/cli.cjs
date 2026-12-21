const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

function clientPackage() {
  if (process.env.SCREEPS_NW_PATH) {
    return path.resolve(
      process.env.SCREEPS_NW_PATH.replace(/^~[/\\]/, os.homedir() + path.sep),
    );
  }
  const home = os.homedir();
  const bases = {
    darwin: [path.join(home, "Library/Application Support/Steam")],
    linux: [
      path.join(home, ".local/share/Steam"),
      path.join(home, ".steam/steam"),
    ],
    win32: [
      path.join(
        process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
        "Steam",
      ),
    ],
  };
  return (bases[process.platform] || [])
    .map((base) => path.join(base, "steamapps/common/Screeps/package.nw"))
    .find((file) => fs.existsSync(file));
}

function main([action, ...args]) {
  if (!["serve", "test"].includes(action))
    throw Error("Specify serve or test.");
  const count = action === "test" ? Number(args.shift() ?? 100) : undefined;
  if (
    action === "test" &&
    (!Number.isInteger(count) || count < 1 || count > 10000)
  ) {
    throw Error("Choose a whole number of ticks from 1 to 10000.");
  }
  const entry = path.resolve(args.shift() || "src/main.ts");
  if (args.length || !fs.statSync(entry, { throwIfNoEntry: false })?.isFile()) {
    throw Error("Expected a bot entry file. Default is src/main.ts.");
  }
  if (process.versions.node.split(".")[0] !== "24")
    throw Error("Select Node 24 and run pnpm dev:setup.");
  if (
    !fs.existsSync(
      path.join(
        __dirname,
        "node_modules/@screeps/driver/build/runtime.snapshot.bin",
      ),
    )
  ) {
    throw Error("Local engine not installed. Run pnpm dev:setup with npm 11.");
  }
  if (action === "test") return require("./engine.cjs").test(entry, count);

  const nw = clientPackage();
  if (!nw || !fs.statSync(nw, { throwIfNoEntry: false })?.isFile()) {
    throw Error(
      "Set SCREEPS_NW_PATH to your Steam installation’s package.nw, or use pnpm test:game without a client.",
    );
  }
  const port = Number(process.env.SCREEPS_DEV_PORT ?? 43128);
  if (!Number.isInteger(port) || port < 1024 || port > 65533) {
    throw Error("SCREEPS_DEV_PORT must be an integer between 1024 and 65533.");
  }
  require("./server.cjs").serve({ entry, nw, port });
}
try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}

#!/usr/bin/env node
import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Use the same allowlist in a checkout and in the published package. Never
// copy local credentials, native builds or a contributor's client files.
const { files } = JSON.parse(
  await fs.readFile(path.join(__dirname, "package.json"), "utf8"),
);

async function createProject(projectName, devtools) {
  const targetDir = path.resolve(projectName);

  if (devtools) {
    const entries = await fs.readdir(targetDir).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    if (entries.length) {
      throw new Error("Choose an empty directory for a new DevTools project.");
    }
  }

  // Create project directory
  await fs.mkdir(targetDir, { recursive: true });

  // Copy template files
  await copyTemplate(targetDir, path.basename(targetDir));
  if (devtools) await addDevTools(targetDir);

  console.log(`✅ Created ${projectName}`);
  console.log(`\nNext steps:`);
  console.log(`  cd ${projectName}`);
  console.log(`  pnpm install`);
  if (devtools) {
    console.log("  # Use Node 24 and npm 11 with native build tools");
    console.log("  pnpm dev:setup   # Install the local engine once");
    console.log("  pnpm test:game   # Run 100 ticks without Steam");
    console.log(
      "  pnpm dev         # Open the printed URL with Screeps World installed",
    );
    return;
  }
  console.log(`  cp .env.example .env`);
  console.log(`  cp .screeps.json.example .screeps.json`);
  console.log(
    `  # Edit .env with your Screeps token or username and password for private servers`,
  );
  console.log(`  # Edit .screeps.json if needed`);
  console.log(`  pnpm watch - to compile and upload your code to Screeps.com`);
  console.log(
    `  pnpm watch:ptr - to compile and upload your code to the PTR server`,
  );
  console.log(
    `  pnpm watch:local - to compile and upload your code to your local server`,
  );
}

async function copyTemplate(targetDir, projectName) {
  const template = files.filter((name) => name.startsWith("template/"));
  for (const file of [...template, "README.md"]) {
    const name = file.replace(/^template\//, "").replace(/\.template$/, "");
    const dest = path.join(targetDir, name);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const content = await fs.readFile(path.join(__dirname, file), "utf8");
    await fs.writeFile(
      dest,
      content.replaceAll("{{PROJECT_NAME}}", () => projectName),
    );
  }
}

async function addDevTools(targetDir) {
  await fs.mkdir(path.join(targetDir, "devtools"));
  for (const file of files.filter((name) => name.startsWith("devtools/"))) {
    const dest = file === "devtools/example.ts" ? "src/main.ts" : file;
    await fs.copyFile(path.join(__dirname, file), path.join(targetDir, dest));
  }

  const manifest = path.join(targetDir, "package.json");
  const pkg = JSON.parse(await fs.readFile(manifest, "utf8"));
  Object.assign(pkg.scripts, {
    "dev:setup": "npm --prefix devtools run setup",
    dev: "node devtools/cli.cjs serve",
    "test:game": "node --no-node-snapshot devtools/cli.cjs test",
  });
  await fs.writeFile(manifest, JSON.stringify(pkg, null, 2) + "\n");
  await fs.writeFile(path.join(targetDir, ".nvmrc"), "24.21.0\n");
}

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const projectName =
  args.find((arg) => arg !== "--devtools") || "my-screeps-bot";
createProject(projectName, args.includes("--devtools")).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

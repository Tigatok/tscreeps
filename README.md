# Create Screeps TypeScript Starter

Modern TypeScript starter template for [Screeps MMO](https://screeps.com/) with esbuild and hot reloading.

## Requirements

- [Node.js](https://nodejs.org/) v22+ and pnpm for the standard starter
- For local DevTools, use Node 24 with npm 11, pnpm, Git, Python 3 and native C++ build tools

## Try a bot locally with DevTools

Use `--devtools` when creating a new project to get a temporary world, live reload, a tick debugger and a headless test runner. The flag is available from this checkout ahead of the next npm release. Start in the starter repository and choose a new or empty directory.

```bash
node index.js ../my-local-bot --devtools
cd ../my-local-bot
pnpm install
pnpm dev:setup     # Build the local engine once
pnpm test:game     # Run 100 ticks without a game client
pnpm dev           # Start the dashboard with Screeps World installed
```

Open [127.0.0.1:43128](http://127.0.0.1:43128). Pause, change the color in `src/main.ts`, save and click **Step**. Inspect **Console & Memory** or click **Reset world** for a fresh start. Ctrl+C discards the session.

The GUI uses your own Steam installation of Screeps World. The client proxy checks the game version online. The local commands need no Docker, MMO credentials or Steam API key. See `devtools/README.md` in the generated project for custom paths, ports and testing an existing bot.

## Quick start for deployment

The default starter keeps the existing upload workflow. `pnpm watch` targets the MMO. Use `pnpm dev` in a DevTools project for local experiments.

```bash
# Create a new Screeps bot project
pnpm create @tigatok/screeps-ts-starter my-screeps-bot
cd my-screeps-bot

# Install dependencies
pnpm install

# Set up your Screeps access
cp .env.example .env
cp .screeps.json.example .screeps.json

# Set your MMO token in .env before starting automatic uploads
pnpm watch
```

## What's Included

- **⚡ Fast builds** with esbuild
- **🔥 Hot reload** - automatically uploads on file changes
- **📁 Local development** with optional DevTools or a separate private server
- **🎯 Modern TypeScript** - strict mode with latest features
- **📦 Zero config** - works out of the box
- **🗄️ screeps.json** - Supports screeps.json for easier config
- **🐳 Docker support** - Contains a docker-compose file for running a local server

## Available Scripts

```bash
pnpm build        # Build for production
pnpm upload       # Upload to Screeps servers
pnpm push         # Build + upload
pnpm push:local   # Build + upload to a configured private server
pnpm push:ptr     # Build + upload to PTR server
pnpm watch        # Watch files + auto upload
pnpm watch:local  # Watch files + upload to a configured private server
pnpm watch:ptr    # Watch files + upload to PTR server
```

## Configuration

Update env variables in `.env`:

```env
SCREEPS_BRANCH=default

# Screeps MMO server configuration
SCREEPS_TOKEN=your_token_here

# Only needed if running a local server
SCREEPS_LOCAL_USERNAME=your_username
SCREEPS_LOCAL_PASSWORD=your_password
```

Get your token from [Screeps Account Settings](https://screeps.com/a/#!/account/auth-tokens).

## Running a persistent private server

The Docker setup is separate from DevTools. It persists game data and supports the `watch:local` and `push:local` upload commands.

To run a local Screeps server, ensure you have Docker installed. Copy the server/.env.example to server/.env and replace your steam key and path to nw. Then run:

```bash
cd server && docker-compose up -d
```

## Features

- Modern ES2020+ TypeScript setup
- Automatic bundling with esbuild
- Strict type checking
- Hot reload development workflow
- Support for both MMO and private
- Supports `screeps.json` configuration
- Contains docker-compose for local server

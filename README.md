# novamind

Updated on 2026-03-01.

## Overview

🧠 NovaMind — Open-source AI agent powered by Ollama. CLI + Web UI. Chat history, RAG, function calling, custom personas.

## Tech Stack

- Node.js
- TypeScript
- Docker

Detected source languages:
- TypeScript: 9 files
- Markdown: 1 files
- HTML: 1 files
- CSS: 1 files
- JavaScript: 1 files

## Project Structure

```text
novamind/
- .env.example
- .gitignore
- bin/
- config/
- data/
- docker-compose.yml
- Dockerfile
- docs/
- LICENSE
- node_modules/
- package-lock.json
- package.json
- README.md
- src/
- tests/
- tsconfig.json
```

## Setup and Run

```bash
cd /Users/<user>/Public/Workspace/Projects/novamind
npm install
npm run dev
npm run build
npm run start
```

## Available NPM Scripts

```text
build: tsc
cli: tsx src/cli/index.ts
dev: tsx src/web/server.ts
docker:build: docker compose build
docker:down: docker compose down
docker:up: docker compose up -d
start: node dist/web/server.js
```

## Repository

- This directory is not a Git repository.

## Notes

- This README was generated from current source structure and build metadata.
- Update commands and architecture details if project behavior changes.

## Author

- trung truc
- GitHub: https://github.com/trucuit

# Bingo Champ

Telegram Mini App–style multiplayer Bingo tournament scaffold with a Node.js/Socket.io backend and a Vite/React/Tailwind frontend.

## Project structure

```
bingo-champ/
├── backend/          # Node.js + TypeScript + Socket.io
│   └── src/
│       ├── BingoEngine.ts   # Game loop, rooms, win validation
│       ├── index.ts         # HTTP + Socket.io server
│       └── types.ts
└── frontend/         # Vite + React + Tailwind
    └── src/
        └── App.tsx          # Socket client + 5x5 grid UI
```

## Prerequisites

- **Node.js 18+** and **npm**

## Install dependencies

Open two terminals (or run sequentially):

```bash
# Backend
cd backend
npm install

# Frontend
cd ../frontend
npm install
```

## Run locally

Start the backend first, then the frontend:

```bash
# Terminal 1 — backend (port 3001)
cd backend
npm run dev

# Terminal 2 — frontend (port 5173)
cd frontend
npm run dev
```

Open the app:

- **Default room:** http://localhost:5173
- **Named room & player:** http://localhost:5173?room=tournament-1&name=Alice

Open a second browser tab with a different `name` query param to simulate multiple players in the same room.

## How it works

### Tournament phases (Phase A)

Each room runs a 4-phase lifecycle:

| Phase | Duration | What happens |
|-------|----------|--------------|
| **waiting** | 36s lobby | Players join, prize pool grows, countdown syncs from server |
| **locked** | 3s | Cards dealt, no new joins |
| **live** | until winner | Numbers called every 3s, BINGO claims validated |
| **ended** | 15s | Winner + prize shown, then auto-reset to next lobby |

Socket event `game:phase-changed` broadcasts each transition. Prize pool = `stake × players × (1 - 10% rake)`.

### Backend (`BingoEngine.ts`)

- Manages **rooms** keyed by `roomId` (default: `lobby`).
- When the first player joins, starts an automated loop that calls a **unique random number (1–75) every 3 seconds**.
- Generates standard **5×5 bingo cards** (B/I/N/G/O column ranges, free center).
- Validates **Claim Bingo** against completed **rows, columns, or diagonals**.
- Broadcasts `number:called`, `bingo:validated`, and `game:ended` events via Socket.io.

### Frontend (`App.tsx`)

- Connects to the socket server with `roomId` and `name` from URL query params.
- Highlights called numbers on the player's card (green = marked, purple = free space).
- Shows a rolling list of called numbers and a **Claim Bingo** button.

## Socket events

| Event | Direction | Description |
|-------|-----------|-------------|
| `game:joined` | server → client | Lobby entry + snapshot |
| `game:phase-changed` | server → room | Phase transition (waiting/locked/live/ended) |
| `game:card-dealt` | server → client | Player's bingo card after lock |
| `number:called` | server → room | New number drawn |
| `bingo:claim` | client → server | Player claims a win |
| `bingo:validated` | server → room | Valid win declared |
| `bingo:rejected` | server → client | Invalid claim |
| `game:ended` | server → room | Round finished with prize breakdown |

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | Backend HTTP/Socket.io port |
| `TELEGRAM_BOT_TOKEN` | — | Bot token from @BotFather (required in production) |
| `DEV_MODE` | `false` | Allow browser dev without Telegram auth |
| `VITE_SOCKET_URL` | `http://localhost:3001` | Frontend socket server URL |

## Telegram Mini App

See **[docs/TELEGRAM_SETUP.md](docs/TELEGRAM_SETUP.md)** for the full step-by-step guide:

1. Create a bot with @BotFather
2. Set `TELEGRAM_BOT_TOKEN` in `backend/.env`
3. Tunnel frontend over HTTPS (ngrok)
4. Register the Mini App URL in BotFather
5. Open the app from your bot inside Telegram

## Production build

```bash
cd backend && npm run build && npm start
cd frontend && npm run build && npm run preview
```

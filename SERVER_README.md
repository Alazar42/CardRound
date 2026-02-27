# Card Round Server

Authoritative WebSocket server for Card Round, with the Phaser web client served in production.

## Setup

```bash
npm install
```

## Run Server

```bash
npm run start
```

Dev mode:

```bash
npm run dev
```

Environment variables:

- `PORT` (default 3000)
- `ROOM_SIZE` (default 4)
- `MIN_PLAYERS` (default 2)

## WebSocket

Connect to `ws://<host>:<port>/ws`.

### Lobby flow

Client -> Server:

```json
{ "type": "hello", "name": "PlayerName" }
{ "type": "create_lobby" }
{ "type": "join_lobby", "secret": "AB12CD" }
{ "type": "set_ready", "ready": true }
{ "type": "leave_lobby" }
{ "type": "chat_message", "text": "Hello lobby" }
{ "type": "play_card", "roomId": "room_x", "cardId": "strike" }
```

Server -> Client:

```json
{ "type": "hello_ack", "playerId": "player_x" }
{ "type": "lobby_created", "roomId": "room_x", "secret": "AB12CD" }
{ "type": "lobby_state", "roomId": "room_x", "secret": "AB12CD", "players": [{"id":"player_x","name":"P1","ready":false}], "status": "lobby" }
{ "type": "countdown_tick", "roomId": "room_x", "secondsLeft": 8, "locked": false }
{ "type": "chat_message", "fromId": "player_x", "fromName": "P1", "text": "Hello lobby", "timestamp": 0 }
{ "type": "lobby_left" }
{ "type": "game_start", "roomId": "room_x", "rounds": ["attack", "defense"], "handSize": 10 }
{ "type": "hand", "roomId": "room_x", "cards": [{"id":"strike","power":7,"defense":1}] }
{ "type": "round_start", "roomId": "room_x", "roundIndex": 0, "roundType": "attack", "remainingCards": 10 }
{ "type": "round_result", "roomId": "room_x", "roundIndex": 0, "roundType": "attack", "winnerIds": ["player_x"], "valuesByPlayer": {"player_x": 7}, "scores": {"player_x": 3} }
{ "type": "game_over", "roomId": "room_x", "scores": {"player_x": 15}, "winnerIds": ["player_x"] }
{ "type": "player_chosen", "roomId": "room_x", "playerId": "player_x", "roundIndex": 0 }
{ "type": "player_left", "roomId": "room_x", "playerId": "player_x", "playerName": "P1" }
{ "type": "game_aborted", "roomId": "room_x", "reason": "Player disconnected." }
```

### Rules enforced

- Server is authoritative for hands, round resolution, and scoring.
- Each match has 10 rounds to match the 10-card hand size.
- Server randomizes the 10-round sequence.
- Round scoring: win = 3, tie = 1, lose = 0.
- Trick rounds apply card effects after base points are awarded.
- Countdown begins when all players are ready and there are at least `MIN_PLAYERS`.
- After 5 seconds, players can no longer unready. At 0, the match starts.

### Card catalog

Each player receives the same 10 unique cards, shuffled per player.

Effects supported:

- `steal1`: steal 1 point from the current leader (if possible)
- `swap_points`: swap scores with current leader
- `bonus2`: add 2 points to self

## Health

`GET /health` returns `{ "ok": true }`.

## Web Client

The Phaser client lives in [client](client). Run it separately:

```bash
cd client
npm install
npm run dev
```

By default it connects to `ws://localhost:3000/ws`.

When you build the client (`npm run build` inside client) the server will host the compiled files.

## Docker (Single Container)

Build and run both server and client from one container:

```bash
docker build -t card-round .
docker run -p 3000:3000 card-round
```

Then open http://localhost:3000

## Project Layout

- `src/server.js`: WebSocket server and REST health endpoint.
- `client/`: Phaser client (Vite).
- `client/assets/`: Fonts and splash art.

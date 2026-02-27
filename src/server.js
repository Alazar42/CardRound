const http = require("http");
const express = require("express");
const cors = require("cors");
const WebSocket = require("ws");
const path = require("path");

const PORT = Number(process.env.PORT || 3000);
const ROOM_SIZE = Number(process.env.ROOM_SIZE || 4);
const MIN_PLAYERS = Number(process.env.MIN_PLAYERS || 2);
const HAND_SIZE = 10;
const READY_COUNTDOWN = 10;
const READY_LOCK_SECONDS = 5;
const MAX_CHAT_LENGTH = 200;
const VALID_ROUND_TYPES = ["attack", "defense", "trick", "boost"];

const app = express();
app.use(cors());
const clientDist = path.join(__dirname, "..", "client", "dist");
app.use(express.static(clientDist));
app.get("/health", (_req, res) => res.json({ ok: true }));
app.get("*", (_req, res) => res.sendFile(path.join(clientDist, "index.html")));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: "/ws" });

const clients = new Map();
const rooms = new Map();

function createId(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function createSecret() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let secret = "";
  for (let i = 0; i < 6; i += 1) {
    secret += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return secret;
}

function buildCardCatalog() {
  return [
    { id: "strike", name: "Strike", power: 7, defense: 1 },
    { id: "shield", name: "Shield", power: 2, defense: 8 },
    { id: "trickster", name: "Trickster", power: 4, defense: 4, effect: "steal1" },
    { id: "swapper", name: "Swapper", power: 3, defense: 3, effect: "swap_points" },
    { id: "booster", name: "Booster", power: 5, defense: 2, boost: 2 },
    { id: "guardian", name: "Guardian", power: 1, defense: 9 },
    { id: "sniper", name: "Sniper", power: 8, defense: 0 },
    { id: "tactician", name: "Tactician", power: 6, defense: 5, effect: "bonus2" },
    { id: "wildcard", name: "Wildcard", power: 5, defense: 5 },
    { id: "saboteur", name: "Saboteur", power: 4, defense: 6, effect: "steal1" }
  ];
}

function shuffle(array) {
  const copy = array.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room, payload) {
  room.players.forEach((playerId) => {
    const player = clients.get(playerId);
    if (player) {
      send(player.ws, payload);
    }
  });
}

function broadcastChat(room, payload) {
  broadcast(room, {
    type: "chat_message",
    ...payload
  });
}

function findRoomByPlayer(playerId) {
  const player = clients.get(playerId);
  if (!player || !player.roomId) {
    return null;
  }
  return rooms.get(player.roomId) || null;
}

function randomRounds() {
  const rounds = [];
  for (let i = 0; i < HAND_SIZE; i += 1) {
    const index = Math.floor(Math.random() * VALID_ROUND_TYPES.length);
    rounds.push(VALID_ROUND_TYPES[index]);
  }
  return rounds;
}

function lobbySummary(room) {
  return room.players.map((playerId) => {
    const player = clients.get(playerId);
    return {
      id: playerId,
      name: player ? player.name : "Unknown",
      ready: room.ready.get(playerId) || false
    };
  });
}

function broadcastLobbyState(room) {
  const payload = {
    type: "lobby_state",
    roomId: room.id,
    secret: room.secret,
    hostId: room.hostId,
    players: lobbySummary(room),
    maxPlayers: ROOM_SIZE,
    minPlayers: MIN_PLAYERS,
    status: room.status,
    countdown: room.countdown
      ? {
          secondsLeft: room.countdown.secondsLeft,
          locked: room.countdown.locked
        }
      : null
  };

  broadcast(room, payload);
}

function stopCountdown(room, reason) {
  if (!room.countdown) {
    return;
  }
  clearInterval(room.countdown.timerId);
  room.countdown = null;
  broadcast(room, { type: "countdown_stopped", roomId: room.id, reason });
  broadcastLobbyState(room);
}

function startCountdown(room) {
  if (room.countdown) {
    return;
  }

  room.countdown = {
    secondsLeft: READY_COUNTDOWN,
    locked: false,
    timerId: null
  };

  room.countdown.timerId = setInterval(() => {
    room.countdown.secondsLeft -= 1;
    if (room.countdown.secondsLeft <= READY_LOCK_SECONDS) {
      room.countdown.locked = true;
    }

    broadcast(room, {
      type: "countdown_tick",
      roomId: room.id,
      secondsLeft: room.countdown.secondsLeft,
      locked: room.countdown.locked
    });

    if (room.countdown.secondsLeft <= 0) {
      clearInterval(room.countdown.timerId);
      room.countdown = null;
      startGame(room);
    }
  }, 1000);

  broadcast(room, {
    type: "countdown_started",
    roomId: room.id,
    secondsLeft: READY_COUNTDOWN
  });
  broadcastLobbyState(room);
}

function allReady(room) {
  if (room.players.length < MIN_PLAYERS) {
    return false;
  }
  return room.players.every((playerId) => room.ready.get(playerId));
}

function startGame(room) {
  room.status = "in_progress";
  room.currentRoundIndex = 0;
  room.submissions.clear();
  room.rounds = randomRounds();

  room.players.forEach((playerId) => {
    const player = clients.get(playerId);
    if (!player) {
      return;
    }
    const hand = shuffle(buildCardCatalog());
    player.hand = hand;
    player.played = new Set();

    send(player.ws, {
      type: "game_start",
      roomId: room.id,
      rounds: room.rounds,
      handSize: HAND_SIZE
    });

    send(player.ws, {
      type: "hand",
      roomId: room.id,
      cards: hand
    });
  });

  startRound(room);
}

function startRound(room) {
  const roundType = room.rounds[room.currentRoundIndex];
  room.submissions.clear();

  broadcast(room, {
    type: "round_start",
    roomId: room.id,
    roundIndex: room.currentRoundIndex,
    roundType,
    remainingCards: HAND_SIZE - room.currentRoundIndex
  });
}

function cardValue(card, roundType) {
  if (roundType === "attack") {
    return card.power;
  }
  if (roundType === "defense") {
    return card.defense;
  }
  if (roundType === "boost") {
    return card.power + (card.boost || 0);
  }
  return card.power;
}

function applyTrickEffects(room, playedCards) {
  const ordered = Array.from(playedCards.entries()).sort((a, b) => a[0].localeCompare(b[0]));

  ordered.forEach(([playerId, card]) => {
    if (!card.effect) {
      return;
    }

    if (card.effect === "bonus2") {
      room.scores.set(playerId, (room.scores.get(playerId) || 0) + 2);
      return;
    }

    const leader = Array.from(room.scores.entries()).sort((a, b) => b[1] - a[1])[0];
    if (!leader) {
      return;
    }

    if (card.effect === "steal1") {
      if (leader[0] !== playerId && leader[1] > 0) {
        room.scores.set(leader[0], leader[1] - 1);
        room.scores.set(playerId, (room.scores.get(playerId) || 0) + 1);
      }
      return;
    }

    if (card.effect === "swap_points" && leader[0] !== playerId) {
      const playerScore = room.scores.get(playerId) || 0;
      room.scores.set(playerId, leader[1]);
      room.scores.set(leader[0], playerScore);
    }
  });
}

function resolveRound(room) {
  const roundType = room.rounds[room.currentRoundIndex];
  const playedCards = new Map(room.submissions);

  const valuesByPlayer = {};
  const playedByPlayer = {};
  playedCards.forEach((card, playerId) => {
    valuesByPlayer[playerId] = cardValue(card, roundType);
    playedByPlayer[playerId] = {
      id: card.id,
      name: card.name,
      power: card.power,
      defense: card.defense,
      boost: card.boost || 0,
      effect: card.effect || null
    };
  });

  const sorted = Object.entries(valuesByPlayer).sort((a, b) => b[1] - a[1]);
  const topValue = sorted[0][1];
  const winners = sorted.filter((entry) => entry[1] === topValue).map((entry) => entry[0]);

  if (winners.length === 1) {
    const winnerId = winners[0];
    room.scores.set(winnerId, (room.scores.get(winnerId) || 0) + 3);
  } else {
    winners.forEach((winnerId) => {
      room.scores.set(winnerId, (room.scores.get(winnerId) || 0) + 1);
    });
  }

  if (roundType === "trick") {
    applyTrickEffects(room, playedCards);
  }

  broadcast(room, {
    type: "round_result",
    roomId: room.id,
    roundIndex: room.currentRoundIndex,
    roundType,
    winnerIds: winners,
    valuesByPlayer,
    playedByPlayer,
    scores: Object.fromEntries(room.scores.entries())
  });

  room.currentRoundIndex += 1;

  if (room.currentRoundIndex >= room.rounds.length) {
    const finalScores = Object.fromEntries(room.scores.entries());
    const highestScore = Math.max(...Object.values(finalScores));
    const matchWinners = Object.entries(finalScores)
      .filter((entry) => entry[1] === highestScore)
      .map((entry) => entry[0]);

    room.status = "completed";
    broadcast(room, {
      type: "game_over",
      roomId: room.id,
      scores: finalScores,
      winnerIds: matchWinners
    });
    return;
  }

  startRound(room);
}

function handlePlayCard(player, payload) {
  const room = findRoomByPlayer(player.id);
  if (!room || room.status !== "in_progress") {
    send(player.ws, { type: "error", message: "Room not active." });
    return;
  }

  const cardId = payload.cardId;
  if (!cardId) {
    send(player.ws, { type: "error", message: "cardId is required." });
    return;
  }

  if (room.submissions.has(player.id)) {
    send(player.ws, { type: "error", message: "Card already submitted." });
    return;
  }

  const cardIndex = player.hand.findIndex((card) => card.id === cardId);
  if (cardIndex === -1) {
    send(player.ws, { type: "error", message: "Card not available." });
    return;
  }

  const [card] = player.hand.splice(cardIndex, 1);
  player.played.add(card.id);
  room.submissions.set(player.id, card);

  send(player.ws, {
    type: "card_accepted",
    roomId: room.id,
    cardId
  });

  broadcast(room, {
    type: "player_chosen",
    roomId: room.id,
    playerId: player.id,
    roundIndex: room.currentRoundIndex
  });

  if (room.submissions.size === room.players.length) {
    resolveRound(room);
  }
}

function handleCreateLobby(player) {
  if (player.roomId) {
    send(player.ws, { type: "error", message: "Already in a room." });
    return;
  }

  const roomId = createId("room");
  const secret = createSecret();
  const room = {
    id: roomId,
    secret,
    hostId: player.id,
    players: [player.id],
    rounds: null,
    currentRoundIndex: 0,
    submissions: new Map(),
    scores: new Map([[player.id, 0]]),
    ready: new Map([[player.id, false]]),
    countdown: null,
    status: "lobby"
  };

  rooms.set(roomId, room);
  player.roomId = roomId;

  send(player.ws, {
    type: "lobby_created",
    roomId,
    secret
  });
  broadcastLobbyState(room);
}

function findRoomBySecret(secret) {
  return Array.from(rooms.values()).find((room) => room.secret === secret) || null;
}

function handleJoinLobby(player, payload) {
  if (player.roomId) {
    send(player.ws, { type: "error", message: "Already in a room." });
    return;
  }

  const secret = (payload.secret || "").toString().trim().toUpperCase();
  if (!secret) {
    send(player.ws, { type: "error", message: "secret is required." });
    return;
  }

  const room = findRoomBySecret(secret);
  if (!room) {
    send(player.ws, { type: "error", message: "Lobby not found." });
    return;
  }
  if (room.status !== "lobby") {
    send(player.ws, { type: "error", message: "Lobby already started." });
    return;
  }
  if (room.players.length >= ROOM_SIZE) {
    send(player.ws, { type: "error", message: "Lobby full." });
    return;
  }

  room.players.push(player.id);
  room.scores.set(player.id, 0);
  room.ready.set(player.id, false);
  player.roomId = room.id;

  broadcastChat(room, {
    fromId: "system",
    fromName: "System",
    text: `${player.name} joined the lobby.`,
    timestamp: Date.now()
  });

  send(player.ws, {
    type: "lobby_joined",
    roomId: room.id,
    secret: room.secret
  });
  broadcastLobbyState(room);
}

function handleLeaveLobby(player) {
  const room = findRoomByPlayer(player.id);
  if (!room) {
    send(player.ws, { type: "error", message: "Not in a room." });
    return;
  }

  room.players = room.players.filter((id) => id !== player.id);
  room.scores.delete(player.id);
  room.ready.delete(player.id);
  room.submissions.delete(player.id);
  player.roomId = null;

  broadcastChat(room, {
    fromId: "system",
    fromName: "System",
    text: room.status === "in_progress" ? `${player.name} left the match.` : `${player.name} left the lobby.`,
    timestamp: Date.now()
  });

  broadcast(room, {
    type: "player_left",
    roomId: room.id,
    playerId: player.id,
    playerName: player.name
  });

  if (room.players.length === 0) {
    if (room.countdown) {
      stopCountdown(room, "Lobby empty.");
    }
    send(player.ws, { type: "lobby_left" });
    rooms.delete(room.id);
    return;
  }

  if (room.hostId === player.id) {
    room.hostId = room.players[0];
  }

  if (room.players.length < MIN_PLAYERS && room.countdown) {
    stopCountdown(room, "Not enough players.");
  }

  if (room.status === "in_progress" && room.players.length === 1) {
    const remainingId = room.players[0];
    room.status = "completed";
    broadcast(room, {
      type: "game_over",
      roomId: room.id,
      scores: Object.fromEntries(room.scores.entries()),
      winnerIds: [remainingId]
    });
    return;
  }

  if (room.status === "in_progress" && room.submissions.size >= room.players.length) {
    resolveRound(room);
    return;
  }

  broadcastLobbyState(room);
  send(player.ws, { type: "lobby_left" });
}

function handleChatMessage(player, payload) {
  const room = findRoomByPlayer(player.id);
  if (!room) {
    send(player.ws, { type: "error", message: "Not in a room." });
    return;
  }

  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  if (!text) {
    return;
  }

  const safeText = text.slice(0, MAX_CHAT_LENGTH);
  broadcastChat(room, {
    fromId: player.id,
    fromName: player.name,
    text: safeText,
    timestamp: Date.now()
  });
}

function handleSetReady(player, payload) {
  const room = findRoomByPlayer(player.id);
  if (!room || room.status !== "lobby") {
    send(player.ws, { type: "error", message: "Lobby not active." });
    return;
  }

  const ready = Boolean(payload.ready);
  if (room.countdown && room.countdown.locked && !ready) {
    send(player.ws, { type: "error", message: "Countdown locked. Cannot unready." });
    return;
  }

  room.ready.set(player.id, ready);
  broadcastLobbyState(room);

  if (allReady(room)) {
    startCountdown(room);
  } else if (room.countdown && !room.countdown.locked) {
    stopCountdown(room, "Player unready.");
  }
}

function handlePlayerName(player, payload) {
  if (typeof payload.name === "string" && payload.name.trim()) {
    player.name = payload.name.trim().slice(0, 24);
  }
  send(player.ws, { type: "hello_ack", playerId: player.id, name: player.name });

  const room = findRoomByPlayer(player.id);
  if (room && room.status === "lobby") {
    broadcastLobbyState(room);
  }
}

function abortRoom(room, reason) {
  room.status = "aborted";
  stopCountdown(room, reason);
  broadcast(room, {
    type: "game_aborted",
    roomId: room.id,
    reason
  });
}

function handleDisconnect(player) {
  const room = findRoomByPlayer(player.id);
  if (!room) {
    clients.delete(player.id);
    return;
  }

  room.players = room.players.filter((id) => id !== player.id);
  room.scores.delete(player.id);
  room.ready.delete(player.id);
  room.submissions.delete(player.id);

  broadcastChat(room, {
    fromId: "system",
    fromName: "System",
    text: `${player.name} disconnected.`,
    timestamp: Date.now()
  });

  broadcast(room, {
    type: "player_left",
    roomId: room.id,
    playerId: player.id,
    playerName: player.name
  });

  if (room.players.length === 0) {
    rooms.delete(room.id);
    clients.delete(player.id);
    return;
  }

  if (room.hostId === player.id) {
    room.hostId = room.players[0];
  }

  if (room.status === "in_progress" && room.players.length === 1) {
    const remainingId = room.players[0];
    room.status = "completed";
    broadcast(room, {
      type: "game_over",
      roomId: room.id,
      scores: Object.fromEntries(room.scores.entries()),
      winnerIds: [remainingId]
    });
    return;
  }

  if (room.status === "in_progress" && room.submissions.size >= room.players.length) {
    resolveRound(room);
    return;
  }

  if (room.status === "lobby") {
    if (room.players.length < MIN_PLAYERS && room.countdown) {
      stopCountdown(room, "Not enough players.");
    } else if (!allReady(room) && room.countdown && !room.countdown.locked) {
      stopCountdown(room, "Player disconnected.");
    }
    broadcastLobbyState(room);
  }

  clients.delete(player.id);
}

wss.on("connection", (ws) => {
  const playerId = createId("player");
  const player = {
    id: playerId,
    name: "Player",
    ws,
    roomId: null,
    hand: [],
    played: new Set()
  };

  clients.set(playerId, player);
  send(ws, { type: "hello_ack", playerId });

  ws.on("message", (data) => {
    let payload = null;
    try {
      payload = JSON.parse(data.toString());
    } catch (error) {
      send(ws, { type: "error", message: "Invalid JSON payload." });
      return;
    }

    if (!payload || typeof payload.type !== "string") {
      send(ws, { type: "error", message: "Invalid message format." });
      return;
    }

    if (payload.type === "hello") {
      handlePlayerName(player, payload);
      return;
    }

    if (payload.type === "create_lobby") {
      handleCreateLobby(player);
      return;
    }

    if (payload.type === "join_lobby") {
      handleJoinLobby(player, payload);
      return;
    }

    if (payload.type === "set_ready") {
      handleSetReady(player, payload);
      return;
    }

    if (payload.type === "leave_lobby") {
      handleLeaveLobby(player);
      return;
    }

    if (payload.type === "chat_message") {
      handleChatMessage(player, payload);
      return;
    }

    if (payload.type === "play_card") {
      handlePlayCard(player, payload);
      return;
    }

    send(ws, { type: "error", message: `Unknown type: ${payload.type}` });
  });

  ws.on("close", () => handleDisconnect(player));
  ws.on("error", () => handleDisconnect(player));
});

server.listen(PORT, () => {
  console.log(`Card Round server listening on port ${PORT}`);
});

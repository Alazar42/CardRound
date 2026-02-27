const state = {
  wsStatus: "disconnected",
  playerId: null,
  playerName: getStoredName(),
  lobby: null,
  rounds: [],
  roundIndex: null,
  roundType: null,
  hand: [],
  scores: {},
  lastResult: null,
  roundHistory: [],
  readyToggle: false,
  cardLocked: false,
  chatMessages: [],
  logMessages: [],
  pendingCardId: null,
  pendingCard: null,
  roundSignal: null,
  chosenPlayers: {},
  abortReason: null,
  toast: null
};

let socket = null;
let reconnectTimer = null;
let toastTimer = null;
const listeners = new Set();

function getWebSocketUrl() {
  if (typeof window === "undefined") {
    return "ws://localhost:3000/ws";
  }
  if (import.meta && import.meta.env && import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }
  const isLocalhost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const host = isLocalhost && window.location.port !== "3000" ? "localhost:3000" : window.location.host;
  return `${protocol}://${host}/ws`;
}

function getStoredName() {
  if (typeof window === "undefined") {
    return "Player";
  }
  return window.localStorage.getItem("cardRoundName") || "Player";
}

function setStoredName(name) {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem("cardRoundName", name);
}

function notify() {
  listeners.forEach((listener) => listener({ ...state }));
}

export function subscribe(listener) {
  listeners.add(listener);
  listener({ ...state });
  return () => listeners.delete(listener);
}

export function setState(patch) {
  Object.assign(state, patch);
  notify();
}

export function getState() {
  return { ...state };
}

export function connect() {
  if (socket) {
    socket.close();
  }

  setState({ wsStatus: "connecting" });
  socket = new WebSocket(getWebSocketUrl());

  socket.addEventListener("open", () => {
    setState({ wsStatus: "connected" });
    send("hello", { name: state.playerName });
  });

  socket.addEventListener("close", () => {
    setState({
      wsStatus: "disconnected",
      lobby: null,
      rounds: [],
      roundIndex: null,
      roundType: null,
      hand: [],
      scores: {},
      lastResult: null,
      readyToggle: false,
      cardLocked: false,
      chatMessages: [],
      logMessages: [],
      pendingCardId: null,
      pendingCard: null,
      roundSignal: null,
      chosenPlayers: {},
      abortReason: null,
      toast: null,
      roundHistory: []
    });

    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }
    reconnectTimer = setTimeout(() => connect(), 2000);
  });

  socket.addEventListener("message", (event) => {
    let payload = null;
    try {
      payload = JSON.parse(event.data);
    } catch (error) {
      appendLog("Bad message from server.");
      return;
    }

    switch (payload.type) {
      case "hello_ack":
        if (payload.playerId) {
          setState({ playerId: payload.playerId });
        }
        break;
      case "lobby_created":
      case "lobby_joined":
      case "lobby_state":
        if (payload.roomId) {
          setState({
            lobby: mergeLobby(state.lobby, payload)
          });
        }
        if (payload.players && state.playerId) {
          const me = payload.players.find((item) => item.id === state.playerId);
          if (me) {
            setState({ readyToggle: me.ready });
          }
        }
        if (payload.type === "lobby_created" || payload.type === "lobby_joined") {
          setState({ chatMessages: [], logMessages: [], readyToggle: false });
        }
        break;
      case "lobby_left":
        setState({
          lobby: null,
          readyToggle: false,
          chatMessages: [],
          logMessages: [],
          rounds: [],
          roundIndex: null,
          roundType: null,
          hand: [],
          scores: {},
          lastResult: null,
          roundHistory: [],
          cardLocked: false,
          pendingCardId: null,
          pendingCard: null,
          roundSignal: null,
          chosenPlayers: {},
          abortReason: null,
          toast: null,
          roundHistory: []
        });
        break;
      case "chat_message":
        setState({ chatMessages: [...state.chatMessages, payload] });
        break;
      case "countdown_tick":
        setState({
          lobby: state.lobby
            ? {
                ...state.lobby,
                countdown: {
                  secondsLeft: payload.secondsLeft,
                  locked: payload.locked
                }
              }
            : state.lobby
        });
        break;
      case "countdown_stopped":
        setState({
          lobby: state.lobby ? { ...state.lobby, countdown: null } : state.lobby
        });
        break;
      case "game_start":
        setState({
          rounds: payload.rounds || [],
          roundIndex: 0,
          roundType: payload.rounds ? payload.rounds[0] : null,
          scores: {},
          lastResult: null,
          roundHistory: [],
          cardLocked: false,
          pendingCardId: null,
          pendingCard: null,
          roundSignal: null,
          lobby: state.lobby ? { ...state.lobby, status: "in_progress" } : state.lobby
        });
        appendLog("Match started.");
        break;
      case "hand":
        setState({ hand: payload.cards || [] });
        break;
      case "round_start":
        setState({
          roundIndex: payload.roundIndex,
          roundType: payload.roundType,
          cardLocked: false,
          pendingCardId: null,
          pendingCard: null,
          roundSignal: null,
          chosenPlayers: {},
          abortReason: null,
          toast: null
        });
        appendLog(`Round ${payload.roundIndex + 1} started.`);
        break;
      case "round_result":
        setState({
          scores: payload.scores || {},
          lastResult: payload,
          roundHistory: [...state.roundHistory, payload],
          cardLocked: true,
          pendingCardId: null,
          pendingCard: null,
          chosenPlayers: {},
          abortReason: null,
          toast: null
        });
        removePlayedCard(payload);
        setRoundSignal(payload);
        appendLog("Round resolved.");
        break;
      case "card_accepted":
        setState({
          cardLocked: true,
          pendingCardId: payload.cardId
        });
        break;
      case "player_chosen":
        setState({
          chosenPlayers: {
            ...state.chosenPlayers,
            [payload.playerId]: true
          }
        });
        break;
      case "game_over":
        setState({
          scores: payload.scores || {},
          lastResult: payload,
          lobby: state.lobby ? { ...state.lobby, status: "completed" } : state.lobby,
          roundSignal: null
        });
        appendLog("Match completed.");
        break;
      case "game_aborted":
        appendLog(payload.reason || "Game aborted.");
        setState({
          lobby: state.lobby ? { ...state.lobby, status: "aborted" } : state.lobby,
          abortReason: payload.reason || "Game aborted.",
          toast: payload.reason || "Game aborted."
        });
        break;
      case "player_left":
        setState({
          lobby: state.lobby
            ? {
                ...state.lobby,
                players: (state.lobby.players || []).filter((player) => player.id !== payload.playerId)
              }
            : state.lobby
        });
        appendLog(payload.playerName ? `${payload.playerName} left the match.` : "Player left the match.");
        break;
      case "error":
        if (payload.message !== "Card not available.") {
          appendLog(payload.message || "Server error.");
          showToast(payload.message || "Server error.");
        }
        break;
      default:
        break;
    }
  });
}

function mergeLobby(current, payload) {
  const prev = current || {};
  return {
    ...prev,
    roomId: payload.roomId || prev.roomId,
    secret: payload.secret || prev.secret,
    hostId: payload.hostId || prev.hostId,
    players: payload.players || prev.players,
    maxPlayers: payload.maxPlayers || prev.maxPlayers,
    minPlayers: payload.minPlayers || prev.minPlayers,
    status: payload.status || prev.status,
    countdown: payload.countdown || null
  };
}

function appendLog(text) {
  setState({
    logMessages: [...state.logMessages, { text, timestamp: Date.now() }]
  });
}

function showToast(message) {
  if (!message) {
    return;
  }
  setState({ toast: message });
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(() => {
    setState({ toast: null });
  }, 2800);
}

function setRoundSignal(payload) {
  const signalId = Date.now();
  setState({ roundSignal: { ...payload, signalId } });
  setTimeout(() => {
    if (state.roundSignal && state.roundSignal.signalId === signalId) {
      setState({ roundSignal: null });
    }
  }, 2200);
}

function removePlayedCard(payload) {
  if (state.pendingCardId) {
    setState({
      hand: state.hand.filter((card) => card.id !== state.pendingCardId)
    });
    return;
  }
  if (payload.playedByPlayer && state.playerId) {
    const playedCard = payload.playedByPlayer[state.playerId];
    if (playedCard && playedCard.id) {
      setState({ hand: state.hand.filter((card) => card.id !== playedCard.id) });
    }
  }
}

export function send(type, data = {}) {
  if (!socket || state.wsStatus !== "connected") {
    return;
  }
  socket.send(JSON.stringify({ type, ...data }));
}

export function updateName(name) {
  if (!name) {
    return;
  }
  setState({ playerName: name });
  setStoredName(name);
  if (state.wsStatus === "connected") {
    send("hello", { name });
  }
}

export function createLobby() {
  send("create_lobby");
}

export function joinLobby(secret) {
  send("join_lobby", { secret: (secret || "").trim().toUpperCase() });
}

export function leaveLobby() {
  send("leave_lobby");
}

export function rematch() {
  send("leave_lobby");
  setTimeout(() => send("create_lobby"), 150);
}

export function toggleReady() {
  send("set_ready", { ready: !state.readyToggle });
}

export function playCard(cardId, cardData) {
  if (!cardId || state.cardLocked || !state.lobby || state.lobby.status !== "in_progress") {
    return;
  }
  setState({
    pendingCardId: cardId,
    pendingCard: cardData,
    cardLocked: true,
    hand: state.hand.filter((card) => card.id !== cardId)
  });
  send("play_card", { cardId });
}

export function sendChat(text) {
  const message = (text || "").trim();
  if (!message) {
    return;
  }
  send("chat_message", { text: message });
}

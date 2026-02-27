import Phaser from "phaser";
import { subscribe, updateName, createLobby, joinLobby, toggleReady, leaveLobby, sendChat, rematch } from "../store.js";

export class LobbyScene extends Phaser.Scene {
  constructor() {
    super("Lobby");
    this.unsubscribe = null;
    this.overlay = null;
  }

  create() {
    this.cameras.main.setBackgroundColor("#1a1410");

    this.createOverlay();
    this.unsubscribe = subscribe((state) => this.renderState(state));

    this.events.once("shutdown", () => {
      if (this.unsubscribe) {
        this.unsubscribe();
      }
      if (this.overlay) {
        this.overlay.remove();
      }
    });
  }

  createOverlay() {
    const root = document.getElementById("root");
    this.overlay = document.createElement("div");
    this.overlay.className = "ui-overlay";
    this.overlay.innerHTML = `
      <div class="ui-panel lobby-panel">
        <div class="lobby-hero">
          <div>
            <div class="lobby-kicker">Main Menu</div>
            <div class="lobby-title">Card Round</div>
            <div class="lobby-subtitle">Forge a table, share a secret, and duel in the fortune hall.</div>
          </div>
          <div class="lobby-status">
            <div class="ui-pill" id="lobby-status">Disconnected</div>
            <div class="ui-pill" id="countdown">Waiting...</div>
          </div>
        </div>

        <div class="lobby-grid">
          <div class="lobby-card">
            <div class="ui-subtitle">Your Name</div>
            <div class="ui-row">
              <input class="ui-input" id="name-input" placeholder="Your name" />
              <button class="ui-button" id="name-update">Update</button>
            </div>
            <div class="lobby-actions">
              <button class="ui-button primary" id="create-lobby">Create Lobby</button>
              <button class="ui-button" id="ready-toggle">Ready</button>
              <button class="ui-button ghost" id="leave-lobby">Leave</button>
            </div>
          </div>
          <div class="lobby-card">
            <div class="ui-subtitle">Join With Secret</div>
            <div class="ui-row">
              <input class="ui-input" id="secret-input" placeholder="Enter secret" />
              <button class="ui-button" id="join-lobby">Join</button>
            </div>
            <div class="lobby-secret" id="secret-section">
              <div class="lobby-secret-label">Lobby Secret</div>
              <div class="ui-secret-row">
                <span id="secret-value">----</span>
                <button class="ui-button ghost" id="secret-copy">Copy</button>
              </div>
            </div>
          </div>
        </div>

        <div class="lobby-grid">
          <div class="lobby-card">
            <div class="ui-subtitle">Players</div>
            <div class="ui-players" id="player-list"></div>
          </div>
          <div class="lobby-card">
            <div class="ui-subtitle">Match Controls</div>
            <div class="lobby-controls" id="lobby-controls">
              <div class="lobby-hint">Ready up to begin the countdown.</div>
              <button class="ui-icon-button" id="chat-toggle" aria-label="Toggle chat">Chat</button>
              <button class="ui-button" id="rematch">Rematch</button>
            </div>
          </div>
        </div>

        <div class="ui-section ui-chat-panel" id="chat-panel">
          <div class="ui-subtitle">Chat</div>
          <div class="ui-chat-list" id="chat-list"></div>
          <div class="ui-row">
            <input class="ui-input" id="chat-input" placeholder="Message" />
            <button class="ui-button" id="chat-send">Send</button>
          </div>
          <div class="ui-subtitle">Match Log</div>
          <div class="ui-log" id="log-list"></div>
        </div>
      </div>
      <div class="ui-toast" id="lobby-toast"></div>
    `;

    root.appendChild(this.overlay);

    const nameInput = this.overlay.querySelector("#name-input");
    const secretInput = this.overlay.querySelector("#secret-input");
    const nameButton = this.overlay.querySelector("#name-update");
    const createButton = this.overlay.querySelector("#create-lobby");
    const joinButton = this.overlay.querySelector("#join-lobby");
    const readyButton = this.overlay.querySelector("#ready-toggle");
    const leaveButton = this.overlay.querySelector("#leave-lobby");
    const chatInput = this.overlay.querySelector("#chat-input");
    const chatSend = this.overlay.querySelector("#chat-send");
    const chatToggle = this.overlay.querySelector("#chat-toggle");
    const chatPanel = this.overlay.querySelector("#chat-panel");
    const secretCopy = this.overlay.querySelector("#secret-copy");
    const rematchButton = this.overlay.querySelector("#rematch");

    nameButton.addEventListener("click", () => updateName(nameInput.value));
    createButton.addEventListener("click", () => createLobby());
    joinButton.addEventListener("click", () => joinLobby(secretInput.value));
    readyButton.addEventListener("click", () => toggleReady());
    leaveButton.addEventListener("click", () => leaveLobby());
    rematchButton.addEventListener("click", () => rematch());
    chatSend.addEventListener("click", () => {
      sendChat(chatInput.value);
      chatInput.value = "";
    });
    chatInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        sendChat(chatInput.value);
        chatInput.value = "";
      }
    });
    secretCopy.addEventListener("click", () => {
      const value = this.overlay.querySelector("#secret-value").textContent || "";
      if (value && value !== "----") {
        navigator.clipboard.writeText(value).catch(() => null);
      }
    });
    chatToggle.addEventListener("click", () => {
      chatPanel.classList.toggle("open");
    });
  }

  renderState(state) {
    if (!this.overlay) {
      return;
    }

    if (state.lobby && state.lobby.status === "in_progress") {
      this.scene.start("Game");
      return;
    }

    const nameInput = this.overlay.querySelector("#name-input");
    if (nameInput && nameInput.value !== state.playerName) {
      nameInput.value = state.playerName || "";
    }

    const statusEl = this.overlay.querySelector("#lobby-status");
    statusEl.textContent = state.wsStatus;

    const readyButton = this.overlay.querySelector("#ready-toggle");
    readyButton.textContent = state.readyToggle ? "Not Ready" : "Ready";

    const countdownEl = this.overlay.querySelector("#countdown");
    if (state.lobby && state.lobby.countdown) {
      const lockHint = state.lobby.countdown.locked ? "Locked" : "Unlock";
      countdownEl.textContent = `${state.lobby.countdown.secondsLeft}s (${lockHint})`;
    } else {
      countdownEl.textContent = "Waiting...";
    }

    const secretValue = this.overlay.querySelector("#secret-value");
    secretValue.textContent = state.lobby?.secret || "----";

    const inLobby = !!state.lobby;
    const secretSection = this.overlay.querySelector("#secret-section");
    if (secretSection) {
      secretSection.style.display = inLobby ? "grid" : "none";
    }
    const lobbyControls = this.overlay.querySelector("#lobby-controls");
    if (lobbyControls) {
      lobbyControls.style.display = inLobby ? "grid" : "none";
    }

    const players = this.overlay.querySelector("#player-list");
    players.innerHTML = "";
    (state.lobby?.players || []).forEach((player) => {
      const item = document.createElement("div");
      item.className = `ui-player ${player.ready ? "ready" : ""}`;
      item.textContent = `${player.name}${player.id === state.lobby?.hostId ? " (Host)" : ""}`;
      players.appendChild(item);
    });

    const chatList = this.overlay.querySelector("#chat-list");
    chatList.innerHTML = "";
    state.chatMessages.slice(-30).forEach((message) => {
      const entry = document.createElement("div");
      entry.className = "ui-chat-item";
      entry.textContent = `${message.fromName || "Unknown"}: ${message.text}`;
      chatList.appendChild(entry);
    });

    const logList = this.overlay.querySelector("#log-list");
    logList.innerHTML = "";
    state.logMessages.slice(-12).forEach((entry) => {
      const item = document.createElement("div");
      item.className = "ui-log-item";
      item.textContent = entry.text;
      logList.appendChild(item);
    });

    const toast = this.overlay.querySelector("#lobby-toast");
    if (toast) {
      if (state.toast) {
        toast.textContent = state.toast;
        toast.classList.add("show");
      } else {
        toast.textContent = "";
        toast.classList.remove("show");
      }
    }
  }
}

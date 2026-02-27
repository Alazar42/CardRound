import Phaser from "phaser";
import { ROUND_LABELS, buildSeatOrder } from "../constants.js";
import { subscribe, playCard, sendChat, leaveLobby, rematch } from "../store.js";

export class GameScene extends Phaser.Scene {
  constructor() {
    super("Game");
    this.unsubscribe = null;
    this.overlay = null;
    this.seatLayer = null;
    this.handLayer = null;
    this.fxLayer = null;
    this.roundText = null;
    this.signalText = null;
    this.signalRing = null;
    this.signalId = null;
    this.lastWinnerSignalId = null;
    this.roundBanner = null;
    this.roundStartText = null;
    this.roundStartSubtext = null;
    this.lastRoundStartIndex = null;
    this.lastRoundResultAt = null;
    this.roundPromptTimer = null;
    this.lastThrowAt = 0;
    this.pendingSignalId = null;
    this.dropZone = null;
    this.cardModal = null;
    this.cardModalTitle = null;
    this.cardModalBody = null;
    this.state = null;
    this.layoutData = null;
  }

  create() {
    this.cameras.main.setBackgroundColor("#140f0c");
    this.input.dragDistanceThreshold = 6;

    this.deskShape = this.add.graphics();
    this.deskBorder = this.add.graphics();
    this.deskGlow = this.add.graphics();

    this.roundText = this.add.text(0, 0, "Round", {
      fontFamily: "Pixelify Sans",
      fontSize: "22px",
      color: "#f7d9a5"
    }).setOrigin(0.5);


    this.signalText = this.add.text(0, 0, "", {
      fontFamily: "Pixelify Sans",
      fontSize: "16px",
      color: "#f7d9a5"
    }).setOrigin(0.5).setVisible(false);

    this.roundBanner = this.add.text(0, 0, "", {
      fontFamily: "Pixelify Sans",
      fontSize: "20px",
      color: "#f7d9a5"
    }).setOrigin(0.5).setAlpha(0).setDepth(20);

    this.roundStartText = this.add.text(0, 0, "", {
      fontFamily: "Pixelify Sans",
      fontSize: "26px",
      color: "#f7d9a5"
    }).setOrigin(0.5).setAlpha(0).setDepth(20);

    this.roundStartSubtext = this.add.text(0, 0, "Choose your card", {
      fontFamily: "Pixelify Sans",
      fontSize: "14px",
      color: "#c7b299"
    }).setOrigin(0.5).setAlpha(0).setDepth(20);

    this.signalRing = this.add.graphics();
    this.dropZone = this.add.circle(0, 0, 34, 0xd4a046, 0.15).setStrokeStyle(2, 0xd4a046, 0.8).setVisible(false).setDepth(10);

    this.seatLayer = this.add.container(0, 0);
    this.handLayer = this.add.container(0, 0).setDepth(5);
    this.fxLayer = this.add.container(0, 0).setDepth(8);
    this.handTray = this.add.graphics().setDepth(1);

    this.createOverlay();
    this.layout();

    this.scale.on("resize", () => this.layout());

    this.unsubscribe = subscribe((state) => this.renderState(state));

    this.events.once("shutdown", () => {
      if (this.unsubscribe) {
        this.unsubscribe();
      }
      if (this.overlay) {
        this.overlay.remove();
      }
      if (this.roundPromptTimer) {
        clearTimeout(this.roundPromptTimer);
      }
    });
  }

  preload() {
    this.load.svg("icon-sword", "https://api.iconify.design/mdi/sword.svg");
    this.load.svg("icon-shield", "https://api.iconify.design/mdi/shield-outline.svg");
    this.load.image("icon-orb", "https://api.iconify.design/mdi/crystal-ball.png?width=64&height=64");
  }

  layout() {
    const width = this.scale.width;
    const height = this.scale.height;
    const deskWidth = Math.min(width * 0.72, 760);
    const deskHeight = Math.min(height * 0.52, 520);
    const deskX = width / 2 - deskWidth / 2;
    let deskY = height / 2 - deskHeight / 2 - 10;
    const minBottomSpace = 220;
    const bottomSpace = height - (deskY + deskHeight);
    if (bottomSpace < minBottomSpace) {
      deskY -= (minBottomSpace - bottomSpace);
    }
    deskY = Math.max(20, deskY);

    this.layoutData = { width, height, deskWidth, deskHeight, deskX, deskY, trayY: null, trayHeight: null };

    this.drawDesk();
    this.roundText.setPosition(width / 2, deskY + 26);
    this.signalText.setPosition(width / 2, deskY + deskHeight / 2);
    this.roundBanner.setPosition(width / 2, deskY + deskHeight / 2 - 60);
    this.roundStartText.setPosition(width / 2, deskY + deskHeight / 2 - 28);
    this.roundStartSubtext.setPosition(width / 2, deskY + deskHeight / 2 + 4);
    const positions = this.getSeatPositions();
    if (positions.bottom) {
      this.dropZone.setPosition(positions.bottom.x, positions.bottom.y - 10);
    }

    this.renderSeats();
    this.renderHand();
  }

  drawDesk() {
    const { deskX, deskY, deskWidth, deskHeight } = this.layoutData;

    this.deskShape.clear();
    this.deskShape.fillStyle(0x2a1e16, 1);
    this.deskShape.fillRoundedRect(deskX, deskY, deskWidth, deskHeight, 26);

    this.deskBorder.clear();
    this.deskBorder.lineStyle(2, 0x7a5b32, 0.6);
    this.deskBorder.strokeRoundedRect(deskX + 8, deskY + 8, deskWidth - 16, deskHeight - 16, 18);

    this.deskGlow.clear();
    this.deskGlow.lineStyle(1, 0xd4a046, 0.25);
    this.deskGlow.strokeRoundedRect(deskX + 2, deskY + 2, deskWidth - 4, deskHeight - 4, 24);
  }

  drawHandTray(layout) {
    if (!this.layoutData) {
      return;
    }
    const { width, height } = this.layoutData;
    const trayWidth = Math.min(width * 0.94, (layout?.totalWidth || 520) + 80);
    const trayHeight = Math.max(120, Math.round((layout?.cardHeight || 140) + 40));
    const trayX = width / 2 - trayWidth / 2;
    const trayY = height - trayHeight - 18;
    this.layoutData.trayY = trayY;
    this.layoutData.trayHeight = trayHeight;

    this.handTray.clear();
    this.handTray.fillStyle(0x1b1410, 0.9);
    this.handTray.fillRoundedRect(trayX, trayY, trayWidth, trayHeight, 22);
    this.handTray.lineStyle(2, 0x7a5b32, 0.7);
    this.handTray.strokeRoundedRect(trayX + 4, trayY + 4, trayWidth - 8, trayHeight - 8, 18);
    this.handTray.lineStyle(1, 0xd4a046, 0.25);
    this.handTray.strokeRoundedRect(trayX + 10, trayY + 10, trayWidth - 20, trayHeight - 20, 16);

    if (layout) {
      this.handTray.lineStyle(1, 0x5c4028, 0.6);
      layout.slotCenters.forEach((centerX) => {
        const slotX = centerX - layout.cardWidth / 2;
        const slotY = trayY + (trayHeight - layout.cardHeight) / 2;
        this.handTray.strokeRoundedRect(slotX, slotY, layout.cardWidth, layout.cardHeight, 12);
      });
    }
  }

  createOverlay() {
    const root = document.getElementById("root");
    this.overlay = document.createElement("div");
    this.overlay.className = "ui-overlay game-overlay";
    this.overlay.innerHTML = `
      <div class="ui-panel game-panel" id="game-panel">
        <div class="ui-row">
          <div class="ui-pill" id="round-label">Round</div>
          <div class="ui-pill" id="round-remaining">Waiting: 0</div>
          <div class="ui-round-track"><div class="ui-round-fill" id="round-fill"></div></div>
        </div>
        <div class="ui-row end">
          <button class="ui-icon-button" id="game-chat-toggle" aria-label="Toggle chat">Chat</button>
        </div>
        <div class="ui-section ui-chat-panel" id="game-chat-panel">
          <div class="ui-subtitle">Chat</div>
          <div class="ui-chat-list" id="game-chat-list"></div>
          <div class="ui-row">
            <input class="ui-input" id="game-chat-input" placeholder="Message" />
            <button class="ui-button" id="game-chat-send">Send</button>
          </div>
          <div class="ui-subtitle">Log</div>
          <div class="ui-log" id="game-log"></div>
        </div>
        <div class="ui-row end" id="game-actions">
          <button class="ui-button ghost" id="game-leave">Leave</button>
          <button class="ui-button" id="game-rematch">Rematch</button>
        </div>
      </div>
      <div class="ui-panel result-panel" id="game-result">
        <div class="ui-title">Match Result</div>
        <div class="ui-result-text" id="game-result-text">Winner</div>
        <div class="ui-result-summary" id="game-result-summary"></div>
        <div class="ui-result-list" id="game-result-list"></div>
        <div class="ui-row end">
          <button class="ui-button ghost" id="game-back">Back to Lobby</button>
        </div>
      </div>
      <button class="ui-icon-button hud-toggle" id="game-hud-toggle" aria-label="Toggle HUD"></button>
      <div class="ui-panel card-modal" id="card-modal">
        <button class="card-modal-close" id="card-modal-close" aria-label="Close">x</button>
        <div class="card-modal-title" id="card-modal-title">Card</div>
        <div class="card-modal-body" id="card-modal-body"></div>
      </div>
    `;

    root.appendChild(this.overlay);

    const chatInput = this.overlay.querySelector("#game-chat-input");
    const chatSend = this.overlay.querySelector("#game-chat-send");
    const chatToggle = this.overlay.querySelector("#game-chat-toggle");
    const chatPanel = this.overlay.querySelector("#game-chat-panel");
    const leaveButton = this.overlay.querySelector("#game-leave");
    const rematchButton = this.overlay.querySelector("#game-rematch");
    const backButton = this.overlay.querySelector("#game-back");
    const hudToggle = this.overlay.querySelector("#game-hud-toggle");
    const panel = this.overlay.querySelector("#game-panel");
    this.cardModal = this.overlay.querySelector("#card-modal");
    this.cardModalTitle = this.overlay.querySelector("#card-modal-title");
    this.cardModalBody = this.overlay.querySelector("#card-modal-body");
    const cardModalClose = this.overlay.querySelector("#card-modal-close");

    panel.classList.add("collapsed");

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
    leaveButton.addEventListener("click", () => leaveLobby());
    rematchButton.addEventListener("click", () => rematch());
    backButton.addEventListener("click", () => leaveLobby());
    hudToggle.addEventListener("click", () => {
      panel.classList.toggle("collapsed");
    });
    chatToggle.addEventListener("click", () => {
      chatPanel.classList.toggle("open");
    });
    cardModalClose.addEventListener("click", () => this.hideCardModal());
  }

  renderState(state) {
    this.state = state;

    if (!state.lobby || state.lobby.status === "lobby") {
      this.scene.start("Lobby");
      return;
    }

    const label = this.overlay?.querySelector("#round-label");
    if (label) {
      label.textContent = ROUND_LABELS[state.roundType] || "Round";
    }

    const remaining = this.overlay?.querySelector("#round-remaining");
    if (remaining && state.lobby?.players) {
      const chosenCount = Object.keys(state.chosenPlayers || {}).length;
      const waitingCount = Math.max(0, state.lobby.players.length - chosenCount);
      remaining.textContent = `Waiting: ${waitingCount}`;
    }

    if (
      state.lobby?.status === "in_progress" &&
      state.roundIndex !== null &&
      state.roundIndex !== this.lastRoundStartIndex &&
      !state.roundSignal
    ) {
      this.lastRoundStartIndex = state.roundIndex;
      if (this.roundPromptTimer) {
        clearTimeout(this.roundPromptTimer);
        this.roundPromptTimer = null;
      }
      const roundIndex = state.roundIndex;
      const now = Date.now();
      const elapsed = this.lastRoundResultAt ? now - this.lastRoundResultAt : 9999;
      const delay = Math.max(0, 1600 - elapsed);
      this.roundPromptTimer = setTimeout(() => {
        this.roundPromptTimer = null;
        if (this.state?.roundIndex === roundIndex && this.state.lobby?.status === "in_progress") {
          this.showRoundStartPrompt(roundIndex);
        }
      }, delay);
    }

    const fill = this.overlay?.querySelector("#round-fill");
    if (fill && state.rounds.length && state.roundIndex !== null) {
      const progress = Math.min(100, Math.max(0, ((state.roundIndex + 1) / state.rounds.length) * 100));
      fill.style.width = `${progress}%`;
    }

    const chatList = this.overlay?.querySelector("#game-chat-list");
    if (chatList) {
      chatList.innerHTML = "";
      state.chatMessages.slice(-18).forEach((message) => {
        const entry = document.createElement("div");
        entry.className = "ui-chat-item";
        entry.textContent = `${message.fromName || "Unknown"}: ${message.text}`;
        chatList.appendChild(entry);
      });
    }

    const logList = this.overlay?.querySelector("#game-log");
    if (logList) {
      logList.innerHTML = "";
      state.logMessages.slice(-10).forEach((entry) => {
        const item = document.createElement("div");
        item.className = "ui-log-item";
        item.textContent = entry.text;
        logList.appendChild(item);
      });
    }

    const actions = this.overlay?.querySelector("#game-actions");
    if (actions) {
      actions.style.display = state.lobby?.status === "completed" ? "flex" : "none";
    }

    const resultPanel = this.overlay?.querySelector("#game-result");
    if (resultPanel) {
      const isComplete = state.lobby?.status === "completed";
      const isAborted = state.lobby?.status === "aborted";
      resultPanel.style.display = isComplete || isAborted ? "grid" : "none";
      if (isComplete || isAborted) {
        const resultText = this.overlay?.querySelector("#game-result-text");
        const resultSummary = this.overlay?.querySelector("#game-result-summary");
        const resultList = this.overlay?.querySelector("#game-result-list");
        if (resultText) {
          resultText.textContent = isAborted
            ? state.abortReason || "Match aborted."
            : this.getWinnerText(state.lastResult?.winnerIds);
        }
        if (!isAborted && resultSummary) {
          const report = this.buildMatchReport(state);
          const winnerId = report.winnerId;
          const winnerName = winnerId ? report.nameMap[winnerId] || winnerId.slice(-4) : "No winner";
          const wins = winnerId ? report.wins[winnerId] || 0 : 0;
          resultSummary.textContent = `Wins: ${winnerName} (${wins})`;
        } else if (resultSummary) {
          resultSummary.textContent = "";
        }
        if (!isAborted && resultList) {
          const report = this.buildMatchReport(state);
          resultList.innerHTML = "";
          report.leaderboard.forEach((entry) => {
            const row = document.createElement("div");
            row.className = "ui-result-row";
            row.textContent = `${entry.name} - Score ${entry.score} | Wins ${entry.wins}`;
            resultList.appendChild(row);
          });
        } else if (resultList) {
          resultList.innerHTML = "";
        }
      }
    }

    this.renderSeats();
    this.renderHand();
    this.renderSignal();
  }

  renderSeats() {
    if (!this.state || !this.layoutData) {
      return;
    }

    this.seatLayer.removeAll(true);

    const seatOrder = buildSeatOrder(this.state.lobby?.players || [], this.state.playerId);
    const positions = this.getSeatPositions();

    const nameMap = this.getNameMap();

    const activeResult = this.state.roundSignal || null;

    seatOrder.forEach((playerId, index) => {
      const positionKey = ["bottom", "right", "top", "left"][index] || "bottom";
      const position = positions[positionKey];
      const isSelf = playerId === this.state.playerId;
      const winnerId = activeResult?.winnerIds?.[0] || null;
      const isWinner = winnerId && playerId === winnerId;
      const isResolved = !!activeResult;
      const played = activeResult?.playedByPlayer?.[playerId] || null;
      const seatCard = isSelf ? this.state.pendingCard || played : played;
      const chosen = !!this.state.chosenPlayers?.[playerId];

      const seatContainer = this.add.container(position.x, position.y);
      const nameText = this.add.text(0, -60, nameMap[playerId] || playerId.slice(-4), {
        fontFamily: "Pixelify Sans",
        fontSize: "14px",
        color: isSelf ? "#f7d9a5" : "#c7b299"
      }).setOrigin(0.5);

      const statusText = this.add.text(0, -42, chosen ? "Chosen" : "Waiting", {
        fontFamily: "Pixelify Sans",
        fontSize: "11px",
        color: chosen ? "#f7d9a5" : "#7a6a55"
      }).setOrigin(0.5);

      seatContainer.add([nameText, statusText]);

      if (seatCard) {
        seatContainer.add(this.createCardToken(seatCard, isWinner));
      } else if (isResolved || !isSelf || this.state.pendingCard) {
        seatContainer.add(this.createCardBack(isWinner, !isResolved));
      } else {
        seatContainer.add(this.createCardBack(false, true));
      }

      this.seatLayer.add(seatContainer);
    });
  }

  renderHand() {
    if (!this.state || !this.layoutData) {
      return;
    }

    this.handLayer.removeAll(true);

    const { width, height, trayY, trayHeight } = this.layoutData;
    const cards = this.state.hand || [];
    const baseCardWidth = 100;
    const baseCardHeight = 140;
    const baseSpacing = 14;
    const availableWidth = Math.max(280, width - 140);
    const rawWidth = cards.length * baseCardWidth + (cards.length - 1) * baseSpacing;
    const scale = rawWidth > availableWidth ? availableWidth / rawWidth : 1;
    const cardWidth = Math.round(baseCardWidth * scale);
    const cardHeight = Math.round(baseCardHeight * scale);
    const spacing = Math.round(baseSpacing * scale);
    const totalWidth = cards.length * cardWidth + (cards.length - 1) * spacing;
    let startX = width / 2 - totalWidth / 2;
    const y = trayY !== null && trayHeight !== null ? trayY + trayHeight / 2 : height - 88;

    const slotCenters = [];
    for (let index = 0; index < cards.length; index += 1) {
      slotCenters.push(startX + cardWidth / 2 + index * (cardWidth + spacing));
    }
    this.drawHandTray({ totalWidth, cardWidth, cardHeight, slotCenters });

    cards.forEach((card) => {
      const container = this.add.container(startX + cardWidth / 2, y);
      const hitbox = this.add.rectangle(0, 0, cardWidth, cardHeight, 0x000000, 0.001).setOrigin(0.5);
      const body = this.add.rectangle(0, 0, cardWidth, cardHeight, 0xf2e3c8, 1).setStrokeStyle(2, 0x8a5c1b, 0.9);
      const inner = this.add.rectangle(0, 0, cardWidth - 8, cardHeight - 8, 0xf7ecd6, 1).setStrokeStyle(1, 0x9b6a2c, 0.4);
      const banner = this.add.rectangle(0, -cardHeight / 2 + 18, cardWidth - 18, 18, 0x3a2a1a, 0.9).setStrokeStyle(1, 0xd4a046, 0.6);
      const bannerText = this.add.text(0, -cardHeight / 2 + 18, card.name, {
        fontFamily: "Pixelify Sans",
        fontSize: `${Math.max(8, Math.round(10 * scale))}px`,
        color: "#f7d9a5"
      }).setOrigin(0.5);
      const emblem = this.createCenterEmblem(scale);
      const title = this.add.text(0, -cardHeight / 2 + 18, card.name, {
        fontFamily: "Pixelify Sans",
        fontSize: `${Math.max(9, Math.round(12 * scale))}px`,
        color: "#ffffff"
      }).setOrigin(0.5, 0.5);
      const statY = cardHeight / 2 - 24;
      const iconSize = Math.max(6, Math.round(8 * scale));
      const powerIcon = this.createStatIcon("power", iconSize, 0x8a3a1e);
      powerIcon.setPosition(-cardWidth / 2 + 16, statY);
      const powerValue = this.add.text(-cardWidth / 2 + 28, statY, `${card.power}`, {
        fontFamily: "Pixelify Sans",
        fontSize: `${Math.max(8, Math.round(10 * scale))}px`,
        color: "#2a1f16"
      }).setOrigin(0, 0.5);
      const defenseIcon = this.createStatIcon("defense", iconSize, 0x5a4a2a);
      defenseIcon.setPosition(cardWidth / 2 - 26, statY);
      const defenseValue = this.add.text(cardWidth / 2 - 14, statY, `${card.defense}`, {
        fontFamily: "Pixelify Sans",
        fontSize: `${Math.max(8, Math.round(10 * scale))}px`,
        color: "#2a1f16"
      }).setOrigin(0, 0.5);

      container.add([
        hitbox,
        body,
        inner,
        banner,
        bannerText,
        emblem,
        // title,
        powerIcon,
        powerValue,
        defenseIcon,
        defenseValue
      ]);
      container.setSize(cardWidth, cardHeight);
      hitbox.setSize(cardWidth, cardHeight, true);
      hitbox.setInteractive({ useHandCursor: true });

      if (this.state.cardLocked || this.state.pendingCardId === card.id) {
        body.setFillStyle(0xbda88b, 0.6);
        inner.setFillStyle(0xe5d7bc, 0.6);
        hitbox.disableInteractive();
      }

      container.setData("homeX", container.x);
      container.setData("homeY", container.y);
      container.setData("dragging", false);
      container.setData("wasDragged", false);

      this.input.setDraggable(hitbox);

      hitbox.on("dragstart", () => {
        container.setData("dragging", true);
        container.setData("wasDragged", false);
        container.setDepth(50);
        this.dropZone.setVisible(true);
      });

      hitbox.on("drag", (pointer) => {
        container.x = pointer.worldX;
        container.y = pointer.worldY;
        container.setData("wasDragged", true);
      });

      hitbox.on("dragend", () => {
        container.setDepth(0);
        this.dropZone.setVisible(false);
        const dx = container.x - this.dropZone.x;
        const dy = container.y - this.dropZone.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 70) {
          this.animateCardThrow(card, container.x, container.y);
          playCard(card.id, card);
        } else {
          this.tweens.add({
            targets: container,
            x: container.getData("homeX"),
            y: container.getData("homeY"),
            duration: 160,
            ease: "Sine.easeOut"
          });
        }
        container.setData("dragging", false);
      });

      hitbox.on("pointerup", () => {
        if (container.getData("dragging") || container.getData("wasDragged")) {
          return;
        }
        this.showCardModal(card);
      });

      this.handLayer.add(container);
      startX += cardWidth + spacing;
    });
  }

  renderSignal() {
    if (!this.state || !this.state.roundSignal) {
      this.signalText.setVisible(false);
      this.signalRing.clear();
      return;
    }

    if (this.signalId === this.state.roundSignal.signalId) {
      return;
    }

    this.signalId = this.state.roundSignal.signalId;
    this.lastRoundResultAt = Date.now();
    this.animateWinnerCapture();
    this.showRoundBanner();
    this.showRoundChoices();

    const winnerText = this.getWinnerText(this.state.roundSignal.winnerIds);
    this.signalText.setText(`Round resolved - ${winnerText}`);
    this.signalText.setVisible(true);

    this.signalRing.clear();
    this.signalRing.lineStyle(2, 0xd4a046, 0.7);
    this.signalRing.strokeCircle(this.signalText.x, this.signalText.y, 60);

    this.tweens.add({
      targets: this.signalRing,
      alpha: 0,
      scale: 1.2,
      duration: 700,
      yoyo: false,
      onComplete: () => {
        this.signalRing.clear();
        this.signalRing.setAlpha(1);
      }
    });
  }

  showRoundBanner() {
    if (!this.state || !this.state.roundSignal) {
      return;
    }
    const winnerText = this.getWinnerText(this.state.roundSignal.winnerIds);
    const positions = this.getSeatPositions();
    if (positions.bottom) {
      this.roundBanner.setPosition(positions.bottom.x, positions.bottom.y - 110);
    }
    this.roundBanner.setText(winnerText);
    this.roundBanner.setAlpha(0);
    this.tweens.add({
      targets: this.roundBanner,
      alpha: 1,
      y: this.roundBanner.y - 10,
      duration: 240,
      yoyo: true,
      hold: 1200,
      ease: "Sine.easeOut"
    });
  }

  showRoundStartPrompt(roundIndex) {
    if (!this.roundStartText || !this.roundStartSubtext) {
      return;
    }
    const roundNumber = roundIndex + 1;
    this.roundStartText.setText(`Round ${roundNumber}`);
    this.roundStartText.setAlpha(0);
    this.roundStartSubtext.setAlpha(0);

    this.tweens.killTweensOf(this.roundStartText);
    this.tweens.killTweensOf(this.roundStartSubtext);

    const baseTitleY = this.roundStartText.y;
    const baseSubY = this.roundStartSubtext.y;
    this.roundStartText.setY(baseTitleY + 8);
    this.roundStartSubtext.setY(baseSubY + 8);

    this.tweens.add({
      targets: this.roundStartText,
      alpha: 1,
      y: baseTitleY,
      duration: 220,
      ease: "Sine.easeOut",
      yoyo: true,
      hold: 900
    });

    this.tweens.add({
      targets: this.roundStartSubtext,
      alpha: 1,
      y: baseSubY,
      duration: 220,
      ease: "Sine.easeOut",
      delay: 120,
      yoyo: true,
      hold: 900
    });
  }

  showRoundChoices() {
    if (!this.state || !this.state.roundSignal || !this.layoutData) {
      return;
    }

    const entries = Object.entries(this.state.roundSignal.playedByPlayer || {});
    if (!entries.length) {
      return;
    }

    const { deskX, deskY, deskWidth, deskHeight } = this.layoutData;
    const gap = 10;
    const maxWidth = deskWidth - 40;
    const rawCardWidth = Math.min(120, (maxWidth - gap * (entries.length - 1)) / entries.length);
    const cardWidth = Math.max(70, Math.floor(rawCardWidth));
    const cardHeight = Math.floor(cardWidth * 1.25);
    const totalWidth = entries.length * cardWidth + (entries.length - 1) * gap;
    let startX = deskX + deskWidth / 2 - totalWidth / 2 + cardWidth / 2;
    const y = deskY + deskHeight / 2;

    const tokens = [];
    entries.forEach(([playerId, card]) => {
      const token = this.createRoundCard(card, playerId === this.state.roundSignal.winnerIds?.[0], cardWidth, cardHeight);
      token.setPosition(startX, y);
      this.fxLayer.add(token);
      tokens.push(token);
      startX += cardWidth + gap;
    });

    this.tweens.add({
      targets: tokens,
      alpha: 0,
      y: y - 16,
      duration: 320,
      delay: 1400,
      onComplete: () => tokens.forEach((token) => token.destroy())
    });
  }

  animateWinnerCapture() {
    if (!this.state || !this.layoutData || !this.state.roundSignal) {
      return;
    }

    const winnerIds = this.state.roundSignal.winnerIds || [];
    if (this.lastWinnerSignalId === this.state.roundSignal.signalId) {
      return;
    }
    this.lastWinnerSignalId = this.state.roundSignal.signalId;

    const positions = this.getSeatPositions();
    const seatOrder = buildSeatOrder(this.state.lobby?.players || [], this.state.playerId);
    const fallbackSlots = ["bottom", "right", "top", "left"];
    const hasSingleWinner = winnerIds.length === 1;
    const winnerId = hasSingleWinner ? winnerIds[0] : null;
    const winnerIndex = winnerId ? seatOrder.indexOf(winnerId) : -1;
    const winnerKey = ["bottom", "right", "top", "left"][winnerIndex] || "bottom";
    const winnerPos = positions[winnerKey] || { x: this.layoutData.deskX + this.layoutData.deskWidth / 2, y: this.layoutData.deskY + this.layoutData.deskHeight / 2 };
    const centerPos = { x: this.layoutData.deskX + this.layoutData.deskWidth / 2, y: this.layoutData.deskY + this.layoutData.deskHeight / 2 };

    this.fxLayer.removeAll(true);

    Object.entries(this.state.roundSignal.playedByPlayer || {}).forEach(([playerId, card], entryIndex) => {
      const index = seatOrder.indexOf(playerId);
      const positionKey = ["bottom", "right", "top", "left"][index] || fallbackSlots[entryIndex % fallbackSlots.length];
      const startPos = positions[positionKey];
      if (!startPos || !winnerPos) {
        return;
      }

      const token = this.createCardToken(card, playerId === winnerId);
      token.setPosition(startPos.x, startPos.y);
      this.fxLayer.add(token);

      const delay = entryIndex * 80;
      const target = hasSingleWinner ? winnerPos : centerPos;
      if (!hasSingleWinner || playerId !== winnerId) {
        this.tweens.add({
          targets: token,
          x: target.x,
          y: target.y,
          scale: 0.7,
          alpha: 0.2,
          duration: 560,
          delay,
          ease: "Cubic.easeIn",
          onComplete: () => token.destroy()
        });
      } else {
        this.tweens.add({
          targets: token,
          scale: 1.08,
          duration: 240,
          delay,
          yoyo: true,
          repeat: 1,
          onComplete: () => token.destroy()
        });
      }
    });
  }

  createCardToken(card, isWinner) {
    const cardWidth = 110;
    const cardHeight = 140;
    const container = this.add.container(0, 0);
    const body = this.add.rectangle(0, 0, cardWidth, cardHeight, 0x1e1510, 0.95).setStrokeStyle(2, isWinner ? 0xd4a046 : 0x5c4028, 0.8);
    const title = this.add.text(0, -42, card.name, {
      fontFamily: "Pixelify Sans",
      fontSize: "12px",
      color: "#f7d9a5"
    }).setOrigin(0.5);
    const stats = this.add.text(0, 10, `P ${card.power} / D ${card.defense}`, {
      fontFamily: "Pixelify Sans",
      fontSize: "11px",
      color: "#c7b299"
    }).setOrigin(0.5);

    container.add([body, title, stats]);
    return container;
  }

  createMiniCard(card, isWinner) {
    const cardWidth = 70;
    const cardHeight = 90;
    const container = this.add.container(0, 0);
    const body = this.add.rectangle(0, 0, cardWidth, cardHeight, 0x1e1510, 0.9).setStrokeStyle(2, isWinner ? 0xd4a046 : 0x5c4028, 0.7);
    const title = this.add.text(0, -24, card.name, {
      fontFamily: "Pixelify Sans",
      fontSize: "10px",
      color: "#f7d9a5"
    }).setOrigin(0.5);
    const stats = this.add.text(0, 10, `P ${card.power}`, {
      fontFamily: "Pixelify Sans",
      fontSize: "10px",
      color: "#c7b299"
    }).setOrigin(0.5);

    container.add([body, title, stats]);
    return container;
  }

  getSeatPositions() {
    if (!this.layoutData) {
      return {};
    }
    const { deskX, deskY, deskWidth, deskHeight } = this.layoutData;
    return {
      bottom: { x: deskX + deskWidth / 2, y: deskY + deskHeight + 38 },
      top: { x: deskX + deskWidth / 2, y: deskY - 38 },
      left: { x: deskX - 70, y: deskY + deskHeight / 2 },
      right: { x: deskX + deskWidth + 70, y: deskY + deskHeight / 2 }
    };
  }

  createCardBack(isWinner, faded) {
    const cardWidth = 100;
    const cardHeight = 128;
    const container = this.add.container(0, 0);
    const opacity = faded ? 0.45 : 0.8;
    const body = this.add.rectangle(0, 0, cardWidth, cardHeight, 0x2a1e16, opacity).setStrokeStyle(2, isWinner ? 0xd4a046 : 0x5c4028, 0.6);
    const ring = this.add.circle(0, 0, 22, 0x1a1410, opacity).setStrokeStyle(2, 0xd4a046, 0.6);
    const logo = this.add.text(0, 0, "CR", {
      fontFamily: "Pixelify Sans",
      fontSize: "14px",
      color: "#f7d9a5"
    }).setOrigin(0.5);

    container.add([body, ring, logo]);
    return container;
  }

  createRoundCard(card, isWinner, cardWidth = 120, cardHeight = 150) {
    const fontScale = cardWidth / 120;
    const container = this.add.container(0, 0);
    const body = this.add.rectangle(0, 0, cardWidth, cardHeight, 0x1e1510, 0.95).setStrokeStyle(2, isWinner ? 0xd4a046 : 0x5c4028, 0.9);
    const title = this.add.text(0, -50, card.name, {
      fontFamily: "Pixelify Sans",
      fontSize: `${Math.max(9, Math.round(12 * fontScale))}px`,
      color: "#f7d9a5"
    }).setOrigin(0.5);
    const stats = this.add.text(0, 12, `P ${card.power} / D ${card.defense}`, {
      fontFamily: "Pixelify Sans",
      fontSize: `${Math.max(9, Math.round(11 * fontScale))}px`,
      color: "#c7b299"
    }).setOrigin(0.5);

    container.add([body, title, stats]);
    return container;
  }

  animateCardThrow(card, fromX, fromY) {
    if (!this.layoutData) {
      return;
    }
    const positions = this.getSeatPositions();
    const target = positions.bottom;
    if (!target) {
      return;
    }

    const token = this.createCardToken(card, false);
    token.setPosition(fromX, fromY);
    this.fxLayer.add(token);

    this.tweens.add({
      targets: token,
      x: target.x,
      y: target.y,
      scale: 0.8,
      duration: 420,
      ease: "Cubic.easeOut",
      onComplete: () => token.destroy()
    });
    this.lastThrowAt = Date.now();
  }

  showCardModal(card) {
    if (!this.cardModal || !this.cardModalTitle || !this.cardModalBody) {
      return;
    }
    this.cardModalTitle.textContent = card?.name || "Card";
    this.cardModalBody.textContent = this.cardMeaning(card);
    this.cardModal.style.display = "grid";
  }

  hideCardModal() {
    if (this.cardModal) {
      this.cardModal.style.display = "none";
    }
  }

  cardMeaning(card) {
    if (!card || !card.id) {
      return "A relic without a tale.";
    }
    const meanings = {
      strike: "Strike: the blade that ends debates.",
      shield: "Shield: the wall that refuses to fall.",
      trickster: "Trickster: steals from the throne.",
      swapper: "Swapper: rewrites the ledger of fate.",
      booster: "Booster: stokes the ember into blaze.",
      guardian: "Guardian: the vow that outlasts storms.",
      sniper: "Sniper: the quiet shot from the shadows.",
      tactician: "Tactician: wins the war before it starts.",
      wildcard: "Wildcard: balance that breaks the pattern.",
      saboteur: "Saboteur: loosens the enemy's crown."
    };
    return meanings[card.id] || "A relic without a tale.";
  }


  createCenterEmblem(scale) {
    const emblemSize = Math.max(26, Math.round(34 * scale));
    const container = this.add.container(0, 6);
    const ring = this.add.circle(0, 0, emblemSize, 0xd4a046, 0.25).setStrokeStyle(2, 0x7a4d1f, 0.8);
    const core = this.add.circle(0, 0, Math.max(10, emblemSize - 10), 0x2a1f16, 0.85);
    let glyph = null;
    if (this.textures.exists("icon-orb")) {
      glyph = this.add.image(0, 0, "icon-orb");
      const scale = Math.max(0.5, Math.round((emblemSize / 64) * 100) / 100);
      glyph.setScale(scale);
      glyph.setTint(0xf7d9a5);
    } else {
      glyph = this.add.text(0, 0, "CR", {
        fontFamily: "Pixelify Sans",
        fontSize: `${Math.max(10, Math.round(14 * scale))}px`,
        color: "#f7d9a5"
      }).setOrigin(0.5);
    }
    container.add([ring, core, glyph]);
    return container;
  }

  createStatIcon(kind, size, color) {
    const key = kind === "power" ? "icon-sword" : "icon-shield";
    if (this.textures.exists(key)) {
      const icon = this.add.image(0, 0, key);
      icon.setDisplaySize(size * 2, size * 2);
      icon.setTint(color);
      return icon;
    }
    const graphic = this.add.graphics();
    graphic.fillStyle(color, 1);
    graphic.lineStyle(1, 0x1a1410, 0.7);
    if (kind === "power") {
      graphic.fillTriangle(0, -size, size, size, -size, size);
      graphic.fillRect(-2, -size - 6, 4, 6);
      graphic.strokeTriangle(0, -size, size, size, -size, size);
    } else {
      graphic.fillRoundedRect(-size, -size, size * 2, size * 2, 3);
      graphic.fillTriangle(0, size + 3, size, size - 3, -size, size - 3);
      graphic.strokeRoundedRect(-size, -size, size * 2, size * 2, 3);
    }
    return graphic;
  }

  getNameMap() {
    const map = {};
    (this.state.lobby?.players || []).forEach((player) => {
      map[player.id] = player.name;
    });
    return map;
  }

  getWinnerText(winnerIds) {
    if (!winnerIds || winnerIds.length === 0) {
      return "No winners";
    }
    const map = this.getNameMap();
    if (winnerIds.length > 1) {
      return `Tie: ${winnerIds.map((id) => map[id] || id.slice(-4)).join(", ")}`;
    }
    const winnerName = map[winnerIds[0]] || winnerIds[0].slice(-4);
    return `Winner: ${winnerName}`;
  }

  buildMatchReport(state) {
    const wins = {};
    let ties = 0;
    (state.roundHistory || []).forEach((round) => {
      if (round.winnerIds && round.winnerIds.length === 1) {
        const winnerId = round.winnerIds[0];
        wins[winnerId] = (wins[winnerId] || 0) + 1;
      } else {
        ties += 1;
      }
    });
    const nameMap = this.getNameMap();
    const leaderboard = Object.entries(state.scores || {})
      .map(([id, score]) => ({
        id,
        name: nameMap[id] || id.slice(-4),
        score,
        wins: wins[id] || 0
      }))
      .sort((a, b) => b.score - a.score || b.wins - a.wins);
    const winnerId = state.lastResult?.winnerIds?.[0] || (leaderboard[0] && leaderboard[0].id) || null;
    return { wins, ties, leaderboard, winnerId, nameMap };
  }
}

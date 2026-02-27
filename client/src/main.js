import Phaser from "phaser";
import "./styles.css";
import { BootScene } from "./game/scenes/BootScene.js";
import { LobbyScene } from "./game/scenes/LobbyScene.js";
import { GameScene } from "./game/scenes/GameScene.js";
import foregroundUrl from "../assets/images/WhiteForeground.png";

const splashLogo = document.getElementById("splash-logo");
if (splashLogo) {
  splashLogo.setAttribute("src", foregroundUrl);
}

const config = {
  type: Phaser.AUTO,
  parent: "root",
  width: 1280,
  height: 720,
  backgroundColor: "#140f0c",
  dom: {
    createContainer: true
  },
  scale: {
    mode: Phaser.Scale.RESIZE
  },
  scene: [BootScene, LobbyScene, GameScene]
};

new Phaser.Game(config);

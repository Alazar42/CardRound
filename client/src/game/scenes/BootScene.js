import Phaser from "phaser";
import { connect } from "../store.js";

export class BootScene extends Phaser.Scene {
  constructor() {
    super("Boot");
  }

  create() {
    connect();
    const splash = document.getElementById("splash");
    const finish = () => {
      if (splash) {
        splash.classList.add("fade-out");
        window.setTimeout(() => splash.remove(), 500);
      }
      this.scene.start("Lobby");
    };

    this.time.delayedCall(4000, finish);
  }
}

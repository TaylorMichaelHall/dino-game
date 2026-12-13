import "@fontsource/jersey-10/latin-400.css";
import "@fontsource-variable/outfit";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/ui.css";
import "./styles/animations.css";
import { Game } from "./core/Game";

window.addEventListener("load", () => {
	const canvas = document.getElementById("gameCanvas") as HTMLCanvasElement;
	if (canvas) {
		new Game(canvas);
		document.body.classList.remove("loading");
	}
});

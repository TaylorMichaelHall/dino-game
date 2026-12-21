import { defineConfig } from "vite";

export default defineConfig({
	base: "./",
	build: {
		// three.js on its own is about this big
		chunkSizeWarningLimit: 900,
		rolldownOptions: { input: ["index.html", "classic.html"] },
	},
});

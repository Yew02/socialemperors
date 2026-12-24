import { defineConfig } from "vitest/config";

const server = "http://127.0.0.1:5051";	// webclient/serve.py

export default defineConfig({
	base: "./",
	publicDir: false,	// atlas/ is large and comes from serve.py, also while developing
	build: { outDir: "dist", target: "es2023" },
	server: { host: "127.0.0.1", port: 5173, proxy: { "/village.json": server, "/atlas": server } },
	test: { include: ["tests/**/*.test.ts"] },
});

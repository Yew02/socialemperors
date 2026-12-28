import { defineConfig } from "vitest/config";

const server = "http://127.0.0.1:5052/web";	// webclient/testserver.py, only copies of the saves

export default defineConfig({
	base: "./",
	publicDir: false,	// atlas/ is large and comes from the server, also while developing
	build: { outDir: "dist", target: "es2023" },
	server: { host: "127.0.0.1", port: 5173, proxy: { "/api": { target: server, changeOrigin: false }, "/atlas": server } },
	test: { include: ["tests/**/*.test.ts"] },
});

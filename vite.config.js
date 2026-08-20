import { defineConfig } from 'vite';

export default defineConfig({
	// main.js awaits the character load at module scope
	build: { target: 'esnext', assetsInlineLimit: 0 },
	server: { host: '127.0.0.1', port: 5173 },
});

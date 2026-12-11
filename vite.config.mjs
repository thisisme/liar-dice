import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { attachGameServer } from './server/game-server.mjs'

// Runs the game server on the same port as the dev server and `vite preview`.
const gameServer = {
  name: 'game-server',
  configureServer (server) {
    if (server.httpServer) attachGameServer(server.httpServer)
  },
  configurePreviewServer (server) {
    attachGameServer(server.httpServer)
  }
}

export default defineConfig({
  plugins: [vue(), gameServer],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
  },
  // Same port the Vue CLI dev server used
  server: { port: 8080 }
})

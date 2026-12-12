import { createServer } from 'node:http'
import { posix } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { attachGameServer } from './server/game-server.mjs'

export default defineConfig(({ command, isPreview }) => {
  const hotReloadPath = '/vite-hmr'
  const hotReloadServer = command === 'serve' && !isPreview ? createServer() : undefined

  // The game router owns the public port. Vite receives HMR upgrades through
  // its supported custom server option, without opening a second port.
  const gameServer = {
    name: 'game-server',
    configureServer (server) {
      if (!server.httpServer) return
      attachGameServer(server.httpServer, {
        hotReload: {
          path: posix.join(server.config.base, hotReloadPath),
          server: hotReloadServer
        }
      })
    },
    configurePreviewServer (server) {
      attachGameServer(server.httpServer)
    }
  }

  return {
    plugins: [vue(), gameServer],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
    },
    server: {
      port: 8080,
      ws: hotReloadServer && { path: hotReloadPath, server: hotReloadServer }
    }
  }
})

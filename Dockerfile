# One container for the whole game: the built client and the game server on one port.
# Coolify builds it with its Dockerfile build pack (see docs/deployment.md).

# Build the client with all dependencies.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Run it with only what the server needs.
FROM node:24-alpine
ENV NODE_ENV=production
ENV PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY --from=build /app/dist ./dist
# The copies keep the permissions of the checkout. Make sure the node user can read them.
RUN chmod -R a+rX server shared dist
USER node
EXPOSE 8080
# node:http rather than fetch, which refuses some ports that the server can use, such as 6000.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "require('node:http').get(`http://127.0.0.1:${process.env.PORT}/health`, r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"]
# Node itself, not npm, so that it gets the stop signal and closes the server.
CMD ["node", "server/start.mjs"]

FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs admin-api.mjs admin-bootstrap.mjs database.mjs ai-player.mjs logger.mjs real-box.mjs real-reveal.mjs real-game-data.mjs ./

ENV NODE_ENV=production
EXPOSE 18002
CMD ["node", "server.mjs"]

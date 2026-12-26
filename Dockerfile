FROM node:22-alpine AS builder

WORKDIR /app
RUN apk add --no-cache python3 make g++

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime

WORKDIR /app
RUN apk add --no-cache ffmpeg curl ca-certificates && \
    mkdir -p /app/data/vault /app/data/visual /app/data/media /app/data/pcap /app/data/forensics /app/data/tmp /app/data/tessdata && \
    chown -R node:node /app

COPY --from=builder --chown=node:node /app/package.json ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/server ./server
COPY --from=builder --chown=node:node /app/data/tessdata ./data/tessdata

USER node
ENV NODE_ENV=production
ENV PORT=3000
ENV SENTOOL_HOST=127.0.0.1

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.ts", "--prod"]

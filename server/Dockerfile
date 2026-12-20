FROM node:22-alpine
WORKDIR /app

# 1. Dependencies first: this layer is cached until package*.json changes,
#    so editing code doesn't reinstall everything.
COPY package*.json ./
RUN npm ci --omit=dev

# 2. Then the code.
COPY src ./src

ENV NODE_ENV=production PORT=4000
EXPOSE 4000

# Run as the unprivileged "node" user that the base image provides, not root.
USER node

# Docker marks the container "unhealthy" if this starts failing.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "src/index.js"]

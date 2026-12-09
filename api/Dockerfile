# API container: Node.js + Express
FROM node:22-alpine

WORKDIR /app

# Install only production dependencies first (better layer caching)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY app.js server.js ./

ENV NODE_ENV=production \
    PORT=3000

EXPOSE 3000

# Run as the built-in non-root "node" user
USER node

CMD ["node", "server.js"]

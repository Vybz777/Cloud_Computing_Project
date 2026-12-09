# API container: Node.js + Express (multi-stage build)

# Stage 1: install only the production dependencies
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Stage 2: the image that actually runs
# Starts from a clean base and copies in just the app and its dependencies,
# so npm's cache and build files are left behind in stage 1.
FROM node:22-alpine
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000

COPY --from=deps /app/node_modules ./node_modules
COPY package.json app.js server.js ./

EXPOSE 3000

# Run as the built-in non-root "node" user
USER node

CMD ["node", "server.js"]

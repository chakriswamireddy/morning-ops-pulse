FROM node:22-alpine AS builder

WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm ci

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && cp src/db/schema.sql dist/db/schema.sql

FROM node:22-alpine AS runner

WORKDIR /app/backend
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/backend/dist ./dist
COPY data/service-usage.json /app/data/service-usage.json

ENV DATA_FILE_PATH=/app/data/service-usage.json
ENV PORT=4000

EXPOSE 4000

CMD ["node", "dist/index.js"]

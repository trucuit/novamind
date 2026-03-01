FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src/ ./src/
COPY bin/ ./bin/
RUN npm run build

FROM node:20-alpine AS production
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/bin ./bin
COPY src/web/public ./dist/web/public
RUN chmod +x bin/novamind
RUN mkdir -p data
EXPOSE 3000
CMD ["node", "dist/web/server.js"]

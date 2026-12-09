FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js config.json ./
COPY src ./src
COPY public ./public

RUN mkdir -p /app/data/uploads /app/data/backups

ENV NODE_ENV=production
ENV PORT=8090

EXPOSE 8090

CMD ["node", "--no-warnings", "server.js"]

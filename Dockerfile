FROM node:18-alpine AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY --from=client-build /app/client/dist ./client/dist
ENV PORT=3000
EXPOSE 3000
CMD ["node", "src/server.js"]

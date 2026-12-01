FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN bun install
COPY . .
# The GitHub App's public Client ID is compiled into the app.
ARG VITE_GITHUB_CLIENT_ID=
ENV VITE_GITHUB_CLIENT_ID=$VITE_GITHUB_CLIENT_ID
RUN bun run build

FROM oven/bun:1-slim
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server ./server
ENV PORT=8080
EXPOSE 8080
USER bun
CMD ["bun", "server/bun-server.ts"]

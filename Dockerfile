FROM oven/bun:1.4-alpine
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src ./src
ENV API_HOST=0.0.0.0 PORT=8080 TRACE_DIR=/data/traces SETTINGS_FILE=/data/settings/models.json
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["bun", "src/api/server.ts"]

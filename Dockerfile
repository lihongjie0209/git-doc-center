FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/package.json
COPY packages/theme-sdk/package.json ./packages/theme-sdk/package.json
COPY packages/theme-tools/package.json ./packages/theme-tools/package.json
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY packages ./packages
COPY tsconfig*.json ./
COPY apps ./apps
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends git openssh-client ca-certificates tini \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data /run/config
WORKDIR /app
COPY --from=build /app/package*.json ./
COPY --from=build /app/packages ./packages
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    BOOTSTRAP_CONFIG=/run/config/bootstrap.yaml
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(async r=>process.exit(r.ok&&(await r.json()).ready?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["tini", "--"]
CMD ["node", "dist/apps/server/main.js"]

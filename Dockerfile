# The showroom app: screens and server together. Used by Railway.
FROM node:22 AS web
WORKDIR /app/akar-dos-web
COPY akar-dos-web/package.json akar-dos-web/package-lock.json ./
RUN npm ci
COPY akar-dos-web/ ./
RUN npm run build

# The full image, because Prisma needs OpenSSL to update the database.
FROM node:22
WORKDIR /app/akar-dos-api
COPY akar-dos-api/package.json akar-dos-api/package-lock.json ./
RUN npm ci
COPY akar-dos-api/ ./
# Prisma only reads the name of this setting while building; it does not connect.
RUN DATABASE_URL=postgresql://build npx prisma generate && npm run build
COPY --from=web /app/akar-dos-web/dist /app/akar-dos-web/dist
ENV NODE_ENV=production TRUST_PROXY=1
USER node
CMD ["node", "scripts/start-live.mjs"]

# Image backend NTD. Dipakai untuk deploy TANPA GitHub: bangun di PC, dorong ke registri, atau bangun langsung oleh
# platform yang menerima Dockerfile (mis. `railway up`, `fly deploy`). Bangun dari AKAR repositori:
#   docker build -f deploy/Backend.Dockerfile -t ntd-backend .
#   docker run --rm -p 4000:4000 --env-file backend.env ntd-backend
# Berkas deploy/Backend.Dockerfile.dockerignore ikut terbaca otomatis (BuildKit) dan MENGECUALIKAN .env.
#
# CATATAN: image ini belum pernah dibangun (Docker Desktop di PC ini tidak sedang berjalan). Langkah di dalamnya
# (npm ci dengan Backend/package-lock.json, tsc, node dist/index.js dengan folder migrations di sebelah dist) sudah diuji
# di luar Docker pada 23 Nov 2026: build lulus, 11 migrasi terpasang di basis data kosong, smoke test lulus.

FROM node:22-slim AS build
WORKDIR /app
COPY Backend/package.json Backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY Backend/tsconfig.json ./
COPY Backend/src ./src
RUN npm run build

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY Backend/package.json Backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
# Migrasi dibaca dari ../../migrations relatif terhadap dist/store, yaitu /app/migrations.
COPY Backend/migrations ./migrations
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]

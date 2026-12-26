# syntax=docker/dockerfile:1
# API دانا (Fastify) - ساخت از ریشهٔ مخزن: docker build -f apps/api/Dockerfile .
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/ai/package.json packages/ai/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @dana/api...
COPY packages packages
COPY apps/api apps/api
RUN pnpm --filter @dana/shared --filter @dana/ai build \
 && pnpm --filter @dana/api build \
 && pnpm deploy --legacy --filter @dana/api --prod /out

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
# ffmpeg برای صدا، weasyprint برای PDF فاکتور فارسی (RTL)، فونت‌های عربی‌نویسه برای متن فارسی.
# رونویسی محلی Whisper (faster-whisper) اختیاری است: در DEPLOYMENT.md با venv نصب می‌شود؛
# اگر STT_BASE_URL تنظیم نشود و پکیج نباشد، فقط امتحان شفاهی/پادکست با خطای خوانا شکست می‌خورد.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 weasyprint fonts-noto-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# مسیر ذخیره‌سازی محلی؛ با volume در compose جایگزین می‌شود و مالکیت node را حفظ می‌کند.
RUN mkdir -p /data/uploads && chown -R node:node /data/uploads
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]

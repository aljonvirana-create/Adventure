# Stage 1: Build the Vite + TypeScript frontend (includes local Three.js r160 copy)
FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY lib ./lib
COPY src ./src
RUN npm run build

# Stage 2: Minimal Python stdlib server serving dist/, /health, /ws, and cloud saves
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    WILDBOUND_CONTAINER=1 \
    HOST=0.0.0.0 \
    PORT=8000
COPY server.py ./
COPY --from=builder /app/dist ./dist
RUN mkdir -p /app/data/saves
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",8000)}/health', timeout=3)"
CMD ["python", "server.py"]

FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY main.tsx style.css index.html tsconfig.json vite.config.js ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py api_inputs.py engine.py demo.json ./
COPY --from=build /app/dist dist
USER 10001
CMD ["sh","-c","exec gunicorn --workers 1 --threads 8 --timeout 100 --bind 0.0.0.0:${PORT:-8000} server:application"]

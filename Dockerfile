FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates fonts-dejavu-core libreoffice-impress \
    && rm -rf /var/lib/apt/lists/* \
    && python -m pip install --no-cache-dir -r backend/requirements.txt \
    && useradd --system --uid 10001 app \
    && install -d -o app -g app /data/lesson-videos

COPY backend/*.py backend/
COPY backend/supabase-db-ca.crt backend/supabase-db-ca.crt
COPY frontend/ frontend/

ENV APP_ENV=production PORT=8001 LESSON_VIDEO_DIR=/data/lesson-videos
USER app
EXPOSE 8001
CMD ["sh", "-c", "exec python -m uvicorn main:app --app-dir /app/backend --host 0.0.0.0 --port \"$PORT\""]

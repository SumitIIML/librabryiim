FROM python:3.13-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    GYANODYA_DB=/var/lib/gyanodya/catalogue.sqlite3

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && groupadd --system gyanodya \
    && useradd --system --gid gyanodya gyanodya \
    && install -d -o gyanodya -g gyanodya /var/lib/gyanodya

COPY backend ./backend
COPY frontend/dist ./frontend/dist

USER gyanodya
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]

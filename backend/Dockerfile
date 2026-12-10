FROM ghcr.io/astral-sh/uv:0.12.2 AS uv
FROM python:3.13-slim

COPY --from=uv /uv /uvx /bin/

WORKDIR /app

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_HTTP_TIMEOUT=300 \
    UV_HTTP_RETRIES=5 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY pyproject.toml uv.lock README.md ./
COPY src ./src
COPY alembic.ini ./
COPY migrations ./migrations

RUN uv sync --locked --no-dev \
    && mkdir -p /var/lib/trajectory-documents/objects /var/lib/trajectory-documents/incoming /var/lib/trajectory-documents/results \
    && chown 10001:10001 /var/lib/trajectory-documents/results

EXPOSE 8000

CMD ["/app/.venv/bin/uvicorn", "trajectory_backend.main:app", "--host", "0.0.0.0", "--port", "8000"]

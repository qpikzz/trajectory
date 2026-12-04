# trajectory backend

Стартовое приложение FastAPI без продуктовых маршрутов и бизнес-логики.

Из корня репозитория frontend и backend можно запустить вместе командой `docker compose up --build`. Backend будет доступен на `http://localhost:8000`.

Из корня репозитория:

```powershell
cd backend
uv sync --locked
uv run uvicorn trajectory_backend.main:app --reload
```

Зависимости и разрешённые версии зафиксированы в `pyproject.toml` и `uv.lock`. API-контракты нужно согласовать и описать в `openspec/work/api/` до добавления продуктовых маршрутов.
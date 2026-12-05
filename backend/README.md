# trajectory backend

FastAPI-приложение с первым продуктовым срезом: виртуальная файловая система и
Markdown-заметки (блок `BE-04-10-001`).

## Запуск

Из корня репозитория frontend и backend можно запустить вместе командой
`docker compose up --build`. Backend будет доступен на `http://localhost:8000`.

Локально из каталога `backend`:

```powershell
uv sync --locked
uv run uvicorn trajectory_backend.main:app --reload
```

Swagger: `http://localhost:8000/docs`.

## Тесты

```powershell
uv run pytest -q
```

Тесты используют временную SQLite-базу и не обращаются к внешним сервисам.

## Конфигурация

Переменные окружения читаются через `pydantic-settings`; имена совпадают с
ключами спецификаций.

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `APP_ENV` | `dev` или `production`; влияет на имена cookie | `dev` |
| `DATABASE_URL` | SQLAlchemy URL; `postgresql://` автоматически превращается в `postgresql+asyncpg://` | `sqlite+aiosqlite:///./trajectory.db` |
| `SESSION_SECRET` | HMAC-ключ подписи сессионной cookie | случайный при старте |
| `SESSION_TTL_SECONDS` | Время жизни сессии | 7 суток |
| `ALLOWED_ORIGINS` | JSON-массив разрешённых Origin для CORS/CSRF | пусто |
| `STORAGE_NODE_NAME_MAX`, `STORAGE_MAX_DEPTH`, `STORAGE_NODE_COUNT_MAX` | Лимиты дерева | 255 / 32 / 10000 |
| `NOTE_TITLE_MAX_CHARS`, `NOTE_MAX_BYTES` | Лимиты заметки | 200 / 1000000 |
| `NOTE_LINKS_PER_NOTE`, `NOTE_VERSION_COUNT` | Ссылки и история версий | 200 / 20 |
| `NOTE_SEARCH_QUERY_MAX`, `NOTES_PAGE_SIZE` | Поиск и пагинация | 100 / 50 |

Для изменяющих запросов в production настройте доверенные origin в
`ALLOWED_ORIGINS`. В dev при пустом списке принимается origin самого API.

`SESSION_SECRET` обязателен в production: без него сессии не переживут
перезапуск процесса.

## Реализовано

- `GET /api/v1/storage/tree`, `POST/PATCH/DELETE /api/v1/storage/nodes`.
- `GET/POST /api/v1/notes`, `GET/PUT/DELETE /api/v1/notes/{id}`.
- Разрешение `[[note]]`/`[[doc:...]]`, backlinks, версии и restore, поиск.
- ETag (`"{note_id}:{version}"`) и `If-Match` для заметок; `version` для узлов.
- Серверная проверка Markdown: raw HTML экранируется, опасные схемы ссылок
  (`javascript:`, `data:`, `file:`, `vbscript:`, `http:`) и внешние изображения
  отклоняются.
- Изоляция владельца по `user_id` из подписанной сессионной cookie; чужой ресурс
  возвращает `404 NOT_FOUND`.
- `GET /api/v1/auth/csrf` выдаёт токен и cookie. Изменяющие запросы должны
  передавать токен в `X-CSRF-Token` и доверенный `Origin` или `Referer`.

## Ограничения

- Схема БД создаётся через `create_all`; миграций (Alembic) пока нет.
- PostgreSQL RLS не включена: изоляция выполняется фильтром `user_id` в
  репозитории. RLS-политики требуют отдельной миграции.
- Rate limiting из `security-baseline.md` и загрузка документов (`BE-08-10-003`)
  в этот блок не входят.
- Выдача сессии при входе пока отсутствует. Подписанная cookie используется
  для проверки доступа к заметкам и хранилищу в тестах.

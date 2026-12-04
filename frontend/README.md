# trajectory frontend

Стартовый React + TypeScript frontend на Vite с Tailwind CSS и PWA-плагином.

Из корня репозитория frontend и backend можно запустить вместе командой `docker compose up --build`. Frontend будет доступен на `http://localhost:8080`.

Из корня репозитория:

```powershell
cd frontend
npm ci
npm run dev
```

Проверки:

```powershell
npm run build
npm run lint
npm run test
```

`npm run lint` дополнительно проверяет отсутствие hex-цветов и произвольных значений Tailwind вне `src/styles/tokens.css`, а также контраст токенов из `DESIGN.md`.

Дизайн-токены и стили лежат в `src/styles/`, базовые компоненты — в `src/components/ui/`. В режиме разработки доступна служебная страница `http://localhost:5173/dev/ui-kit`.

Каркас не содержит продуктовых экранов или вызовов backend API.

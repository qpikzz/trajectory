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
```

Каркас не содержит продуктовых экранов или вызовов backend API.

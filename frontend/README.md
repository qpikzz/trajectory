# trajectory frontend

Frontend персонального ИИ-наставника **trajectory**: React 19, TypeScript, Vite, Tailwind CSS 4 и PWA.

## Запуск

Из корня репозитория frontend и backend можно запустить вместе:

```powershell
docker compose up --build -d
```

Frontend будет доступен на `http://localhost:8080`.

Для локальной разработки с проксированием `/api` на `http://127.0.0.1:8000`:

```powershell
npm ci
npm run dev
```

Dev-сервер: `http://localhost:5173`.

## Проверки

```powershell
npm run lint       # oxlint + check-tokens + check-contrast
npm run test       # Vitest + Testing Library
npm run build      # tsc -b && vite build
npm run verify     # lint + test + build
```

`npm run lint` проверяет отсутствие hex-цветов и произвольных значений Tailwind вне `src/styles/tokens.css`, а также контраст токенов из `openspec/specs/DESIGN.md`.

## Реализованные экраны

- Авторизация: вход, регистрация, подтверждение email, 2FA, восстановление пароля, юридические документы.
- Онбординг и гайд первого запуска (`GuideExperience` в `AppShell`).
- App shell: `Sidebar` с режимами «Элементы», «Хранилище», «Чаты», поиск `Ctrl/Cmd+K`, вкладки (до 12), изменяемая ширина 232–384 px и рейка 72 px, мобильный drawer, меню пользователя.
- Главная: профиль, быстрые действия, следующий шаг/сегодня, статистика, продолжение обучения, план/баланс/навыки.
- Чаты: наставник и дополнительные чаты, SSE-поток, подтверждение действий агента, сохранение ответа в заметку.
- Хранилище и заметки: виртуальный диск, загрузка и очередь обработки, Milkdown-редактор, wiki-ссылки, backlinks, версии.
- Расписание, предметы, план, проверка знаний, профиль, публичный профиль, настройки, тарифы.

Маршруты, которые ещё находятся в разработке (`/progress`, `/achievements`, `/shop`, `/admin`, `/curriculum/import`), отображают `SectionPlaceholderPage` и не скрывают своего статуса.

## Структура

- `src/pages/` — экраны и их API-слои.
- `src/components/app/` — app shell, SideBar, вкладки, поиск, гайд-интеграция.
- `src/components/ui/` — базовые компоненты дизайн-системы.
- `src/styles/` — токены и стили.
- `src/locales/{ru,en,zh}/` — каталоги переводов.
- `src/pwa/` — правила кэширования и offline-страница.
- `public/brand/` — логотипы, PWA-иконки и аватары.
- `scripts/` — проверки токенов и контраста.

## PWA

- Манифест и Service Worker подключаются через `vite-plugin-pwa`.
- `offline.html` и статические ассеты сборки прекешируются; API и приватные ответы не кэшируются.
- При недоступной сети навигация открывает offline-страницу с кнопкой повтора.
- Режим регистрации Service Worker — `prompt`.

В режиме разработки доступна служебная страница UI-кита: `http://localhost:5173/dev/ui-kit`.

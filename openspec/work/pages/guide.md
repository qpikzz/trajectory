# Страница guide — первый запуск и обучающий тур

## Маршрут

Явная страница `/guide`; приветственный `Modal` также открывается на `/` после онбординга; активный коуч отображается поверх любой авторизованной страницы; повторный запуск доступен из `/settings` и `/guide`.

## Доступ

Authenticated user с завершённым онбордингом. При активном deletion request доступны только статус/отмена удаления.

## Состав компонентов

Фактическая реализация находится в `frontend/src/pages/guide/GuideExperience.tsx` и `guide-api.ts`; отдельных компонентов `GuideWelcome`, `GuideProgress`, `GuideTourOverlay`, `GuideStepCard`, `GuideControls`, `GuideCompletionState` нет.

- `GuideExperience` — корневой компонент, встроенный в `AppShell`: загружает состояние, показывает приветствие, коуч, прогресс, завершение, ошибки и кнопку повторного запуска.
- `Modal` + `Button` из UI-кита — приветствие «С чего начать» с кнопками «Начать тур», «Пропустить» и закрытием.
- `ProgressBar` — прогресс подтверждённых шагов тура; рядом текст «Подтверждено N из 8».
- `StepSpotlight` (локальный компонент) — наблюдает DOM и подсвечивает `[data-guide-section] h1`, `[data-guide-target="mentor"|"message"|"chat-picker"]` или ссылку навигации; при скрытом/загружающемся target показывает `guide.targetUnavailable`.
- `ChatStartStep` (локальный компонент) — пример первого сообщения (`guide.tour.example`), не отправляет сообщение за пользователя.
- `guide-api` — `getGuide`, `writeGuide('start'|'skip'|'dismiss'|'restart'|'route-open')`, событие `guideEvidenceChanged` и `notifyGuideEvidence`; при `CSRF_INVALID` токен обновляется и запрос повторяется один раз.

## Поля и валидация

- Тур: приветствие → 8 шагов `mentor_chat → first_message → plan → schedule → storage → notes → progress → settings`. Коуч показывает `guide.steps.<id>.title`, описание, статус (`guide.pending`/`guide.confirmed`), счётчик и кнопки.
- Тексты — i18n namespace `guide` (`ru`/`en`/`zh`); шаги используют `guide.steps.<step_id>.title|description`. Группы в приветствии описаны как «Учёба», «Материалы», «Прогресс», «Аккаунт».
- Guide не принимает от клиента `step_completed`, `evidence_id`, `step_id` или размер reward. На сервер уходят только `guide_version` для `skip` и `path` для `route-open`.
- `route-open` отправляется автоматически, когда пользователь находится на целевом маршруте, есть pending-шаг этого маршрута и видимый `h1` в `[data-guide-section="<path>"]`. Запросы не отправляются при `busy`, для skipped/dismissed или без активного прогресса.
- После событий `notifyGuideEvidence` (чат/заметка) состояние обновляется через `GET /guide/me`; при `dismissed`/`skipped` или незавершённом туре merge сохраняет ранее подтверждённые шаги.

## Состояния

- Серверные: `status` = `not_started | in_progress | completed | skipped`; `dismissed`; `phase` = `tour | actions`; шаги `pending | confirmed`; `reward_status` всегда `not_eligible`.
- UI: загрузка (`common.states.loading`), приветствие (`Modal`), активный коуч (`section.guide-coach`), завершение тура (`guide.complete` + список action-шагов), явная страница `/guide` вне тура с кнопкой «Пройти тур заново».
- Ошибки: `guide.errors.request`, `guide.errors.limit` (429), `guide.errors.offline` (TypeError без сети); показываются `role="alert"` с кнопкой повтора, в приветствии — внутри модального окна.
- Повторный запуск: `POST /restart` сбрасывает dismissed/skipped; если тур уже был завершён, включается режим повтора (`replaying`), после последнего шага показывается кнопка «Завершить повтор».
- При завершении тура список действий показывает `shop_purchase` как «Пока недоступно»; награды и монеты не отображаются.

## Вызываемые эндпоинты

1. `GET /api/v1/guide/me` — начальная загрузка и обновление после доменных событий.
2. `POST /api/v1/guide/start` — старт тура.
3. `POST /api/v1/guide/skip` — пропуск с `{guide_version}`; сервер создаёт mentor chat.
4. `POST /api/v1/guide/dismiss` — закрытие коуча/приветствия.
5. `POST /api/v1/guide/restart` — повторный запуск.
6. `POST /api/v1/guide/route-open` — подтверждение открытого раздела; сервер сверяет `Referer`/`Origin`.

## Адаптивность (mobile-first, PWA)

- На мобильном коуч — inline-блок в начале контента (`guide-coach`), не перекрывающий чат и навигацию; приветствие — модальное окно с focus trap.
- Подсветка target работает через `data-guide-target` в `ChatPage`; если элемент скрыт, показывается подсказка и кнопка «Открыть раздел».
- Skip/restart/dismiss требуют сети; offline-ошибки не подтверждают шаги. Приватное состояние guide не кэшируется Service Worker.

## Доступность

- Подсветка не полагается только на цвет; заголовок шага объявляется через `aria-live="polite"`, прогресс — через `ProgressBar` и `role="status"`.
- Приветствие и повторный запуск используют `Modal` с focus trap, `Escape` и восстановлением фокуса; активный коуч закрывается по `Escape`.
- Все действия доступны с клавиатуры; после открытия коуча фокус переводится на заголовок, после закрытия — на `main-content` или элемент, открывший повтор.

## Визуал

Только токены из `specs/DESIGN.md`; стили коуча — `guide-coach`/`guide-target` из `styles/`.

# Страница privacy — публичная политика и управление согласиями

## Маршрут

Публичный документ: `/privacy`; authenticated consent center: `/settings#privacy`.

## Доступ

Документ доступен anonymous. Список, принятие и отзыв согласий доступны только владельцу сессии.

## Состав компонентов

- `LegalDocumentViewer` — отображает только published Markdown version для выбранной locale.
- `DocumentVersionMeta` — версия, locale, effective date.
- `ConsentCenter` — виды согласий, активная/предыдущая версия, время принятия и состояние отзыва.
- `ConsentActionDialog` — показывает документ/провайдера/scope перед явным opt-in.
- `DeletionRequestPanel` — пароль, 2FA, статус 1-часовой отсрочки, отмена.

## Поля и валидация

- Legal content — только версионированный документ, предоставленный командой; страница не генерирует и не редактирует юридические тексты.
- Согласие на обработку AI и cross-border не объединяется с пользовательскими условиями и не предвыбрано.
- Cross-border scope показывается для конкретного провайдера.
- Account deletion требует password + 2FA; cancellation доступна до перехода в `running`.
- Персональные статусы не встраиваются в публичный `/privacy`.

## Состояния

- `loading`, `document_ready`, `document_unavailable`, `locale_unavailable`, `consent_required`, `consent_current`, `reacceptance_required`, `revoked`, `deletion_pending`, `deletion_cancelled`, `deletion_running`, `server_error`.
- При недоступной версии документа UI не предлагает принять неизвестный текст и не продолжает затронутую обработку.

## Вызываемые эндпоинты

1. `GET /api/v1/privacy/documents/privacy_policy?locale=...` — публичный документ.
2. `GET /api/v1/privacy/consents` — личный ledger view.
3. `POST /api/v1/privacy/consents` — принять одну актуальную версию.
4. `DELETE /api/v1/privacy/consents/{consent_type}` — отозвать отзывное согласие.
5. `POST /api/v1/privacy/deletion` и `DELETE /api/v1/privacy/deletion` — запрос/отмена.

## Адаптивность (mobile-first, PWA)

- Длинный документ имеет ширину для чтения и доступное оглавление; согласие/отзыв возможен только online.
- Документы и согласия не кэшируются Service Worker; public document cache разрешён только по опубликованной версии и locale.

## Доступность

- Markdown renderer удаляет raw HTML и опасные схемы; заголовки образуют outline.
- Checkbox labels и consent scope связаны через `aria-describedby`; отмена удаления доступна без drag/gesture.
- Деструктивный запрос имеет focus trap и явный фокус результата.

## Визуал

Только токены из `specs/DESIGN.md`; content language — из locale выбора.

### Центр согласий

Доступен по `/settings/privacy` и `/settings#privacy`. Показывает историю, время, версию, условия отзыва. Принимается ровно один фактически загруженный документ, соответствующий выбранному языку и провайдеру. Для публикации профиля доступен только отзыв, создание остаётся в профиле. Ссылка отмены удаления открывает форму подтверждения и убирает токен из текущего URL без передачи в хранилища браузера.

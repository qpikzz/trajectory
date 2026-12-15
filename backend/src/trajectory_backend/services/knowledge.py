from collections import Counter, defaultdict
from datetime import datetime, timedelta
from statistics import mean

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..errors import not_found
from ..knowledge_models import CheckAttempt, CheckQuestion, CheckSession, QuestionAttempt, TopicMastery
from ..knowledge_schemas import AnswersInput, Question, SessionInput
from ..llm_gateway import SecretScrubber
from ..mentor_locale import request_locale
from ..models import new_id, utcnow
from ..plan_models import PlanTask
from . import knowledge_questions as questions
from . import knowledge_topics as topics
from . import plan_tasks
from .storage import lock_owner


def etag(row: CheckSession) -> str:
    return f'"knowledge:{row.id}:{row.version}"'


def session_summary(row: CheckSession, count: int) -> dict:
    return {"session_id": row.id, "status": row.status, "version": row.version,
            "question_count": count, "etag": etag(row)}


async def owned_session(session: AsyncSession, owner: str, session_id: str) -> CheckSession:
    row = await session.scalar(select(CheckSession).where(
        CheckSession.id == session_id, CheckSession.user_id == owner,
    ).execution_options(populate_existing=True))
    if row is None:
        raise not_found()
    return row


async def session_questions(session: AsyncSession, row: CheckSession) -> list[CheckQuestion]:
    return list(await session.scalars(select(CheckQuestion).where(
        CheckQuestion.session_id == row.id, CheckQuestion.user_id == row.user_id,
    ).order_by(CheckQuestion.ordinal)))


def verify_version(row: CheckSession, expected: str | None) -> None:
    if expected != etag(row) or row.status == "completed":
        raise questions.knowledge_error("KNOWLEDGE_VERSION_CONFLICT")
    if topics.as_utc(row.expires_at) <= utcnow():
        raise questions.knowledge_error("KNOWLEDGE_SESSION_UNAVAILABLE")


async def checked_sources(
    session: AsyncSession, owner: str, question_rows: list[CheckQuestion], scrubber: SecretScrubber,
) -> None:
    _, catalog = await topics.catalog(session, owner)
    anchors = {}
    for topic_id in {row.topic_id for row in question_rows}:
        if topic_id not in catalog:
            raise questions.knowledge_error("KNOWLEDGE_QUESTION_INVALID")
        chunks = await topics.load_chunks(session, owner, catalog[topic_id])
        anchors[topic_id] = {chunk.id: chunk for chunk in chunks}
    for row in question_rows:
        if not questions.valid_question(Question.model_validate(row.definition), anchors[row.topic_id], scrubber):
            raise questions.knowledge_error("KNOWLEDGE_QUESTION_INVALID")


async def create_session(session: AsyncSession, request: Request, owner: str, payload: SessionInput) -> dict:
    config = request.app.state.settings
    scrubber = questions.scrubber_for(request)
    mini = payload.source == "plan_mini_check"
    if (len(set(payload.topic_ids)) != len(payload.topic_ids)
            or len(payload.topic_ids) > config.knowledge_topics_per_session_max
            or bool(payload.plan_task_id) != (payload.source in {"plan", "plan_mini_check"})):
        raise questions.invalid()
    _, catalog = await topics.catalog(session, owner)
    if set(payload.topic_ids) - catalog.keys():
        raise not_found()
    task = None
    if payload.plan_task_id:
        task = await session.scalar(select(PlanTask).where(
            PlanTask.id == payload.plan_task_id, PlanTask.user_id == owner,
        ))
        if task is None:
            raise not_found()
        if task.kind != "study" or task.status != "done":
            raise questions.knowledge_error("KNOWLEDGE_SESSION_UNAVAILABLE")
    candidates = [topic for topic in catalog.values() if not task or (
        topic.id == task.topic_id if task.topic_id else topic.subject_id == task.subject_id
    )]
    if payload.topic_ids:
        eligible = {topic.id for topic in candidates}
        if set(payload.topic_ids) - eligible:
            raise questions.invalid()
        selected = [catalog[topic_id] for topic_id in payload.topic_ids]
    else:
        data = await topics.mastery_rows(session, owner, catalog)
        today = utcnow()
        candidates = [topic for topic in candidates if topic.source_available]
        selected = sorted(candidates, key=lambda topic: (
            topic.id not in data or topics.as_utc(data[topic.id].next_review_at) > today,
            data[topic.id].value if topic.id in data else config.mastery_initial, topic.id,
        ))[:1]
    if not selected or any(not topic.source_available for topic in selected):
        raise questions.knowledge_error("KNOWLEDGE_SOURCE_REQUIRED")
    minimum, maximum = (2, 3) if mini else (
        config.knowledge_session_questions_min, config.knowledge_session_questions_max,
    )
    if maximum < max(minimum, len(selected)):
        raise questions.knowledge_error("KNOWLEDGE_SESSION_UNAVAILABLE")
    locale = request_locale(request.headers.get("Accept-Language", ""))
    pools = []
    for topic in selected:
        chunks = [chunk for chunk in await topics.load_chunks(session, owner, topic)
                  if not questions.screen_input(chunk.content) and questions.screen_output(chunk.content, scrubber)]
        if not chunks:
            raise questions.knowledge_error("KNOWLEDGE_SOURCE_REQUIRED")
        by_id = {chunk.id: chunk for chunk in chunks}
        generated = (questions.deterministic_questions(chunks, maximum) if mini else
                     await questions.generate(session, request, owner, topic.id, chunks, locale, maximum))
        unique = {}
        for item in generated:
            if questions.valid_question(item, by_id, scrubber):
                # Rephrasing the same evidence cannot make it a new qualifying question.
                fingerprint = questions.digest(topic.id, questions.normalized(item.source_quote))
                unique.setdefault(fingerprint, (topic, item, fingerprint))
        if not unique:
            raise questions.knowledge_error("KNOWLEDGE_SESSION_UNAVAILABLE")
        pools.append(list(unique.values()))
    chosen = [pool[index] for index in range(maximum) for pool in pools if len(pool) > index][:maximum]
    if len(chosen) < minimum:
        raise questions.knowledge_error("KNOWLEDGE_SESSION_UNAVAILABLE")
    task_version = task.version if task else None
    await lock_owner(session, owner)
    if task:
        await session.refresh(task)
        if task.status != "done" or task.version != task_version:
            raise questions.knowledge_error("KNOWLEDGE_VERSION_CONFLICT")
        if mini:
            current = await session.scalar(select(CheckSession).where(
                CheckSession.user_id == owner, CheckSession.plan_task_id == task.id,
                CheckSession.plan_task_version == task_version, CheckSession.source == "plan_mini_check",
                CheckSession.status.in_(("ready", "in_progress")), CheckSession.expires_at > utcnow(),
            ).order_by(CheckSession.created_at.desc()).limit(1))
            if current and current.topic_ids == [topic.id for topic in selected]:
                current_questions = await session_questions(session, current)
                await checked_sources(session, owner, current_questions, scrubber)
                return session_summary(current, len(current_questions))
    row = CheckSession(
        id=new_id(), user_id=owner, source=payload.source, topic_ids=[topic.id for topic in selected],
        plan_task_id=payload.plan_task_id, plan_task_version=task_version,
        expires_at=utcnow() + timedelta(hours=config.knowledge_session_ttl_hours),
    )
    question_rows = [CheckQuestion(
        session_id=row.id, user_id=owner, topic_id=topic.id, ordinal=ordinal,
        chunk_id=item.chunk_id, document_id=topic.document_id, fingerprint=fingerprint,
        generation_version=questions.VERSION, definition=item.model_dump(mode="json"),
    ) for ordinal, (topic, item, fingerprint) in enumerate(chosen)]
    await checked_sources(session, owner, question_rows, scrubber)
    session.add(row)
    await session.flush()
    session.add_all(question_rows)
    await session.commit()
    return session_summary(row, len(question_rows))


def question_view(row: CheckQuestion) -> dict:
    definition = row.definition
    return {"question_id": row.id, "topic_id": row.topic_id, "chunk_id": row.chunk_id,
            "source_document_id": row.document_id, **{key: definition[key] for key in (
                "format", "prompt", "options", "source_quote",
            )}}


async def recorded_answers(
    session: AsyncSession, owner: str, question_rows: list[CheckQuestion],
) -> dict[str, QuestionAttempt]:
    records = await session.scalars(select(QuestionAttempt).where(
        QuestionAttempt.user_id == owner, QuestionAttempt.question_id.in_([item.id for item in question_rows]),
    ))
    return {record.question_id: record for record in records}


async def submit(
    session: AsyncSession, request: Request, owner: str, session_id: str, expected: str | None, payload: AnswersInput,
) -> dict:
    row = await owned_session(session, owner, session_id)
    verify_version(row, expected)
    question_rows = {item.id: item for item in await session_questions(session, row)}
    answer_ids = [answer.question_id for answer in payload.answers]
    if set(answer_ids) - question_rows.keys():
        raise not_found()
    if len(answer_ids) != len(set(answer_ids)):
        raise questions.invalid()
    selected = [question_rows[item] for item in answer_ids]
    scrubber = questions.scrubber_for(request)
    await checked_sources(session, owner, selected, scrubber)
    previous = await recorded_answers(session, owner, selected)
    locale = request_locale(request.headers.get("Accept-Language", ""))
    graded = []
    for answer, question in zip(payload.answers, selected, strict=True):
        value = answer.answer
        if isinstance(value, str) and len(value) > request.app.state.settings.knowledge_answer_max_chars:
            raise questions.invalid()
        if isinstance(value, str) and (questions.screen_input(value) or not questions.screen_output(value, scrubber)):
            raise questions.invalid()
        canonical = questions.normalized(value) if isinstance(value, str) else sorted(item.casefold() for item in value)
        if question.definition["format"] == "single_choice" and isinstance(canonical, str):
            canonical = [canonical]
        answer_hash = questions.digest(canonical)
        existing = previous.get(question.id)
        if existing:
            if existing.answer_hash != answer_hash:
                raise questions.knowledge_error("KNOWLEDGE_VERSION_CONFLICT")
            graded.append(existing)
            continue
        grade = await questions.evaluate(session, request, owner, Question.model_validate(question.definition), value, locale)
        graded.append(QuestionAttempt(
            question_id=question.id, user_id=owner, answer_payload=value, answer_hash=answer_hash,
            score=grade.score, feedback=grade.model_dump(exclude={"score"}),
        ))
    await lock_owner(session, owner)
    row = await owned_session(session, owner, session_id)
    verify_version(row, expected)
    await checked_sources(session, owner, selected, scrubber)
    new_answers = [item for item in graded if item.question_id not in previous]
    if new_answers:
        session.add_all(new_answers)
        row.status = "in_progress"
        row.version += 1
    await session.commit()
    return {"version": row.version, "etag": etag(row), "answers": [
        {"question_id": item.question_id, "score": item.score, **item.feedback} for item in graded
    ]}


async def _update_mastery(
    session: AsyncSession, owner: str, config: Settings, rows: list[CheckQuestion],
    answers: dict[str, QuestionAttempt], now: datetime,
) -> list[dict]:
    fingerprints = {item.fingerprint for item in rows}
    history = await session.scalars(select(CheckQuestion.fingerprint).join(
        CheckAttempt, (CheckAttempt.session_id == CheckQuestion.session_id) & (CheckAttempt.user_id == CheckQuestion.user_id),
    ).where(CheckAttempt.user_id == owner, CheckQuestion.fingerprint.in_(fingerprints)))
    repeats = Counter(history)
    grouped = defaultdict(list)
    for item in rows:
        grouped[item.topic_id].append(item)
    alphas = {"single_choice": config.knowledge_alpha_choice, "multiple_choice": config.knowledge_alpha_choice,
              "short_answer": config.knowledge_alpha_short_answer, "free_explanation": config.knowledge_alpha_explanation}
    mastery_updates = []
    for topic_id, items in grouped.items():
        entry = await session.get(TopicMastery, (owner, topic_id))
        if entry is None:
            entry = TopicMastery(user_id=owner, topic_id=topic_id, value=config.mastery_initial,
                                 qualified_checks=0, review_step=0, version=0)
            session.add(entry)
        score = mean(answers[item.id].score for item in items)
        passed = score >= config.knowledge_review_pass_score
        qualifying = {item.fingerprint for item in items if not repeats[item.fingerprint]
                      and answers[item.id].score >= config.knowledge_review_pass_score}
        for item in items:
            alpha = alphas[item.definition["format"]]
            repeated = repeats[item.fingerprint]
            if repeated:
                alpha *= config.knowledge_repeat_weight_second * config.knowledge_repeat_weight_decay ** (repeated - 1)
            entry.value = max(0.0, min(1.0, entry.value + alpha * (answers[item.id].score - entry.value)))
        if passed and qualifying and (
            entry.last_qualified_at is None or
            now - topics.as_utc(entry.last_qualified_at) >= timedelta(days=config.mastery_min_spacing_days)
        ):
            entry.qualified_checks += 1
            entry.last_qualified_at = now
        intervals = config.knowledge_review_intervals_days
        entry.review_step = min(entry.review_step + 1, len(intervals) - 1) if passed and entry.version else 0
        entry.last_checked_at = now
        entry.next_review_at = now + timedelta(days=intervals[entry.review_step])
        entry.version += 1
        mastery_updates.append(topics.mastery_view(topic_id, entry, config))
    return mastery_updates


async def complete(session: AsyncSession, request: Request, owner: str, session_id: str, expected: str | None) -> dict:
    await lock_owner(session, owner)
    row = await owned_session(session, owner, session_id)
    previous = await session.scalar(select(CheckAttempt).where(
        CheckAttempt.session_id == row.id, CheckAttempt.user_id == owner,
    ))
    if previous:
        return previous.result
    verify_version(row, expected)
    question_rows = await session_questions(session, row)
    answers = await recorded_answers(session, owner, question_rows)
    if not question_rows or len(answers) != len(question_rows):
        raise questions.knowledge_error("KNOWLEDGE_SESSION_UNAVAILABLE")
    await checked_sources(session, owner, question_rows, questions.scrubber_for(request))
    config = request.app.state.settings
    now = utcnow()
    mastery_updates = await _update_mastery(session, owner, config, question_rows, answers, now)
    score = mean(answer.score for answer in answers.values())
    attempt_id = new_id()
    plan_task_id = None
    if row.plan_task_id and score >= config.knowledge_review_pass_score:
        plan_task_id = await plan_tasks.confirm_knowledge_check(
            session, owner, row.plan_task_id, row.plan_task_version, attempt_id,
        )
    result = {
        "attempt_id": attempt_id, "score": score, "mastery_updates": mastery_updates,
        "next_review_at": min(item["next_review_at"] for item in mastery_updates),
        "mastered": all(item["mastered"] for item in mastery_updates), "confirmed_plan_task_id": plan_task_id,
    }
    session.add(CheckAttempt(id=attempt_id, user_id=owner, session_id=row.id, score=score,
                             source_hash=questions.digest(sorted(answer.id for answer in answers.values())), result=result))
    row.status = "completed"
    row.completed_at = now
    row.version += 1
    await session.commit()
    return result

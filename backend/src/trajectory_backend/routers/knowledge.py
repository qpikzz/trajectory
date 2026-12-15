from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_current_user_id, get_session, require_csrf
from ..errors import not_found
from ..knowledge_models import CheckAttempt, CheckSession
from ..knowledge_schemas import AnswersInput, Identifier, SessionInput
from ..models import utcnow
from ..services import knowledge, knowledge_questions as questions, knowledge_topics as topics
from ..services.auth_rate import rate_limit


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/v1/knowledge-check", tags=["knowledge-check"], dependencies=[Depends(no_store)])
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]
Owner = Annotated[str, Depends(get_current_user_id)]
Match = Annotated[str | None, Header(alias="If-Match")]
Limit = Annotated[int | None, Query(ge=1, le=100)]


async def throttle(request, owner, write=False):
    config = request.app.state.settings
    await rate_limit(request, "knowledge.write" if write else "knowledge.read", owner,
                     config.rate_knowledge_write if write else config.rate_knowledge_read, 60)
    return config


def page_size(config, limit):
    if limit is not None and limit > config.knowledge_page_size:
        raise questions.invalid()
    return limit or config.knowledge_page_size


@router.get("/topics")
async def list_topics(
    request: Request, session: Session, owner: Owner, subject_id: Identifier | None = None,
    due_only: bool = False, limit: Limit = None, cursor: Identifier | None = None,
):
    config = await throttle(request, owner)
    size = page_size(config, limit)
    _, catalog = await topics.catalog(session, owner, subject_id)
    reviews = await topics.mastery_rows(session, owner, catalog)
    now = utcnow()
    visible = sorted(topic for topic in catalog if (
        (cursor is None or topic > cursor) and (not due_only or
            (topic in reviews and topics.as_utc(reviews[topic].next_review_at) <= now))
    ))[:size + 1]
    items = []
    for topic_id in visible[:size]:
        topic, review = catalog[topic_id], reviews.get(topic_id)
        items.append({
            "topic_id": topic_id, "subject_id": topic.subject_id, "name": topic.name,
            "mastery": review.value if review else None, "coverage": int(review is not None),
            "next_review_at": topics.as_utc(review.next_review_at).isoformat() if review else None,
            "source_available": topic.source_available,
        })
    return {"topics": items, "next_cursor": visible[size - 1] if len(visible) > size else None}


@router.get("/mastery")
async def mastery(
    request: Request, session: Session, owner: Owner, subject_id: Identifier | None = None,
    topic_ids: Annotated[list[Identifier] | None, Query(max_length=50)] = None,
):
    config = await throttle(request, owner)
    ids = list(dict.fromkeys(topic_ids or ()))
    if len(ids) > config.knowledge_topic_ids_max:
        raise questions.invalid()
    return await topics.get_mastery(session, owner, config, ids, subject_id)


@router.post("/sessions", status_code=201, dependencies=[Depends(require_csrf)])
async def create(payload: SessionInput, request: Request, response: Response, session: Session, owner: Owner):
    await throttle(request, owner, write=True)
    result = await knowledge.create_session(session, request, owner, payload)
    response.headers["ETag"] = result["etag"]
    return result


@router.get("/sessions/{session_id}")
async def read(session_id: Identifier, request: Request, response: Response, session: Session, owner: Owner):
    await throttle(request, owner)
    row = await knowledge.owned_session(session, owner, session_id)
    if row.status != "completed" and topics.as_utc(row.expires_at) <= utcnow():
        raise questions.knowledge_error("KNOWLEDGE_SESSION_UNAVAILABLE")
    rows = await knowledge.session_questions(session, row)
    await knowledge.checked_sources(session, owner, rows, questions.scrubber_for(request))
    response.headers["ETag"] = knowledge.etag(row)
    return {**knowledge.session_summary(row, len(rows)), "expires_at": row.expires_at,
            "questions": [knowledge.question_view(item) for item in rows]}


@router.post("/sessions/{session_id}/answers", dependencies=[Depends(require_csrf)])
async def answer(session_id: Identifier, payload: AnswersInput, request: Request, response: Response,
                 session: Session, owner: Owner, if_match: Match = None):
    await throttle(request, owner, write=True)
    result = await knowledge.submit(session, request, owner, session_id, if_match, payload)
    response.headers["ETag"] = result["etag"]
    return result["answers"]


@router.post("/sessions/{session_id}/complete", dependencies=[Depends(require_csrf)])
async def complete(session_id: Identifier, request: Request, session: Session, owner: Owner, if_match: Match = None):
    await throttle(request, owner, write=True)
    return await knowledge.complete(session, request, owner, session_id, if_match)


@router.get("/attempts")
async def attempts(request: Request, session: Session, owner: Owner, topic_id: Identifier | None = None,
                   cursor: Identifier | None = None, limit: Limit = None):
    config = await throttle(request, owner)
    size = page_size(config, limit)
    if topic_id:
        await topics.get_mastery(session, owner, config, [topic_id])
    query = select(CheckAttempt, CheckSession.topic_ids).join(
        CheckSession, (CheckSession.id == CheckAttempt.session_id) & (CheckSession.user_id == CheckAttempt.user_id),
    ).where(CheckAttempt.user_id == owner).order_by(CheckAttempt.created_at.desc(), CheckAttempt.id.desc())
    if cursor:
        anchor = await session.scalar(select(CheckAttempt).where(CheckAttempt.id == cursor, CheckAttempt.user_id == owner))
        if anchor is None:
            raise questions.invalid()
        query = query.where((CheckAttempt.created_at < anchor.created_at) | (
            (CheckAttempt.created_at == anchor.created_at) & (CheckAttempt.id < anchor.id)
        ))
    items = []
    records = await session.stream(query.limit(size + 1) if not topic_id else query)
    async for row, topic_ids in records:
        if not topic_id or topic_id in topic_ids:
            items.append({"attempt_id": row.id, "session_id": row.session_id, "score": row.score,
                          "topic_ids": topic_ids, "created_at": row.created_at})
        if len(items) > size:
            break
    await records.close()
    return {"attempts": items[:size], "next_cursor": items[size - 1]["attempt_id"] if len(items) > size else None}


@router.get("/attempts/{attempt_id}")
async def attempt_detail(attempt_id: Identifier, request: Request, session: Session, owner: Owner):
    await throttle(request, owner)
    attempt = await session.scalar(select(CheckAttempt).where(
        CheckAttempt.id == attempt_id, CheckAttempt.user_id == owner,
    ))
    if attempt is None:
        raise not_found()
    row = await knowledge.owned_session(session, owner, attempt.session_id)
    question_rows = await knowledge.session_questions(session, row)
    answers = await knowledge.recorded_answers(session, owner, question_rows)
    return {**attempt.result, "session_id": row.id, "created_at": attempt.created_at, "answers": [
        {"question_id": item.id, "answer": answers[item.id].answer_payload,
         "score": answers[item.id].score, **answers[item.id].feedback}
        for item in question_rows if item.id in answers
    ]}

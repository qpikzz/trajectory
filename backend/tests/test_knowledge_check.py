from datetime import timedelta

import pytest
from sqlalchemy import func, select

from trajectory_backend.knowledge_models import CheckAttempt, CheckQuestion, QuestionAttempt, TopicMastery
from trajectory_backend.knowledge_schemas import GeneratedQuestions, Grade, Question
from trajectory_backend.models import utcnow
from trajectory_backend.services.knowledge import _update_mastery

from .conftest import USER_A
from .test_documents import ROOT, client, upload, wait_for_result  # noqa: F401
from .test_plan_tasks import PLAN, seed_tasks, tasks_fixture


KNOWLEDGE = "/api/v1/knowledge-check"
SOURCE = (
    b"Triangles contain three interior angles. Parallel lines maintain their separation. "
    b"Rectangles have four perpendicular corners. Circles have a consistent radius. "
    b"Diameters pass through the center of the circle. Perimeters describe the total boundary length. "
    b"Quadrilaterals contain exactly four sides."
)


def prepare_material(client, auth, headers, *, enable=True):
    response = client.post("/api/v1/curriculum/subjects", cookies=auth, headers=headers,
                           json={"name": "Geometry", "priority_weight": 3})
    assert response.status_code == 201, response.text
    subject_id = response.json()["id"]
    response = upload(client, auth, headers, SOURCE)
    assert response.status_code == 202, response.text
    doc = response.json()
    assert wait_for_result(client, auth, doc["document_id"])["status"] == "ready"
    response = client.patch(ROOT + "/nodes/" + doc["node_id"], cookies=auth, headers=headers,
                            json={"subject_ids": [subject_id], "version": 1})
    assert response.status_code == 200, response.text
    if enable:
        response = client.patch(ROOT + "/documents/" + doc["document_id"] + "/indexing",
                                cookies=auth, headers=headers, json={"indexed": True})
        assert response.status_code == 200, response.text
    response = client.get(KNOWLEDGE + "/topics", cookies=auth)
    assert response.status_code == 200, response.text
    topic, = response.json()["topics"]
    assert topic["source_available"] is enable
    return topic, doc


def finish(client, auth, headers, session_id):
    path = KNOWLEDGE + "/sessions/" + session_id
    response = client.get(path, cookies=auth)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    submitted = []
    for item in response.json()["questions"]:
        assert "answer_key" not in item and "accepted_answers" not in item and "rubric" not in item
        before, _, after = item["prompt"].partition("[…]")
        quote = item["source_quote"]
        submitted.append({"question_id": item["question_id"], "answer": quote[len(before):len(quote) - len(after)]})
    response = client.post(path + "/answers", cookies=auth, headers={**headers, "If-Match": response.headers["etag"]},
                           json={"answers": submitted})
    assert response.status_code == 200, response.text
    assert all(item["score"] == 1 for item in response.json())
    complete_headers = {**headers, "If-Match": response.headers["etag"]}
    response = client.post(path + "/complete", cookies=auth, headers=complete_headers)
    assert response.status_code == 200, response.text
    return response.json(), complete_headers


def test_real_indexed_material_owner_scoping_and_append_only_mastery(client, auth_a, auth_b, csrf_headers):
    topic, _ = prepare_material(client, auth_a, csrf_headers)
    path = KNOWLEDGE + "/sessions"
    payload = {"source": "manual", "topic_ids": [topic["topic_id"]]}
    assert client.post(path, cookies=auth_a, json=payload).status_code == 403
    assert client.post(path, cookies=auth_b, headers=csrf_headers, json=payload).status_code == 404
    created = client.post(path, cookies=auth_a, headers=csrf_headers, json=payload)
    assert created.status_code == 201, created.text
    assert created.json()["question_count"] == 7
    session_id = created.json()["session_id"]
    assert client.get(path + "/" + session_id, cookies=auth_b).status_code == 404
    result, headers = finish(client, auth_a, csrf_headers, session_id)
    assert result["mastery_updates"][0]["mastery"] == pytest.approx(1 - 0.65 ** 7)
    assert result["mastery_updates"][0]["qualified_checks"] == 1
    assert not result["mastered"]
    duplicate = client.post(path + "/" + session_id + "/complete", cookies=auth_a, headers=headers)
    assert duplicate.json() == result

    async def age_qualification():
        async with client.app.state.sessionmaker.begin() as session:
            row = await session.get(TopicMastery, (USER_A, topic["topic_id"]))
            row.last_qualified_at = utcnow() - timedelta(days=3)

    client.portal.call(age_qualification)
    repeated = client.post(path, cookies=auth_a, headers=csrf_headers, json=payload)
    assert repeated.status_code == 201, repeated.text
    next_result, _ = finish(client, auth_a, csrf_headers, repeated.json()["session_id"])
    assert next_result["mastery_updates"][0]["qualified_checks"] == 1
    assert next_result["mastery_updates"][0]["review_step"] == 1
    assert next_result["mastery_updates"][0]["mastery"] == pytest.approx(1 - 0.65 ** 7 * 0.825 ** 7)
    summaries = client.get(KNOWLEDGE + "/attempts", cookies=auth_a, params={"topic_id": topic["topic_id"], "limit": 1}).json()
    assert summaries["attempts"][0]["attempt_id"] == next_result["attempt_id"] and summaries["next_cursor"]
    assert "answers" not in summaries["attempts"][0]
    details = KNOWLEDGE + "/attempts/" + result["attempt_id"]
    assert len(client.get(details, cookies=auth_a).json()["answers"]) == 7
    assert client.get(details, cookies=auth_b).status_code == 404

    async def counts():
        async with client.app.state.sessionmaker() as session:
            return (await session.scalar(select(func.count()).select_from(CheckAttempt)),
                    await session.scalar(select(func.count()).select_from(QuestionAttempt)))

    assert client.portal.call(counts) == (2, 14)

    async def verify_spacing():
        async with client.app.state.sessionmaker.begin() as session:
            settings = client.app.state.settings
            row = await session.get(TopicMastery, (USER_A, topic["topic_id"]))
            now = utcnow()
            row.last_qualified_at = now - timedelta(days=settings.mastery_min_spacing_days - 1)
            unseen = CheckQuestion(id="new-evidence", topic_id=row.topic_id, fingerprint="a" * 64,
                                   definition={"format": "short_answer"})
            answers = {unseen.id: QuestionAttempt(score=1)}
            early, = await _update_mastery(session, USER_A, settings, [unseen], answers, now)
            assert early["qualified_checks"] == 1 and not early["mastered"]
            row.last_qualified_at = now - timedelta(days=settings.mastery_min_spacing_days)
            spaced, = await _update_mastery(session, USER_A, settings, [unseen], answers, now)
            assert spaced["qualified_checks"] == 2 and spaced["mastered"]

    client.portal.call(verify_spacing)


def test_requires_indexed_source_and_discards_ungrounded_llm_questions(client, auth_a, csrf_headers):
    topic, document = prepare_material(client, auth_a, csrf_headers, enable=False)
    payload = {"source": "manual", "topic_ids": [topic["topic_id"]]}
    response = client.post(KNOWLEDGE + "/sessions", cookies=auth_a, headers=csrf_headers, json=payload)
    assert response.status_code == 409 and response.json()["error"]["code"] == "KNOWLEDGE_SOURCE_REQUIRED"
    assert client.patch(ROOT + "/documents/" + document["document_id"] + "/indexing", cookies=auth_a,
                        headers=csrf_headers, json={"indexed": True}).status_code == 200

    class UngroundedGateway:
        calls = 0

        async def structured_complete(self, _task, data, schema, _purpose, _limit, **options):
            self.calls += 1
            assert schema is GeneratedQuestions and options["validation_retries"] == 0
            return GeneratedQuestions(questions=[Question(
                format="short_answer", chunk_id=data["sources"][0]["chunk_id"],
                source_quote="A quote that does not occur in the document.",
                prompt="What does the source say?", accepted_answers=["invalid"],
            )])

    client.app.state.llm_gateway = UngroundedGateway()
    for _ in range(2):
        response = client.post(KNOWLEDGE + "/sessions", cookies=auth_a, headers=csrf_headers, json=payload)
        assert response.status_code == 409 and response.json()["error"]["code"] == "KNOWLEDGE_SESSION_UNAVAILABLE"
    assert client.app.state.llm_gateway.calls == 1


def test_plan_mini_check_reopens_and_confirms_real_task_without_llm(client, auth_a, csrf_headers):
    topic, _ = prepare_material(client, auth_a, csrf_headers)
    task = {**tasks_fixture()[0], "subject_id": topic["subject_id"], "status": "done"}
    seed_tasks(client, [task])

    class NoLLM:
        async def structured_complete(self, *_args, **_kwargs):
            pytest.fail("the mini-check must not call the LLM")

    client.app.state.llm_gateway = NoLLM()
    endpoint = PLAN + "/tasks/" + task["id"] + "/mini-check"
    response = client.post(endpoint, cookies=auth_a, headers=csrf_headers)
    assert response.status_code == 200, response.text
    reopened = client.post(endpoint, cookies=auth_a, headers=csrf_headers)
    assert reopened.json() == response.json()
    result, _ = finish(client, auth_a, csrf_headers, response.json()["check_session_id"])
    assert result["confirmed_plan_task_id"] == task["id"]
    tasks = client.get(PLAN, params={"view": "month", "from": "2026-12-14", "to": "2026-12-20"}, cookies=auth_a)
    stored = tasks.json()["tasks"][0]
    assert stored["status"] == "confirmed" and stored["evidence_attempt_id"] == result["attempt_id"]


def test_explanation_grading_uses_schema_cache_and_user_daily_limit(client, auth_a, csrf_headers):
    topic, _ = prepare_material(client, auth_a, csrf_headers)
    client.app.state.settings.knowledge_explanation_evals_daily_limit = 1

    class RubricGateway:
        generation_calls = 0
        grading_calls = 0

        async def structured_complete(self, _task, data, schema, purpose, _limit, **options):
            assert options == {"validation_retries": 0, "user_id": USER_A}
            if schema is GeneratedQuestions:
                assert purpose == "knowledge_generation"
                self.generation_calls += 1
                source = data["sources"][0]
                return GeneratedQuestions(questions=[Question(
                    format="free_explanation", chunk_id=source["chunk_id"], source_quote=sentence.strip(),
                    prompt=f"Explain principle {index} in your own words.", rubric=["Explain the geometric property."],
                ) for index, sentence in enumerate(SOURCE.decode().split(".")[:-1])])
            assert schema is Grade and purpose == "knowledge_explanation"
            assert data["rubric"] == ["Explain the geometric property."]
            assert set(data) == {"answer", "rubric", "prompt", "source_quote", "language"}
            self.grading_calls += 1
            return Grade(score=0.75, covered_points=data["rubric"])

    gateway = RubricGateway()
    client.app.state.llm_gateway = gateway

    def create():
        response = client.post(KNOWLEDGE + "/sessions", cookies=auth_a, headers=csrf_headers,
                               json={"source": "review", "topic_ids": [topic["topic_id"]]})
        assert response.status_code == 201, response.text
        path = KNOWLEDGE + "/sessions/" + response.json()["session_id"]
        return path, client.get(path, cookies=auth_a).json()

    for locale in ("en", "ru"):
        path, session = create()
        response = client.post(path + "/answers", cookies=auth_a,
                               headers={**csrf_headers, "If-Match": session["etag"], "Accept-Language": locale},
                               json={"answers": [{"question_id": session["questions"][0]["question_id"],
                                                  "answer": "Each triangle has three angles."}]})
        assert response.status_code == 200 and response.json()[0]["score"] == 0.75
    assert gateway.grading_calls == 1
    assert gateway.generation_calls == 1
    blocked = client.post(path + "/answers", cookies=auth_a,
                          headers={**csrf_headers, "If-Match": response.headers["etag"]},
                          json={"answers": [{"question_id": session["questions"][1]["question_id"],
                                             "answer": "Parallel lines do not converge."}]})
    assert blocked.status_code == 429 and blocked.json()["error"]["code"] == "KNOWLEDGE_EVAL_LIMIT"
    assert gateway.grading_calls == 1

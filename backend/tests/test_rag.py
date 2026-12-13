from __future__ import annotations

from types import SimpleNamespace

import pytest

from trajectory_backend.document_models import StoredDocument
from trajectory_backend.llm_gateway import LLMText
from trajectory_backend.models import StorageNode
from trajectory_backend.services import rag

from .conftest import USER_A, USER_B


def seed_document(client, user_id: str, name: str, text: str, *, indexed: bool = True) -> str:
    async def create():
        settings = client.app.state.settings
        async with client.app.state.sessionmaker.begin() as session:
            node = StorageNode(user_id=user_id, kind="document", display_name=name)
            session.add(node)
            await session.flush()
            document = StoredDocument(
                node_id=node.id,
                user_id=user_id,
                document_type="text",
                media_type="text/markdown",
                extension="md",
                size_bytes=len(text.encode("utf-8")),
                checksum="0" * 64,
                status="ready",
                extracted_text=text,
                indexed=False,
            )
            session.add(document)
            await session.flush()
            await rag.index_document(session, settings, user_id, document, None)
            if not indexed:
                document.indexed = False
            return document.id

    return client.portal.call(create)


def search(client, user_id: str, query: str, gateway=None):
    async def run():
        async with client.app.state.sessionmaker() as session:
            return await rag.search(
                session, client.app.state.settings, user_id, query, gateway=gateway,
            )

    return client.portal.call(run)


def test_indexing_and_search_are_owner_scoped(client, auth_a, auth_b):
    seed_document(client, USER_A, "biology.md", "canary-alpha mitosis and cell division")
    seed_document(client, USER_B, "history.md", "canary-beta ancient rome and senate")

    own = search(client, USER_A, "mitosis")
    assert own
    assert own[0]["document_name"] == "biology.md"
    assert "canary-alpha" in own[0]["content"]
    assert all("canary-beta" not in item["content"] for item in own)

    foreign = search(client, USER_A, "canary-beta")
    assert all(item["document_name"] != "history.md" for item in foreign)
    assert all("canary-beta" not in item["content"] for item in foreign)


def test_excluded_document_is_not_searchable(client, auth_a):
    seed_document(client, USER_A, "excluded.md", "unique-excluded-marker photosynthesis", indexed=False)
    assert search(client, USER_A, "photosynthesis") == []


def test_lexical_fallback_without_gateway(client, auth_a):
    seed_document(client, USER_A, "math.md", "derivative limits and integrals")
    result = search(client, USER_A, "integrals")
    assert result and result[0]["document_name"] == "math.md"
    assert result[0]["tainted"] is True


def test_chunk_text_overlap_and_bounds():
    text = " ".join(f"word{index}" for index in range(200))
    chunks = rag.chunk_text(text, target_tokens=32, overlap_tokens=4)
    assert len(chunks) > 1
    assert chunks[0] != chunks[1]
    assert all(len(chunk) <= 32 * 4 + 32 for chunk in chunks)


class FakeGateway:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, *args, **kwargs) -> LLMText:
        self.calls += 1
        return LLMText(content="earlier summary", model="mock", provider="mock")


def test_summary_is_cached_per_chat_and_window(client):
    gateway = FakeGateway()
    messages = [
        SimpleNamespace(id="m1", role="user", content="first"),
        SimpleNamespace(id="m2", role="assistant", content="second"),
    ]

    async def run():
        async with client.app.state.sessionmaker.begin() as session:
            first = await rag.summarize_history(
                session, client.app.state.settings, gateway, "chat-1", USER_A, messages,
            )
            second = await rag.summarize_history(
                session, client.app.state.settings, gateway, "chat-1", USER_A, messages,
            )
            other = await rag.summarize_history(
                session, client.app.state.settings, gateway, "chat-2", USER_A, messages,
            )
            return first, second, other

    first, second, other = client.portal.call(run)
    assert first == second == other == "earlier summary"
    assert gateway.calls == 2


@pytest.mark.asyncio
async def test_gateway_embed_uses_mock_provider():
    from trajectory_backend.config import Settings
    from trajectory_backend.llm_gateway import LLMGateway, MockLLMProvider, ModelRegistry

    settings = Settings(_env_file=None, gigachat_embedding_model="test-embedding")
    provider = MockLLMProvider()
    gateway = LLMGateway(provider, ModelRegistry(settings))
    vector = await gateway.embed("derivative of x squared")
    assert vector
    assert len(vector) == 64
    assert provider.embedding_calls[0][0] == "test-embedding"
    assert provider.embedding_calls[0][1] == "derivative of x squared"

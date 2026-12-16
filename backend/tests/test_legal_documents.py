import json
from datetime import datetime, timezone


from trajectory_backend.db import set_database_owner


PRIVACY = "/api/v1/privacy"


def publish(directory, kind, version, scope="_"):
    target = directory / kind / scope / version
    target.mkdir(parents=True, exist_ok=True)
    (target / "metadata.json").write_text(json.dumps({
        "effective_at": datetime(2026, 1, 1, tzinfo=timezone.utc).isoformat(),
    }), encoding="utf-8")
    (target / "ru.md").write_text("Synthetic acceptance-test document.", encoding="utf-8")


def test_draft_marker_is_not_a_publication_even_after_effective_date(client, tmp_path):
    client.app.state.settings.privacy_documents_dir = tmp_path
    publish(tmp_path, "privacy_policy", "v0.1")
    body = tmp_path / "privacy_policy" / "_" / "v0.1" / "ru.md"
    body.write_text("# Fixture\n\nПроект для согласования", encoding="utf-8")
    assert client.get(PRIVACY + "/documents/privacy_policy?locale=ru").status_code == 404

def test_terms_publication_is_read_only(client, tmp_path):
    client.app.state.settings.privacy_documents_dir = tmp_path
    publish(tmp_path, "terms", "v0.1")
    response = client.get(PRIVACY + "/documents/terms?locale=ru")
    assert response.status_code == 200
    assert response.json()["version"] == "v0.1"
    assert client.get(PRIVACY + "/consents").status_code == 404

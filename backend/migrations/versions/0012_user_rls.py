"""Apply owner isolation to all existing user-scoped tables."""

from alembic import op

revision = "0012_user_rls"
down_revision = "0011_notes_schema"
branch_labels = None
depends_on = None


NEW_TABLES = (
    "chats", "messages", "storage_node", "note", "note_version", "note_link",
    "stored_document", "document_reservation", "user_profiles", "onboarding_progress",
    "onboarding_answers", "user_goals", "student_profile", "onboarding_llm_budget",
    "onboarding_clarification", "consent_record", "email_verification_challenge", "sessions",
)
EXISTING_POLICIES = {
    "subject": ("schedule_owner", "schedule_user_id"),
    "semester": ("schedule_owner", "schedule_user_id"),
    "schedule_pattern": ("schedule_owner", "schedule_user_id"),
    "deadline": ("schedule_owner", "schedule_user_id"),
    "weekly_plan": ("weekly_plan_owner", "schedule_user_id"),
    "llm_usage": ("llm_usage_owner", "llm_user_id"),
    "llm_usage_preferences": ("llm_usage_owner", "llm_user_id"),
}


def owner_predicate(setting: str) -> str:
    return f"user_id = nullif(current_setting('trajectory.{setting}', true), '')"


def change_policy(table: str, policy: str, setting: str) -> None:
    owner = owner_predicate(setting)
    op.execute(f"ALTER POLICY {policy} ON {table} USING ({owner}) WITH CHECK ({owner})")


def upgrade() -> None:
    if op.get_context().dialect.name != "postgresql":
        return
    owner = owner_predicate("user_id")
    for table in NEW_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY user_owner ON {table} USING ({owner}) WITH CHECK ({owner})")
    for table, (policy, _) in EXISTING_POLICIES.items():
        change_policy(table, policy, "user_id")
    op.execute("""
        CREATE POLICY session_token_lookup ON sessions FOR SELECT
        USING (token_hash = nullif(current_setting('trajectory.session_token_hash', true), ''))
    """)


def downgrade() -> None:
    if op.get_context().dialect.name != "postgresql":
        return
    op.execute("DROP POLICY session_token_lookup ON sessions")
    for table, (policy, setting) in EXISTING_POLICIES.items():
        change_policy(table, policy, setting)
    for table in NEW_TABLES:
        op.execute(f"DROP POLICY user_owner ON {table}")
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")

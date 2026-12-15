"""knowledge check and mastery

Revision ID: 0025_knowledge_check
Revises: 0024_chat_subject
Create Date: 2026-12-15 00:51:44.536536

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0025_knowledge_check'
down_revision: Union[str, Sequence[str], None] = '0024_chat_subject'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
OWNER_TABLES = ("check_session", "check_question", "topic_mastery", "question_cache")
ATTEMPT_TABLES = ("check_attempt", "question_attempt")


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('check_session',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('topic_ids', sa.JSON(), nullable=False),
        sa.Column('source', sa.String(length=20), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('plan_task_id', sa.String(length=36), nullable=True),
        sa.Column('plan_task_version', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='check_session_owner_key')
    )
    op.create_index(op.f('ix_check_session_user_id'), 'check_session', ['user_id'], unique=False)
    op.create_table('question_cache',
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('cache_key', sa.String(length=64), nullable=False),
        sa.Column('result', sa.JSON(none_as_null=True), nullable=True),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', 'cache_key')
    )
    op.create_table('topic_mastery',
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('topic_id', sa.String(length=36), nullable=False),
        sa.Column('value', sa.Double(), nullable=False),
        sa.Column('qualified_checks', sa.Integer(), nullable=False),
        sa.Column('last_qualified_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('last_checked_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('next_review_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('review_step', sa.Integer(), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.CheckConstraint('value BETWEEN 0 AND 1', name='topic_mastery_value'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', 'topic_id')
    )
    op.create_table('check_attempt',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('session_id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('score', sa.Double(), nullable=False),
        sa.Column('source_hash', sa.String(length=64), nullable=False),
        sa.Column('result', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('score BETWEEN 0 AND 1', name='check_attempt_score'),
        sa.ForeignKeyConstraint(['session_id', 'user_id'], ['check_session.id', 'check_session.user_id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('session_id', 'user_id', name='check_attempt_once')
    )
    op.create_index(op.f('ix_check_attempt_user_id'), 'check_attempt', ['user_id'], unique=False)
    op.create_table('check_question',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('session_id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('topic_id', sa.String(length=36), nullable=False),
        sa.Column('ordinal', sa.Integer(), nullable=False),
        sa.Column('chunk_id', sa.String(length=36), nullable=False),
        sa.Column('document_id', sa.String(length=36), nullable=False),
        sa.Column('fingerprint', sa.String(length=64), nullable=False),
        sa.Column('generation_version', sa.String(length=24), nullable=False),
        sa.Column('definition', sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(['session_id', 'user_id'], ['check_session.id', 'check_session.user_id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='check_question_owner_key')
    )
    op.create_index(op.f('ix_check_question_session_id'), 'check_question', ['session_id'], unique=False)
    op.create_index(op.f('ix_check_question_user_id'), 'check_question', ['user_id'], unique=False)
    op.create_table('question_attempt',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('question_id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('answer_payload', sa.JSON(), nullable=False),
        sa.Column('answer_hash', sa.String(length=64), nullable=False),
        sa.Column('score', sa.Double(), nullable=False),
        sa.Column('feedback', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('score BETWEEN 0 AND 1', name='question_attempt_score'),
        sa.ForeignKeyConstraint(['question_id', 'user_id'], ['check_question.id', 'check_question.user_id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('question_id', name='question_attempt_once')
    )
    op.create_index(op.f('ix_question_attempt_question_id'), 'question_attempt', ['question_id'], unique=False)
    op.create_index(op.f('ix_question_attempt_user_id'), 'question_attempt', ['user_id'], unique=False)
    if op.get_context().dialect.name == "postgresql":
        for table in (*OWNER_TABLES, *ATTEMPT_TABLES):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        for table in OWNER_TABLES:
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")
        for table in ATTEMPT_TABLES:
            op.execute(f"CREATE POLICY attempt_read ON {table} FOR SELECT USING ({OWNER})")
            op.execute(f"CREATE POLICY attempt_insert ON {table} FOR INSERT WITH CHECK ({OWNER})")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f('ix_question_attempt_user_id'), table_name='question_attempt')
    op.drop_index(op.f('ix_question_attempt_question_id'), table_name='question_attempt')
    op.drop_table('question_attempt')
    op.drop_index(op.f('ix_check_question_user_id'), table_name='check_question')
    op.drop_index(op.f('ix_check_question_session_id'), table_name='check_question')
    op.drop_table('check_question')
    op.drop_index(op.f('ix_check_attempt_user_id'), table_name='check_attempt')
    op.drop_table('check_attempt')
    op.drop_table('topic_mastery')
    op.drop_table('question_cache')
    op.drop_index(op.f('ix_check_session_user_id'), table_name='check_session')
    op.drop_table('check_session')

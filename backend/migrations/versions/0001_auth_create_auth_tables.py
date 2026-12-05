"""Create auth tables

Revision ID: 0001_auth
Revises: none
Create Date: 2026-12-05 10:34:24.710999

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0001_auth'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'auth_attempt_state',
        sa.Column('bucket', sa.String(length=48), nullable=False),
        sa.Column('subject_hash', sa.String(length=64), nullable=False),
        sa.Column('failures', sa.JSON(), nullable=False),
        sa.Column('locked_until', sa.BigInteger(), nullable=False),
        sa.Column('last_lock_at', sa.BigInteger(), nullable=False),
        sa.Column('last_lock_duration', sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint('bucket', 'subject_hash'),
        if_not_exists=True,
    )
    op.create_table(
        'age_verification_token',
        sa.Column('token_hmac', sa.String(length=64), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('token_hmac'),
        if_not_exists=True,
    )
    op.create_index(op.f('ix_age_verification_token_expires_at'), 'age_verification_token', ['expires_at'], unique=False, if_not_exists=True)
    op.create_table(
        'auth_rate_counter',
        sa.Column('bucket', sa.String(length=48), nullable=False),
        sa.Column('subject_hash', sa.String(length=64), nullable=False),
        sa.Column('window_start', sa.BigInteger(), nullable=False),
        sa.Column('count', sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint('bucket', 'subject_hash', 'window_start'),
        if_not_exists=True,
    )
    op.create_table(
        'users',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('email_normalized', sa.String(length=254), nullable=False),
        sa.Column('username', sa.String(length=20), nullable=False),
        sa.Column('display_name', sa.String(length=40), nullable=False),
        sa.Column('password_hash', sa.String(length=256), nullable=False),
        sa.Column('password_algo', sa.String(length=16), nullable=False),
        sa.Column('role', sa.String(length=8), nullable=False),
        sa.Column('plan', sa.String(length=8), nullable=False),
        sa.Column('status', sa.String(length=8), nullable=False),
        sa.Column('email_verified_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("plan IN ('free', 'plus', 'pro')", name='user_plan'),
        sa.CheckConstraint("role IN ('user', 'admin')", name='user_role'),
        sa.CheckConstraint("status IN ('pending', 'active', 'disabled')", name='user_status'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('email_normalized'),
        sa.UniqueConstraint('username'),
        if_not_exists=True,
    )
    op.create_table(
        'consent_record',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('consent_type', sa.String(length=32), nullable=False),
        sa.Column('document_version', sa.String(length=32), nullable=False),
        sa.Column('accepted_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('source', sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'consent_type', 'document_version'),
        if_not_exists=True,
    )
    op.create_table(
        'email_verification_challenge',
        sa.Column('id_hmac', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id_hmac'),
        if_not_exists=True,
    )
    op.create_index(op.f('ix_email_verification_challenge_expires_at'), 'email_verification_challenge', ['expires_at'], unique=False, if_not_exists=True)
    op.create_index(op.f('ix_email_verification_challenge_user_id'), 'email_verification_challenge', ['user_id'], unique=False, if_not_exists=True)
    op.create_table(
        'sessions',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('last_seen_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('absolute_expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('user_agent_raw', sa.String(length=512), nullable=False),
        sa.Column('ip_truncated', sa.String(length=48), nullable=False),
        sa.Column('role_at_issue', sa.String(length=8), nullable=False),
        sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('token_hash'),
        if_not_exists=True,
    )
    op.create_index('ix_sessions_user_revoked', 'sessions', ['user_id', 'revoked_at'], unique=False, if_not_exists=True)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_sessions_user_revoked', table_name='sessions')
    op.drop_table('sessions')
    op.drop_index(op.f('ix_email_verification_challenge_user_id'), table_name='email_verification_challenge')
    op.drop_index(op.f('ix_email_verification_challenge_expires_at'), table_name='email_verification_challenge')
    op.drop_table('email_verification_challenge')
    op.drop_table('consent_record')
    op.drop_table('users')
    op.drop_table('auth_rate_counter')
    op.drop_table('auth_attempt_state')
    op.drop_index(op.f('ix_age_verification_token_expires_at'), table_name='age_verification_token')
    op.drop_table('age_verification_token')

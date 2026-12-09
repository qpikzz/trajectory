"""manual schedule

Revision ID: 0007_manual_schedule
Revises: 0006_documents
Create Date: 2026-12-09 11:54:26.755927

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0007_manual_schedule'
down_revision: Union[str, Sequence[str], None] = '0006_documents'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('semester',
        sa.Column('start_date', sa.Date(), nullable=False),
        sa.Column('end_date', sa.Date(), nullable=False),
        sa.Column('first_week_parity', sa.String(length=4), nullable=False),
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.CheckConstraint("first_week_parity IN ('odd', 'even')", name='semester_parity_valid'),
        sa.CheckConstraint('start_date <= end_date', name='semester_dates_valid'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='semester_owner_key')
    )
    op.create_index(op.f('ix_semester_user_id'), 'semester', ['user_id'], unique=False)
    op.create_table('subject',
        sa.Column('name', sa.String(length=120), nullable=False),
        sa.Column('priority_weight', sa.Integer(), nullable=False),
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.CheckConstraint('priority_weight BETWEEN 1 AND 5', name='subject_weight_valid'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id', 'user_id', name='subject_owner_key')
    )
    op.create_index(op.f('ix_subject_user_id'), 'subject', ['user_id'], unique=False)
    op.create_table('deadline',
        sa.Column('subject_id', sa.String(length=36), nullable=False),
        sa.Column('title', sa.String(length=120), nullable=False),
        sa.Column('due_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('weight', sa.Integer(), nullable=False),
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.CheckConstraint('weight BETWEEN 1 AND 5', name='deadline_weight_valid'),
        sa.ForeignKeyConstraint(['subject_id', 'user_id'], ['subject.id', 'subject.user_id'], name='deadline_subject_owner'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_deadline_user_id'), 'deadline', ['user_id'], unique=False)
    op.create_table('schedule_pattern',
        sa.Column('subject_id', sa.String(length=36), nullable=False),
        sa.Column('semester_id', sa.String(length=36), nullable=False),
        sa.Column('weekday', sa.Integer(), nullable=False),
        sa.Column('start_time', sa.Time(), nullable=False),
        sa.Column('end_time', sa.Time(), nullable=False),
        sa.Column('parity', sa.String(length=5), nullable=False),
        sa.Column('place', sa.String(length=120), server_default='', nullable=False),
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.CheckConstraint("parity IN ('every', 'even', 'odd')", name='pattern_parity_valid'),
        sa.CheckConstraint('start_time < end_time', name='pattern_times_valid'),
        sa.CheckConstraint('weekday BETWEEN 1 AND 7', name='pattern_weekday_valid'),
        sa.ForeignKeyConstraint(['semester_id', 'user_id'], ['semester.id', 'semester.user_id'], name='pattern_semester_owner'),
        sa.ForeignKeyConstraint(['subject_id', 'user_id'], ['subject.id', 'subject.user_id'], name='pattern_subject_owner'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_schedule_pattern_user_id'), 'schedule_pattern', ['user_id'], unique=False)

    if op.get_context().dialect.name == "postgresql":
        owner = "user_id = nullif(current_setting('trajectory.schedule_user_id', true), '')"
        for table in ("semester", "subject", "deadline", "schedule_pattern"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY schedule_owner ON {table} USING ({owner}) WITH CHECK ({owner})")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f('ix_schedule_pattern_user_id'), table_name='schedule_pattern')
    op.drop_table('schedule_pattern')
    op.drop_index(op.f('ix_deadline_user_id'), table_name='deadline')
    op.drop_table('deadline')
    op.drop_index(op.f('ix_subject_user_id'), table_name='subject')
    op.drop_table('subject')
    op.drop_index(op.f('ix_semester_user_id'), table_name='semester')
    op.drop_table('semester')

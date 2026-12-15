"""Single-use admin reauthentication and append-only plan history."""

from alembic import op
import sqlalchemy as sa

revision = "0026_billing"
down_revision = "0025_knowledge_check"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("plan_changed_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "admin_reauth",
        sa.Column("session_id", sa.String(36), sa.ForeignKey("sessions.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("action", sa.String(32), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code_hmac", sa.String(64)),
        sa.Column("token_hash", sa.String(64)),
        sa.Column("attempts", sa.Integer, nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_admin_reauth_user_id", "admin_reauth", ["user_id"])
    op.create_table(
        "plan_change_audit",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("actor_ref", sa.String(64), nullable=False),
        sa.Column("target_ref", sa.String(64), nullable=False),
        sa.Column("old_plan", sa.String(8), nullable=False),
        sa.Column("new_plan", sa.String(8), nullable=False),
        sa.Column("reason_code", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("old_plan IN ('free','plus','pro') AND new_plan IN ('free','plus','pro') "
                           "AND old_plan <> new_plan", name="plan_change_distinct"),
        sa.CheckConstraint("reason_code IN ('pilot','support','correction')", name="plan_change_reason"),
    )
    if op.get_bind().dialect.name == "postgresql":
        owner = "nullif(current_setting('trajectory.user_id', true), '')"
        admin = f"EXISTS (SELECT 1 FROM users WHERE id = {owner} AND role = 'admin' AND status = 'active')"
        for table in ("admin_reauth", "plan_change_audit"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY admin_reauth_owner ON admin_reauth USING (user_id = {owner} AND {admin})")
        op.execute(f"CREATE POLICY plan_audit_insert ON plan_change_audit FOR INSERT WITH CHECK ({admin})")
        op.execute(f"CREATE POLICY plan_audit_read ON plan_change_audit FOR SELECT USING ({admin})")
        op.execute("REVOKE UPDATE, DELETE ON plan_change_audit FROM trajectory_app")
    elif op.get_bind().dialect.name == "sqlite":
        for operation in ("UPDATE", "DELETE"):
            op.execute(f"CREATE TRIGGER plan_audit_no_{operation.lower()} BEFORE {operation} ON plan_change_audit "
                       "BEGIN SELECT RAISE(ABORT, 'append-only'); END")


def downgrade() -> None:
    op.drop_table("plan_change_audit")
    op.drop_table("admin_reauth")
    op.drop_column("users", "plan_changed_at")

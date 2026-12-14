"""Add profile catalogs, visual slots, showcase and public share links."""

import sqlalchemy as sa
from alembic import op

from trajectory_backend.profile_catalog import (
    PROFILE_AVATARS,
    PROFILE_BACKGROUNDS,
    PROFILE_FRAMES,
    PROFILE_THEMES,
)

revision = "0023_profile_visuals"
down_revision = "0022_consent_decisions"
branch_labels = None
depends_on = None

OWNER = "user_id = nullif(current_setting('trajectory.user_id', true), '')"
SHARE_TOKEN = "share_token_hash = nullif(current_setting('trajectory.share_token_hash', true), '')"


def catalog_table(name: str, *columns: sa.Column) -> sa.Table:
    return sa.table(name, *columns)


def upgrade() -> None:
    themes = catalog_table(
        "profile_themes",
        sa.column("id", sa.String),
        sa.column("name_key", sa.String),
        sa.column("background_token", sa.String),
        sa.column("accent_token", sa.String),
        sa.column("frame_token", sa.String),
        sa.column("required_plan", sa.String),
        sa.column("is_active", sa.Boolean),
        sa.column("sort_order", sa.Integer),
    )
    backgrounds = catalog_table(
        "profile_backgrounds",
        sa.column("id", sa.String),
        sa.column("asset_key", sa.String),
        sa.column("required_plan", sa.String),
        sa.column("is_active", sa.Boolean),
        sa.column("sort_order", sa.Integer),
    )
    frames = catalog_table(
        "profile_frames",
        sa.column("id", sa.String),
        sa.column("asset_key", sa.String),
        sa.column("required_plan", sa.String),
        sa.column("is_active", sa.Boolean),
        sa.column("sort_order", sa.Integer),
    )
    avatars = catalog_table(
        "profile_avatars",
        sa.column("id", sa.String),
        sa.column("asset_path", sa.String),
        sa.column("alt_text_key", sa.String),
        sa.column("is_active", sa.Boolean),
    )

    op.create_table(
        "profile_themes",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("name_key", sa.String(128), nullable=False),
        sa.Column("background_token", sa.String(64), nullable=False),
        sa.Column("accent_token", sa.String(64), nullable=False),
        sa.Column("frame_token", sa.String(64), nullable=False),
        sa.Column("required_plan", sa.String(8)),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.CheckConstraint(
            "required_plan IS NULL OR required_plan IN ('plus', 'pro')",
            name="profile_theme_required_plan",
        ),
    )
    op.create_table(
        "profile_backgrounds",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("asset_key", sa.String(64), nullable=False),
        sa.Column("required_plan", sa.String(8)),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "profile_frames",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("asset_key", sa.String(64), nullable=False),
        sa.Column("required_plan", sa.String(8)),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "profile_avatars",
        sa.Column("id", sa.String(16), primary_key=True),
        sa.Column("asset_path", sa.String(128), nullable=False),
        sa.Column("alt_text_key", sa.String(128), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )

    op.bulk_insert(themes, [dict(row, is_active=True) for row in PROFILE_THEMES])
    op.bulk_insert(backgrounds, [dict(row, is_active=True) for row in PROFILE_BACKGROUNDS])
    op.bulk_insert(frames, [dict(row, is_active=True) for row in PROFILE_FRAMES])
    op.bulk_insert(avatars, [dict(row, is_active=True) for row in PROFILE_AVATARS])

    with op.batch_alter_table("user_profiles") as batch:
        batch.add_column(
            sa.Column("theme_id", sa.String(32), nullable=False, server_default="theme_default"),
        )
        batch.add_column(sa.Column("background_id", sa.String(32)))
        batch.add_column(sa.Column("frame_id", sa.String(32)))
        batch.add_column(sa.Column("share_token_hash", sa.String(64)))
        batch.add_column(sa.Column("share_token_created_at", sa.DateTime(timezone=True)))
        batch.add_column(sa.Column("username_changed_at", sa.DateTime(timezone=True)))
        batch.create_foreign_key(
            "fk_user_profiles_theme", "profile_themes", ["theme_id"], ["id"],
        )
        batch.create_foreign_key(
            "fk_user_profiles_background", "profile_backgrounds", ["background_id"], ["id"],
        )
        batch.create_foreign_key(
            "fk_user_profiles_frame", "profile_frames", ["frame_id"], ["id"],
        )
        batch.create_unique_constraint(
            "uq_user_profiles_share_token_hash", ["share_token_hash"],
        )


    op.create_table(
        "profile_showcase",
        sa.Column(
            "user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True,
        ),
        sa.Column("achievement_id", sa.String(36), primary_key=True),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_profile_showcase_owner_position", "profile_showcase", ["user_id", "position"])
    op.create_table(
        "username_history",
        sa.Column("username", sa.String(20), primary_key=True),
        sa.Column(
            "user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reserved_until", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("username", name="uq_username_history_username"),
    )
    op.create_index(
        "ix_username_history_owner_reserved", "username_history", ["user_id", "reserved_until"],
    )
    op.add_column("consent_decision", sa.Column("snapshot", sa.JSON(), nullable=True))

    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE user_profiles DROP CONSTRAINT IF EXISTS user_profile_privacy")
        op.execute(
            "ALTER TABLE user_profiles ADD CONSTRAINT user_profile_privacy "
            "CHECK (privacy_mode IN ('private', 'link'))"
        )
        for table in ("profile_showcase", "username_history"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
            op.execute(f"CREATE POLICY user_owner ON {table} USING ({OWNER}) WITH CHECK ({OWNER})")
        op.execute(f"CREATE POLICY share_token_lookup ON user_profiles FOR SELECT USING ({SHARE_TOKEN})")


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS share_token_lookup ON user_profiles")
        for table in ("profile_showcase", "username_history"):
            op.execute(f"DROP POLICY IF EXISTS user_owner ON {table}")
            op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE user_profiles DROP CONSTRAINT IF EXISTS user_profile_privacy")
        op.execute(
            "ALTER TABLE user_profiles ADD CONSTRAINT user_profile_privacy "
            "CHECK (privacy_mode = 'private')"
        )
    op.drop_index("ix_username_history_owner_reserved", table_name="username_history")
    op.drop_column("consent_decision", "snapshot")
    op.drop_table("username_history")
    op.drop_index("ix_profile_showcase_owner_position", table_name="profile_showcase")
    op.drop_table("profile_showcase")
    with op.batch_alter_table("user_profiles") as batch:
        batch.drop_constraint("fk_user_profiles_frame", type_="foreignkey")
        batch.drop_constraint("fk_user_profiles_background", type_="foreignkey")
        batch.drop_constraint("fk_user_profiles_theme", type_="foreignkey")
        batch.drop_column("username_changed_at")
        batch.drop_column("share_token_created_at")
        batch.drop_column("share_token_hash")
        batch.drop_column("frame_id")
        batch.drop_column("background_id")
        batch.drop_column("theme_id")
    op.drop_table("profile_avatars")
    op.drop_table("profile_frames")
    op.drop_table("profile_backgrounds")
    op.drop_table("profile_themes")

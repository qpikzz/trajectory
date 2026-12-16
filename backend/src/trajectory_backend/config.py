from __future__ import annotations

from pathlib import Path
from datetime import time
from typing import Literal

from pydantic import Field, PositiveFloat, PositiveInt, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("gigachat_ca_bundle", mode="before")
    @classmethod
    def blank_ca_bundle(cls, value):
        if isinstance(value, str) and not value.strip():
            return None
        return value

    app_env: str = "dev"
    database_url: str = "sqlite+aiosqlite:///./trajectory.db"

    allowed_origins: list[str] = []

    auth_hmac_key: SecretStr = SecretStr("")
    auth_2fa_enabled: bool = False
    auth_enable_test_registration: bool = False
    auth_public_signup_without_email: bool = False
    auth_session_idle_days: int = 7
    auth_session_absolute_days: int = 30
    auth_admin_idle_min: int = 30
    auth_admin_absolute_hours: int = 8
    auth_login_fail_window_min: PositiveInt = 15
    auth_login_fail_threshold: PositiveInt = 5
    auth_login_lock_min: PositiveInt = 15
    auth_lock_multiplier: PositiveInt = 2
    auth_lock_max_minutes: PositiveInt = 1440
    rate_login_attempt: PositiveInt = 10
    rate_register_ip_hour: PositiveInt = 5
    rate_register_ip_day: PositiveInt = 20
    rate_register_account_hour: PositiveInt = 8
    rate_username_check: PositiveInt = 20
    rate_username_account_minute: PositiveInt = 60
    rate_code_verify: PositiveInt = 20
    privacy_documents_dir: Path = Path("legal-documents")
    privacy_policy_document_version: str = "v0.1"
    privacy_public_profile_document_version: str | None = None
    privacy_cross_border_versions: dict[Literal["openrouter", "claude"], str] = Field(default_factory=dict)
    rate_privacy_read: PositiveInt = 60
    rate_privacy_write: PositiveInt = 10
    rate_account_delete: PositiveInt = 3
    rate_deletion_cancel: PositiveInt = 5
    rate_deletion_cancel_token: PositiveInt = 3
    privacy_deletion_delay_hours: PositiveInt = 1
    privacy_cancel_token_ttl_hours: PositiveInt = 24
    privacy_deletion_max_attempts: PositiveInt = 5
    privacy_backup_retention_days: int = 0
    privacy_log_retention_days: int = 0
    privacy_audit_retention_days: int = 0
    rate_email_change: PositiveInt = 3
    rate_settings_read: PositiveInt = 60
    rate_settings_write: PositiveInt = 30
    rate_session_read: PositiveInt = 60
    rate_guide_read: PositiveInt = 80
    rate_guide_write: PositiveInt = 40
    auth_code_ttl_min: PositiveInt = 10
    auth_code_max_attempts: PositiveInt = 5
    auth_code_resend_seconds: PositiveInt = 60
    auth_code_max_per_hour: PositiveInt = 5
    auth_login_challenge_ttl_min: PositiveInt = 10
    auth_trusted_device_days: PositiveInt = 30
    auth_reset_token_ttl_min: PositiveInt = 15
    rate_password_forgot: PositiveInt = 5
    rate_password_forgot_email: PositiveInt = 3
    auth_pending_ttl_hours: PositiveInt = 24
    auth_pd_document_version: str = "v0.1"
    auth_terms_document_version: str = "v0.1"
    auth_ai_provider_document_version: str | None = None
    auth_reserved_usernames: frozenset[str] = frozenset()
    auth_blocked_name_words: tuple[str, ...] = (
        "fuck", "shit", "bitch", "бляд", "пизд", "хуй", "ебан",
    )
    argon2_time_cost: int = 2
    argon2_memory_kib: int = 19456
    argon2_parallelism: int = 1
    argon2_hash_len: int = 32
    argon2_salt_len: int = 16

    app_default_locale: Literal["ru", "en", "zh"] = "ru"
    app_public_url: str = "http://localhost:8080"
    mail_provider: Literal["mailpit", "smtp"] = "mailpit"
    mail_smtp_host: str = "localhost"
    mail_smtp_port: int = 587
    mail_smtp_username: str = ""
    mail_smtp_password: SecretStr = SecretStr("")
    mail_smtp_starttls: bool = True
    mail_smtp_ssl: bool = False
    mail_smtp_timeout_seconds: PositiveFloat = 15.0
    mail_from_email: str = "no-reply@trajectory.local"
    mail_from_name: str = "trajectory"
    mail_daily_quota: PositiveInt = 200
    mail_warn_threshold: PositiveInt = 150

    onboarding_age_min: int = 14
    onboarding_age_max: int = 100
    onboarding_age_tz: str = "Europe/Moscow"
    onboarding_age_refusal_limit: int = 3
    onboarding_age_block_hours: int = 24
    onboarding_interest_max: PositiveInt = 5
    onboarding_custom_interest_max: PositiveInt = 40
    onboarding_who_other_max: PositiveInt = 60
    onboarding_goal_max: PositiveInt = 500
    onboarding_study_comment_max: PositiveInt = 300
    onboarding_extra_info_max: PositiveInt = 1000
    onboarding_clarification_max: PositiveInt = 2
    onboarding_llm_calls_per_run: PositiveInt = 4
    onboarding_restart_hours: PositiveInt = 24
    onboarding_generic_min_length: PositiveInt = 15
    onboarding_generic_min_unique_tokens: PositiveInt = 3
    onboarding_goal_refusal_patterns: tuple[str, ...] = (
        "нет",
        "не знаю",
        "пока не знаю",
        "без понятия",
        "не определился",
        "не уверен",
        "хз",
        "n/a",
        "none",
        "no",
        "i don't know",
        "not sure",
        "不知道",
        "不确定",
        "没有目标",
        "-",
    )
    onboarding_generic_words: tuple[str, ...] = (
        "хочу",
        "стать",
        "учиться",
        "развиваться",
        "много",
        "всего",
        "чего",
        "что",
        "как",
        "это",
    )
    rate_onboarding_save: PositiveInt = 60
    rate_profile_patch: PositiveInt = 30
    rate_profile_read: PositiveInt = 60
    rate_public_profile: PositiveInt = 60
    profile_showcase_max: PositiveInt = 6
    profile_username_change_days: PositiveInt = 30
    profile_username_reserve_days: PositiveInt = 90
    profile_background_default_id: str | None = None
    profile_frame_default_id: str | None = None
    rate_llm_onboarding: PositiveInt = 20
    llm_cache_ttl_days: PositiveInt = 30

    plan_config_version: str = Field(default="v0.1", min_length=1, max_length=32)
    plan_free_model_class: str = "basic"
    plan_plus_model_class: str = "standard"
    plan_pro_model_class: str = "advanced"
    plan_free_max_file_bytes: PositiveInt | None = None
    plan_plus_max_file_bytes: PositiveInt | None = None
    plan_pro_max_file_bytes: PositiveInt | None = None
    rate_billing_read: PositiveInt = 60
    rate_admin_reauth: PositiveInt = 10
    rate_admin_mutation: PositiveInt = 30

    llm_model_free: str = ""
    llm_model_plus: str = ""
    llm_model_pro: str = ""
    llm_daily_tokens_free: PositiveInt = 20_000
    llm_daily_tokens_plus: PositiveInt = 60_000
    llm_daily_tokens_pro: PositiveInt = 100_000
    llm_monthly_tokens_free: PositiveInt = 120_000
    llm_monthly_tokens_plus: PositiveInt = 240_000
    llm_monthly_tokens_pro: PositiveInt = 480_000
    llm_reservation_ttl_seconds: PositiveInt = 300
    rate_llm_usage_read: PositiveInt = 120
    gigachat_free_model_set: tuple[str, ...] = ()
    gigachat_credentials: SecretStr = SecretStr("")
    gigachat_scope: str = "GIGACHAT_API_PERS"
    gigachat_auth_url: str = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth"
    gigachat_api_url: str = "https://gigachat.devices.sberbank.ru/api/v1/chat/completions"
    gigachat_timeout_seconds: PositiveFloat = 30.0
    gigachat_ca_bundle: Path | None = None
    llm_key_kek: SecretStr = SecretStr("")
    llm_key_kek_version: str = "1"
    rate_llm_key: PositiveInt = 10
    llm_verify_timeout_seconds: PositiveFloat = 10.0
    openrouter_verify_url: str = "https://openrouter.ai/api/v1/key"
    openrouter_api_url: str = "https://openrouter.ai/api/v1/chat/completions"
    claude_verify_url: str = "https://api.anthropic.com/v1/models"
    claude_api_url: str = "https://api.anthropic.com/v1/messages"

    chat_message_max_chars: PositiveInt = 4000
    chat_context_window: PositiveInt = 12
    chat_max_output_tokens: PositiveInt = 800
    chat_summary_max_chars: PositiveInt = 1200
    chat_name_max: PositiveInt = 80
    chat_active_limit_free: PositiveInt = 3
    chat_active_limit_plus: PositiveInt = 10
    chat_active_limit_pro: PositiveInt = 30
    rate_chat_create: PositiveInt = 10
    rate_chat_message: PositiveInt = 20
    chat_crisis_contacts: dict[str, tuple[str, ...]] = {}

    gigachat_embeddings_url: str = "https://gigachat.devices.sberbank.ru/api/v1/embeddings"
    gigachat_embedding_model: str = "EmbeddingsGigaR"
    indexing_budget_free: PositiveInt = 200_000
    indexing_budget_plus: PositiveInt = 600_000
    indexing_budget_pro: PositiveInt = 1_000_000
    rag_fragment_limit: PositiveInt = 6
    rag_candidate_limit: PositiveInt = 2000
    rag_max_chunks_per_document: PositiveInt = 3
    rag_index_max_chunks: PositiveInt = 64
    rag_min_score: float = Field(default=0.05, ge=0.0, le=1.0)

    agent_tools_enabled: bool = True
    tools_calls_per_message: PositiveInt = 1
    tool_rate_per_hour: PositiveInt = 60
    tool_write_rate_per_hour: PositiveInt = 20
    plan_agent_immediate_edit_limit: PositiveInt = 3
    personalization_tokens: PositiveInt = 200
    description_max_tokens: PositiveInt = 120
    agent_action_ttl_hours: PositiveInt = 24

    schedule_timezone: str = "Europe/Moscow"
    schedule_max_range_days: PositiveInt = 31
    schedule_semester_limit: PositiveInt = 8
    schedule_pattern_limit: PositiveInt = 250
    schedule_deadline_limit: PositiveInt = 500
    curriculum_subject_limit: PositiveInt = 50
    curriculum_subject_name_max: PositiveInt = 120
    curriculum_topic_name_max: PositiveInt = 200
    curriculum_priority_min: int = Field(default=1, ge=1, le=100)
    curriculum_priority_max: int = Field(default=5, ge=1, le=100)
    curriculum_priority_default: int = Field(default=3, ge=1, le=100)
    curriculum_page_size: PositiveInt = 50
    curriculum_max_nodes: PositiveInt = 500
    curriculum_import_cache_ttl: PositiveInt = 86400
    subject_motivation_cache_ttl: PositiveInt = 86400
    subject_motivation_max_tokens: PositiveInt = 600
    subject_motivation_skills_max: PositiveInt = 5
    subject_motivation_text_max_chars: PositiveInt = 600
    rate_curriculum_import: PositiveInt = 20
    rate_subject_motivation: PositiveInt = 30
    rate_schedule_read: PositiveInt = 120
    rate_schedule_write: PositiveInt = 60

    plan_daily_max_minutes: PositiveInt = 180
    plan_focus_block_minutes: PositiveInt = 30
    plan_break_minutes: PositiveInt = 10
    plan_light_day_max_minutes: PositiveInt = 30
    plan_max_horizon_days: PositiveInt = 42
    plan_actual_minutes_max: PositiveInt = 600
    plan_tasks_max: PositiveInt = 500
    plan_duration_tolerance_minutes: PositiveInt = 10
    plan_night_start: time = time(23, 0)
    plan_night_end: time = time(7, 0)
    rate_plan_read: PositiveInt = 120
    rate_plan_generate: PositiveInt = 12
    rate_plan_write: PositiveInt = 30

    rate_knowledge_read: PositiveInt = 120
    rate_knowledge_write: PositiveInt = 30
    knowledge_page_size: int = Field(default=30, ge=1, le=100)
    knowledge_session_questions_min: int = Field(default=5, ge=2, le=10)
    knowledge_session_questions_max: int = Field(default=10, ge=2, le=10)
    knowledge_topics_per_session_max: int = Field(default=3, ge=1, le=5)
    knowledge_topic_ids_max: int = Field(default=20, ge=1, le=50)
    knowledge_answer_max_chars: int = Field(default=2000, ge=1, le=4000)
    knowledge_question_generation_max_tokens: PositiveInt = 2400
    knowledge_explanation_max_tokens: PositiveInt = 500
    knowledge_explanation_evals_daily_limit: PositiveInt = 12
    knowledge_cache_ttl: PositiveInt = 86400
    knowledge_session_ttl_hours: PositiveInt = 24
    mastery_initial: float = Field(default=0.0, ge=0, le=1)
    mastery_threshold: float = Field(default=0.8, ge=0, le=1)
    mastery_min_checks: PositiveInt = 2
    mastery_min_spacing_days: PositiveInt = 2
    knowledge_review_pass_score: float = Field(default=0.8, ge=0, le=1)
    knowledge_alpha_choice: float = Field(default=0.25, ge=0, le=1)
    knowledge_alpha_short_answer: float = Field(default=0.35, ge=0, le=1)
    knowledge_alpha_explanation: float = Field(default=0.45, ge=0, le=1)
    knowledge_repeat_weight_second: float = Field(default=0.5, ge=0, le=1)
    knowledge_repeat_weight_decay: float = Field(default=0.5, ge=0, le=1)
    knowledge_review_intervals_days: tuple[PositiveInt, PositiveInt, PositiveInt, PositiveInt, PositiveInt] = (1, 3, 7, 14, 30)

    rate_stats_read: PositiveInt = 60
    stats_max_range_days: int = Field(default=366, ge=1, le=3660)
    stats_heatmap_weeks: int = Field(default=52, ge=1, le=104)
    stats_graph_node_limit: int = Field(default=200, ge=1, le=1000)
    stats_graph_edge_limit: int = Field(default=500, ge=1, le=5000)
    stats_graph_depth_max: int = Field(default=3, ge=1, le=10)
    stats_response_budget_ms: PositiveInt = 2000
    stats_response_bytes_max: PositiveInt = 1_000_000
    stats_cache_ttl: PositiveInt = 300
    stats_page_size: int = Field(default=50, ge=1, le=100)

    rate_achievement_read: PositiveInt = 60
    rate_achievement_write: PositiveInt = 30
    achievement_catalog_version: str = "v1"
    achievement_page_size: int = Field(default=50, ge=1, le=100)
    achievement_coin_reward_course_defined: int = Field(default=20, ge=0)
    achievement_coin_reward_first_topic_mastered: int = Field(default=50, ge=0)
    achievement_coin_reward_steady_rhythm: int = Field(default=40, ge=0)
    achievement_coin_reward_no_debts: int = Field(default=40, ge=0)
    achievement_coin_reward_balance: int = Field(default=40, ge=0)
    achievement_xp_reward_task: PositiveInt = 10
    achievement_xp_reward_attempt: PositiveInt = 15
    achievement_xp_reward_topic_mastered: PositiveInt = 25
    achievement_level_thresholds: tuple[int, ...] = (0, 100, 250, 500, 1000)
    achievement_status_keys: tuple[str, ...] = (
        "achievements.status.starter",
        "achievements.status.learner",
        "achievements.status.practitioner",
        "achievements.status.expert",
        "achievements.status.master",
    )
    achievement_streak_days: int = Field(default=7, ge=1)
    achievement_weekly_completion_min: float = Field(default=0.8, ge=0, le=1)
    achievement_no_debts_min_tasks: int = Field(default=3, ge=1)

    rate_wallet_read: PositiveInt = 60
    rate_wallet_write: PositiveInt = 30
    wallet_page_size: int = Field(default=50, ge=1, le=100)
    wallet_coin_amount_max: int = Field(default=100_000, ge=1)
    wallet_idempotency_key_max_chars: int = Field(default=128, ge=1, le=255)
    shop_catalog_page_size: int = Field(default=50, ge=1, le=100)
    shop_catalog_version: str = "v1"
    shop_item_price_mint: int = Field(default=60, ge=0)
    shop_item_price_ocean: int = Field(default=80, ge=0)
    shop_item_price_forest: int = Field(default=100, ge=0)
    shop_item_price_sunset: int = Field(default=120, ge=0)
    wallet_reconciliation_interval: PositiveInt = 300

    storage_document_root: Path = Path("storage-documents")
    storage_max_file_bytes: PositiveInt = 25 * 1024 * 1024
    storage_quota_free: PositiveInt = 100 * 1024 * 1024
    storage_quota_plus: PositiveInt = 300 * 1024 * 1024
    storage_quota_pro: PositiveInt = 2 * 1024 * 1024 * 1024
    rate_storage_upload: PositiveInt = 10
    rate_storage_index: PositiveInt = 30
    rate_export_link: PositiveInt = 5
    storage_chunk_target_tokens: int = Field(default=256, ge=32, le=2048)
    storage_chunk_overlap_tokens: PositiveInt = 32
    storage_export_rate_per_hour: PositiveInt = 1
    storage_export_ttl_hours: PositiveInt = 48
    storage_export_max_bytes: PositiveInt = 100 * 1024 * 1024
    storage_export_max_bytes_free: PositiveInt = 20 * 1024 * 1024
    storage_export_max_bytes_plus: PositiveInt = 60 * 1024 * 1024
    storage_export_max_bytes_pro: PositiveInt = 100 * 1024 * 1024

    storage_node_name_max: int = 255
    storage_max_depth: int = 32
    storage_node_count_max: int = 10_000

    note_title_max_chars: int = 200
    note_max_bytes: int = 1_000_000
    note_links_per_note: int = 200
    note_version_count: int = 20
    note_search_query_max: int = 100
    notes_page_size: int = 50

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() in {"prod", "production"}

    @property
    def privacy_retention_configured(self) -> bool:
        return min(
            self.privacy_backup_retention_days,
            self.privacy_log_retention_days,
            self.privacy_audit_retention_days,
        ) > 0

    @property
    def retention_policy_version(self) -> str:
        return (
            f"backup:{self.privacy_backup_retention_days};"
            f"log:{self.privacy_log_retention_days};"
            f"audit:{self.privacy_audit_retention_days}"
        )

    def allows_test_registration(self, _client_ip: str) -> bool:
        return self.auth_enable_test_registration and self.app_env.lower() == "dev"

    @property
    def session_cookie_name(self) -> str:
        return "__Host-sid" if self.is_production else "sid"

    @property
    def csrf_cookie_name(self) -> str:
        return "__Host-csrf" if self.is_production else "csrf"

    @property
    def trusted_device_cookie_name(self) -> str:
        return "__Host-td" if self.is_production else "td"

from pydantic import BaseModel, ConfigDict, Field


class AuthRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class AgeCheckRequest(AuthRequest):
    birth_date: str = Field(max_length=32)


class RegisterRequest(AuthRequest):
    age_token: str | None = Field(default=None, max_length=128)
    email: str = Field(max_length=254)
    username: str = Field(max_length=128)
    display_name: str = Field(max_length=128)
    password: str = Field(max_length=128, repr=False)
    password_confirm: str = Field(max_length=128, repr=False)
    test_registration: bool = False
    pd_consent: bool = False
    terms_accepted: bool = False
    pd_document_version: str | None = Field(default=None, max_length=32)
    terms_document_version: str | None = Field(default=None, max_length=32)
    ai_provider_consent: bool = False
    ai_provider_document_version: str | None = Field(default=None, max_length=32)
    honeypot: str = Field(default="", max_length=256, repr=False)


class LoginRequest(AuthRequest):
    identifier: str = Field(max_length=254, repr=False)
    password: str = Field(max_length=128, repr=False)


class CodeVerifyRequest(AuthRequest):
    challenge_id: str = Field(min_length=16, max_length=128, repr=False)
    code: str = Field(min_length=1, max_length=32, repr=False)


class LoginVerifyRequest(CodeVerifyRequest):
    trust_device: bool = False


class ResendCodeRequest(AuthRequest):
    challenge_id: str = Field(min_length=16, max_length=128, repr=False)
class ChallengeRequest(AuthRequest):
    challenge_id: str = Field(min_length=1, max_length=128, repr=False)


class VerifyCodeRequest(ChallengeRequest):
    # Exactly six ASCII digits; no whitespace, no other Unicode digits.
    code: str = Field(pattern=r"^[0-9]{6}$", repr=False)


class LoginVerifyRequest(VerifyCodeRequest):
    trust_device: bool = False


class PasswordForgotRequest(AuthRequest):
    email: str = Field(max_length=254)


class PasswordResetRequest(AuthRequest):
    reset_token: str = Field(min_length=1, max_length=128, repr=False)
    new_password: str = Field(max_length=128, repr=False)
    new_password_confirm: str = Field(max_length=128, repr=False)


class PasswordChangeRequest(AuthRequest):
    current_password: str = Field(max_length=128, repr=False)
    new_password: str = Field(max_length=128, repr=False)
    new_password_confirm: str = Field(max_length=128, repr=False)

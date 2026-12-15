from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from .schemas import StrictModel


Identifier = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$")]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]
OptionId = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,24}$")]


class SessionInput(StrictModel):
    topic_ids: list[Identifier] = Field(default_factory=list, max_length=5)
    source: Literal["manual", "review", "plan", "plan_mini_check"]
    plan_task_id: Identifier | None = None


class AnswerInput(StrictModel):
    question_id: Identifier
    answer: Annotated[str, StringConstraints(max_length=4000)] | Annotated[list[OptionId], Field(max_length=8)]


class AnswersInput(StrictModel):
    answers: list[AnswerInput] = Field(min_length=1, max_length=10)


class Option(StrictModel):
    id: OptionId
    text: ShortText


class Question(StrictModel):
    format: Literal["single_choice", "multiple_choice", "short_answer", "free_explanation"]
    chunk_id: Identifier
    source_quote: Annotated[str, StringConstraints(strip_whitespace=True, min_length=12, max_length=800)]
    prompt: ShortText
    options: list[Option] = Field(default_factory=list, max_length=8)
    correct_option_ids: list[OptionId] = Field(default_factory=list, max_length=8)
    accepted_answers: list[ShortText] = Field(default_factory=list, max_length=8)
    rubric: list[ShortText] = Field(default_factory=list, max_length=8)


class GeneratedQuestions(StrictModel):
    questions: list[Question] = Field(max_length=10)


class Grade(StrictModel):
    score: float = Field(ge=0, le=1, allow_inf_nan=False)
    covered_points: list[ShortText] = Field(default_factory=list, max_length=8)
    missed_points: list[ShortText] = Field(default_factory=list, max_length=8)
    misconceptions: list[ShortText] = Field(default_factory=list, max_length=8)

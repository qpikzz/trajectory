"""Localized mentor responses and greetings."""

from typing import Literal

Locale = Literal["ru", "en", "zh"]
LOCALES: tuple[Locale, ...] = ("ru", "en", "zh")

TEXT = {
    "ru": {
        "supportive": "Привет! Давай начнём с того, что сейчас труднее всего в учёбе. Вместе найдём посильный первый шаг.",
        "motivational": "Привет! Выбери учебную цель на сегодня. Помогу разбить её на шаги и начать с первого.",
        "factual": "Привет! Напиши предмет, задачу и срок. Я помогу составить план или разобрать материал.",
        "warning": "Давай без оскорблений. Переформулируй вопрос, и я помогу с учебной задачей.",
        "refusal": "Я могу помочь с учебной задачей. Опиши, что хочешь понять, и мы разберём это шаг за шагом.",
        "crisis": "Мне жаль, что тебе сейчас так тяжело. Если есть риск, что ты причинишь себе вред, обратись в местную экстренную службу и попроси человека, которому доверяешь, побыть рядом. Ты сейчас в безопасности?",
        "contacts": "Куда можно обратиться",
        "plan_questions": "Чтобы собрать план, уточни, пожалуйста: 1) какие предметы и темы нужно охватить; 2) какие дедлайны или контрольные ближайшие; 3) сколько минут в день реально готов уделять учёбе. После этого предложу черновик плана на подтверждение.",
        "quality_policy": "Давай сделаем это по-учебному: я подскажу шаги и задам проверочный вопрос, а решение и выводы останутся за тобой. С чего начнём — разберём условие или составим план?",
    },
    "en": {
        "supportive": "Hi! Tell me what feels hardest about studying right now. We can find a manageable first step together.",
        "motivational": "Hi! Pick a learning goal for today. I can help you break it down and take the first step.",
        "factual": "Hi! Tell me the subject, task and deadline. I can help you make a plan or work through the material.",
        "warning": "Let's keep the conversation respectful. Rephrase your question and I can help you study.",
        "refusal": "I can help with your studies. Tell me what you want to understand and we can work through it step by step.",
        "crisis": "I'm sorry things feel so hard right now. If you might hurt yourself, contact local emergency services and ask someone you trust to stay with you. Are you safe right now?",
        "contacts": "Support contacts",
        "plan_questions": "To build a plan, tell me: 1) which subjects and topics to cover; 2) the nearest deadlines or tests; 3) how many minutes per day you can realistically study. Then I will propose a draft plan for your confirmation.",
        "quality_policy": "Let's keep this learning-focused: I will suggest steps and ask a check question, while the solution and conclusions stay with you. Shall we start with the task statement or the plan?",
    },
    "zh": {
        "supportive": "你好！告诉我目前学习中最困难的是什么。我们可以一起找一个力所能及的起点。",
        "motivational": "你好！选一个今天的学习目标。我可以帮你把它拆成几个步骤，从第一步开始。",
        "factual": "你好！告诉我科目、任务和截止日期。我可以帮你制定计划或理解学习材料。",
        "warning": "请保持尊重。换一种方式提问，我会帮助你学习。",
        "refusal": "我可以帮助你学习。告诉我你想弄懂什么，我们一步一步来。",
        "crisis": "听起来你现在非常难受。如果你可能伤害自己，请联系当地紧急救助服务，并请你信任的人陪在身边。你现在安全吗？",
        "contacts": "求助联系方式",
        "plan_questions": "要制定计划，请告诉我：1）需要覆盖哪些科目和主题；2）最近的截止日期或考试；3）每天实际能投入多少分钟。之后我会给出计划草稿供你确认。",
        "quality_policy": "我们以学习为主：我会提示步骤并提出检查问题，答案和结论由你完成。你想先分析题目还是先做计划？",
    },
}


def request_locale(header: str) -> Locale:
    preferences = []
    for entry in header[:512].lower().split(","):
        tag, _, parameters = entry.strip().partition(";")
        locale = tag.split("-")[0]
        if locale not in LOCALES:
            continue
        key, _, value = parameters.strip().partition("=")
        try:
            weight = float(value) if key == "q" else 1.0
        except ValueError:
            continue
        if 0 < weight <= 1:
            preferences.append((weight, locale))
    if preferences:
        selected = max(preferences, key=lambda preference: preference[0])[1]
        return next(locale for locale in LOCALES if locale == selected)
    return "ru"


def greeting(locale: Locale, tone: str | None) -> str:
    selected = tone if tone in {"supportive", "motivational", "factual"} else "supportive"
    return TEXT[locale][selected]

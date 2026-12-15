"""Personal, editable examples inserted only in the new account transaction."""

from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Settings
from ..security import markdown_size_bytes
from .notes import create_note

# Targets precede their sources so the regular wiki resolver can bind every link.
STARTERS = {
    "ru": (
        ("Повторение", "Закрой конспект и объясни тему своими словами.\n\n"
         "Что удалось вспомнить? Какой вопрос стоит разобрать завтра?"),
        ("Мой первый конспект", "## Идея\n\nЗапиши одну мысль из лекции и добавь свой пример.\n\n"
         "## После занятия\n\nПроверь, что запомнилось. Для этого открой [[Повторение]]."),
        ("Как связать заметки", "Введи две открывающие квадратные скобки и выбери заметку по названию. "
         "Сохрани изменения и вернись к графу.\n\nПример связи: [[Мой первый конспект]] и [[Повторение]]."),
        ("Добро пожаловать", "Здесь можно вести конспекты и объединять их в граф. "
         "Нажми на узел, чтобы открыть заметку.\n\n"
         "1. Открой [[Мой первый конспект]] и добавь пример.\n"
         "2. Посмотри [[Как связать заметки]].\n\nЭти заметки можно изменить или удалить."),
    ),
    "en": (
        ("Review", "Close your notes. Explain the idea in your own words. What will you revisit tomorrow?"),
        ("My first note", "Write down one idea from class and add your own example. Then try [[Review]]."),
        ("Linking notes", "Type two opening square brackets and pick a note. Save and return to the graph.\n\n"
         "Examples: [[My first note]] and [[Review]]."),
        ("Welcome", "Select a node to open a note. Start with [[My first note]], then read [[Linking notes]]. "
         "You can edit or delete these examples."),
    ),
    "zh": (
        ("复习", "合上笔记，用自己的话解释今天的内容。明天想再看哪个问题？"),
        ("我的第一篇笔记", "写下课堂上的一个观点，再举一个自己的例子。然后试试[[复习]]。"),
        ("如何关联笔记", "输入两个左方括号并选择笔记，保存后返回关系图。\n\n示例：[[我的第一篇笔记]]和[[复习]]。"),
        ("欢迎使用", "点击节点打开笔记。先打开[[我的第一篇笔记]]，再阅读[[如何关联笔记]]。这些示例可以修改或删除。"),
    ),
}


async def create_starter_notes(session: AsyncSession, settings: Settings, owner: str, language: str) -> None:
    notes = STARTERS.get(language, STARTERS["ru"])
    if settings.storage_node_count_max <= len(notes) or any(
        len(title) > settings.note_title_max_chars or markdown_size_bytes(body) > settings.note_max_bytes
        for title, body in notes
    ):
        return
    for title, body in notes:
        await create_note(session, settings, owner, title, body, None)

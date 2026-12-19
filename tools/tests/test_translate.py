import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from zh_translate import Translator, chunks, parse_names, parse_numbered  # noqa: E402


def test_parse_numbered_ignores_thinking_and_prose():
    reply = "<think>hmm\n1. no</think>\nHere you go:\n1. Hi\n2) Mom\n3: Dad\nnote\n9. extra"
    assert parse_numbered(reply, [1, 2, 3]) == {1: "Hi", 2: "Mom", 3: "Dad"}


def test_parse_numbered_strips_markdown():
    assert parse_numbered("**1.** Hello", [1]) == {1: "Hello"}


def test_chunks():
    assert chunks(85, 40) == [range(0, 40), range(40, 80), range(80, 85)]
    assert chunks(0, 40) == []


def test_parse_names():
    reply = "<think>x</think>\n阿芝 = Azhi\n阿芷 = Azhi\nbad line\n静山 = Jingshan\n爸 = Ba\n儿子 = Erzi"
    assert parse_names(reply) == "阿芝 = Azhi\n阿芷 = Azhi\n静山 = Jingshan"


class FakeTranslator(Translator):
    def __init__(self, replies):
        self.replies, self.prompts = list(replies), []

    def generate(self, prompt, max_tokens, system=None):
        self.prompts.append(prompt)
        return self.replies.pop(0)


def test_translate_complete_reply():
    t = FakeTranslator(["1. Hi\n2. Mom\n3. Dad"])
    assert t.translate(["你好", "妈", "爸"], "") == ["Hi", "Mom", "Dad"]


def test_translate_retries_then_falls_back_per_line():
    t = FakeTranslator(["1. Hi\n3. Dad", "1. Hi\n3. Dad", "<think>x</think>\nMom"])
    assert t.translate(["你好", "妈", "爸"], "阿芝 = Azhi") == ["Hi", "Mom", "Dad"]
    assert len(t.prompts) == 3
    assert "阿芝 = Azhi" in t.prompts[0]


def test_translate_passes_previous_chunk_as_context():
    lines = [f"句{i}" for i in range(45)]
    first = "\n".join(f"{i + 1}. L{i}" for i in range(40))
    second = "\n".join(f"{i + 1}. L{i + 40}" for i in range(5))
    t = FakeTranslator([first, second])
    out = t.translate(lines, "", chunk_size=40)
    assert out == [f"L{i}" for i in range(45)]
    assert "句39" in t.prompts[1] and "L39" in t.prompts[1]


def test_translate_empty():
    assert FakeTranslator([]).translate([], "") == []


from zh_translate import parse_episode_info  # noqa: E402


def test_parse_names_dedupes_repeats():
    reply = "蜜 = Mi\n小去 = Xiao Qu\n蜜 = Mi\n小去 = Xiao Qu\n蜜 = Honey\n曼曼 = Man Man"
    assert parse_names(reply) == "蜜 = Mi\n小去 = Xiao Qu\n曼曼 = Man Man"


def test_parse_episode_info():
    reply = "<think>x</think>\n**Title:** A night out\nSummary: She leaves the party early."
    assert parse_episode_info(reply) == {"title": "A night out", "summary": "She leaves the party early."}


def test_parse_episode_info_trims_long_title_and_quotes():
    reply = 'Title: "One two three four five six seven eight"\nSummary: Ok.'
    assert parse_episode_info(reply)["title"] == "One two three four five six"


def test_parse_episode_info_missing():
    assert parse_episode_info("nothing useful") == {}


def test_make_info_uses_episode_text_and_summaries():
    t = FakeTranslator(["Title: Expo day\nSummary: Friends rush to the Expo.", "A shy girl feels invisible. Then someone notices."])
    ep = t.make_episode_info("[00:00] In this world, I'm nobody.")
    assert ep == {"title": "Expo day", "summary": "Friends rush to the Expo."}
    assert "I'm nobody" in t.prompts[0]
    desc = t.make_description(["Friends rush to the Expo."])
    assert desc == "A shy girl feels invisible. Then someone notices."
    assert "Friends rush to the Expo." in t.prompts[1]


def test_parse_numbered_echo_format():
    reply = "1. 你好 => Hello\n2. 当女朋友。 => To be my girlfriend.\n3) 走 =>Go"
    assert parse_numbered(reply, [1, 2, 3]) == {1: "Hello", 2: "To be my girlfriend.", 3: "Go"}


def test_chunk_prompt_asks_for_echo_and_no_moving_words():
    t = FakeTranslator(["1. 你好 => Hello"])
    t.translate(["你好"], "")
    assert "=>" in t.prompts[0] and "never move words" in t.prompts[0].lower()


from zh_translate import interjection  # noqa: E402


def test_parse_numbered_rejects_untranslated_chinese():
    reply = "1. 嗯\n2. 啊 => 啊\n3. 超额 => Quest超额 completed\n4. 你好 => Hello"
    assert parse_numbered(reply, [1, 2, 3, 4]) == {4: "Hello"}


def test_interjection():
    assert interjection("嗯嗯嗯") == "Mm."
    assert interjection("啊啊") == "Ah!"
    assert interjection("哎呀") == "Oh no."
    assert interjection("我要") is None


def test_translate_never_returns_chinese():
    # chunk reply leaves both lines untranslated twice; per-line fallback also echoes Chinese
    t = FakeTranslator(["1. 嗯\n2. 超额", "1. 嗯\n2. 超额", "嗯", "Quest超额 done"])
    assert t.translate(["嗯", "超额"], "") == ["Mm.", "Quest done"]

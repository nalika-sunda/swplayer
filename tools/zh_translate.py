"""Chinese subtitle lines -> English, with a local Qwen model through mlx-lm (nothing uploaded)."""
import re

DEFAULT_MODEL = "vanch007/Huihui-Qwen3.5-9B-abliterated-mlx-4bit"

SYSTEM = (
    "You translate Chinese TV drama dialogue into natural, spoken English subtitles. "
    "The Chinese comes from speech recognition, so it may contain wrong characters; "
    "translate what the speaker most likely said. Keep each line short and conversational. "
    "Never add notes, explanations or refusals."
)

NAMES_SYSTEM = (
    "You read Chinese drama transcripts and list the characters' names with consistent English "
    "spellings for subtitles. You only output the list."
)

INFO_SYSTEM = (
    "You write short, plain descriptions of drama episodes for a personal streaming app. "
    "You only output what is asked."
)

_THINK_RE = re.compile(r"<think>.*?</think>", re.S)
_NUM_RE = re.compile(r"^\s*\**\s*(\d+)\s*[.):：、]\s*\**\s*(.*\S)\s*$")


def _strip_think(reply: str) -> str:
    reply = _THINK_RE.sub("", reply)
    return reply.split("</think>")[-1]  # a reply that starts mid-thought


_CJK_RE = re.compile(r"[\u3400-\u9fff\uf900-\ufaff]")
# Sounds that need no real translation; used when the model leaves them in Chinese.
_INTERJECTIONS = [("哎呀", "Oh no."), ("哎哟", "Ouch!"), ("哈", "Ha!"), ("啊", "Ah!"), ("哦", "Oh."),
                  ("噢", "Oh."), ("呃", "Uh..."), ("嗯", "Mm."), ("唔", "Mm."), ("哼", "Hmph."), ("呀", "Ah!")]


def interjection(zh: str):
    core = re.sub(r"[\s，。！？、,.!?…~～]", "", zh)
    if not core or not set(core) <= set("哎呀哟哈啊哦噢呃嗯唔哼"):
        return None
    for chars, en in _INTERJECTIONS:
        if chars in core:
            return en
    return None


def parse_numbered(reply: str, expected: list) -> dict:
    want, out = set(expected), {}
    for row in _strip_think(reply).splitlines():
        m = _NUM_RE.match(row)
        if m and int(m.group(1)) in want and int(m.group(1)) not in out:
            text = m.group(2)
            if "=>" in text:  # echo format `N. 中文 => English`
                text = text.rsplit("=>", 1)[1]
            text = text.strip()
            if text and not _CJK_RE.search(text):  # Chinese left in = not translated
                out[int(m.group(1))] = text
    return out


# Family words are translated as words ("Dad"), never as names ("Ba").
FAMILY_WORDS = set(
    "爸 妈 爸爸 妈妈 父亲 母亲 爹 娘 儿子 女儿 老公 老婆 丈夫 妻子 哥 哥哥 姐 姐姐 弟 弟弟 妹 妹妹 "
    "爷爷 奶奶 外公 外婆 姥姥 姥爷 叔叔 阿姨 嫂子 大嫂 姐夫 妹夫 媳妇 儿媳 宝宝 孩子 老爸 老妈".split()
)


def parse_names(reply: str) -> str:
    # The model sometimes repeats its list until the token limit; keep each name once.
    rows, seen = [], set()
    for row in _strip_think(reply).splitlines():
        if "=" in row:
            zh, en = (x.strip(" -*`") for x in row.split("=", 1))
            if zh and en and zh not in FAMILY_WORDS and zh not in seen:
                seen.add(zh)
                rows.append(f"{zh} = {en}")
    return "\n".join(rows)


_FIELD_RE = re.compile(r"^\W*(title|summary)\W*:\s*(.+?)\s*$", re.I)


def parse_episode_info(reply: str) -> dict:
    out = {}
    for row in _strip_think(reply).splitlines():
        m = _FIELD_RE.match(row)
        if m and m.group(1).lower() not in out:
            out[m.group(1).lower()] = m.group(2).strip(" *\"'“”")
    if "title" in out:
        out["title"] = " ".join(out["title"].split()[:6]).rstrip(".,;:")
    return out


def chunks(n: int, size: int = 40) -> list:
    return [range(i, min(i + size, n)) for i in range(0, n, size)]


class Translator:
    def __init__(self, model_id: str = DEFAULT_MODEL):
        from mlx_lm import load

        self.model, self.tokenizer = load(model_id)

    def generate(self, prompt: str, max_tokens: int, system: str = SYSTEM) -> str:
        from mlx_lm import generate

        messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]
        text = self.tokenizer.apply_chat_template(
            messages, add_generation_prompt=True, tokenize=False, enable_thinking=False
        )
        return generate(self.model, self.tokenizer, prompt=text, max_tokens=max_tokens, verbose=False)

    def make_names(self, zh_text: str) -> str:
        prompt = (
            "Transcript:\n<<<\n" + zh_text + "\n>>>\n\n"
            "Do NOT translate the transcript. List every person's name and name-like form of address "
            "(nicknames, 阿X, 小X) in it, with the English spelling to use in subtitles: pinyin "
            "without tones, written as one word (e.g. 阿芝 = Azhi, 静山 = Jingshan). Speech "
            "recognition may write one name with different characters; list each variant with the "
            "same English name. Skip family words like 妈, 爸, 儿子. "
            "One per line, format `中文 = English`, nothing else."
        )
        return parse_names(self.generate(prompt, 400, system=NAMES_SYSTEM))

    def make_episode_info(self, en_text: str) -> dict:
        prompt = (
            "Episode transcript (English subtitles):\n<<<\n" + en_text + "\n>>>\n\n"
            "Write a short episode title (at most 6 words, no episode number) and a one-sentence "
            "summary (at most 18 words) of what happens. Plain, spoiler-light, no quotes. "
            "Reply exactly as:\nTitle: ...\nSummary: ..."
        )
        return parse_episode_info(self.generate(prompt, 120, system=INFO_SYSTEM))

    def make_description(self, summaries: list) -> str:
        prompt = (
            "Episode summaries of one drama series, in order:\n"
            + "\n".join(f"- {x}" for x in summaries)
            + "\n\nWrite a description of the series for a streaming app: two short sentences, "
            "at most 40 words in total. Say who the story follows and what's at stake, in plain "
            "words. No spoilers about the ending, no title, no quotes, no phrases like "
            "'the story follows' or 'what is at stake'. Reply with the two sentences only."
        )
        reply = _strip_think(self.generate(prompt, 160, system=INFO_SYSTEM)).strip()
        return " ".join(reply.split())

    def _chunk_prompt(self, lines, names, context) -> str:
        parts = []
        if names:
            parts.append("Use these English names:\n" + names)
        if context:
            parts.append("Earlier lines, for context only (already translated):\n"
                         + "\n".join(f"{zh} => {en}" for zh, en in context))
        parts.append(
            f"Translate these {len(lines)} subtitle lines. Each line is shown on screen at its own "
            "time, and a sentence is often split across two lines: translate each line's own words "
            "only, and never move words between lines, even if a line alone reads as a fragment. "
            f"Reply with exactly {len(lines)} lines, each repeating the Chinese then the English, "
            "as `N. 中文 => English`, keeping the same numbers:\n"
            + "\n".join(f"{i}. {zh}" for i, zh in enumerate(lines, 1))
        )
        return "\n\n".join(parts)

    def _one_line(self, zh: str, names: str) -> str:
        prompt = (("Use these English names:\n" + names + "\n\n") if names else "") + (
            "Translate this one subtitle line. Reply with only the English line.\n\n" + zh
        )
        reply = _strip_think(self.generate(prompt, 120)).strip().splitlines()
        text = next((r.strip() for r in reply if r.strip()), "")
        m = _NUM_RE.match(text)
        text = m.group(2) if m else text
        if "=>" in text:
            text = text.rsplit("=>", 1)[1].strip()
        if _CJK_RE.search(text):
            text = interjection(zh) or " ".join(_CJK_RE.sub(" ", text).split()) or "..."
        return text

    def translate(self, lines: list, names: str, chunk_size: int = 40) -> list:
        out, context = [], []
        for rng in chunks(len(lines), chunk_size):
            part = [lines[i] for i in rng]
            nums = list(range(1, len(part) + 1))
            prompt = self._chunk_prompt(part, names, context)
            got = {}
            for _ in range(2):  # one retry if lines go missing; keep the most complete reply
                reply = parse_numbered(self.generate(prompt, 90 * len(part) + 200), nums)
                if len(reply) > len(got):
                    got = reply
                if len(got) == len(part):
                    break
            en = [got.get(n) or self._one_line(zh, names) for n, zh in zip(nums, part)]
            out += en
            context = list(zip(part, en))[-chunk_size:]
        return out

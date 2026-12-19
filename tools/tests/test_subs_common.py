import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from subs_common import ts, split_sentence, write_vtt, write_txt, read_vtt  # noqa: E402


def test_ts():
    assert ts(3661.5) == "01:01:01.500"


def test_short_clauses_joined_on_one_line():
    assert split_sentence(0, 4, "你好，我是阿芝。") == [(0, 4, "你好，我是阿芝。")]


def test_split_after_sentence_end_and_when_too_long():
    cues = split_sentence(0, 6, "终于到了。爸，我现在就给你装上")
    assert [c[2] for c in cues] == ["终于到了。", "爸，我现在就给你装上"]
    assert cues[0][0] == 0 and cues[-1][1] == 6
    cues = split_sentence(0, 6, "从今天起他就在这儿了，我按你以前的习惯倒好温水了")
    assert [c[2] for c in cues] == ["从今天起他就在这儿了", "我按你以前的习惯倒好温水了"]


def test_short_sentence_kept_whole():
    assert split_sentence(1, 2, "好。") == [(1, 2, "好。")]


def test_long_unpunctuated_split_by_length_and_time():
    text = "我" * 40
    cues = split_sentence(0, 12, text)
    assert all(e - s <= 6.0 + 1e-6 for s, e, _ in cues)
    assert all(len(t) <= 18 for _, _, t in cues)
    assert "".join(t for _, _, t in cues) == text
    assert cues[0][0] == 0 and abs(cues[-1][1] - 12) < 1e-6


def test_long_duration_short_text_split_by_time():
    cues = split_sentence(0, 14, "我真的不知道该怎么办")
    assert all(e - s <= 6.0 + 1e-6 for s, e, _ in cues)
    assert "".join(t for _, _, t in cues) == "我真的不知道该怎么办"


def test_empty_vtt(tmp_path):
    p = tmp_path / "a.vtt"
    write_vtt(p, [])
    assert p.read_text(encoding="utf-8") == "WEBVTT\n"
    assert read_vtt(p) == []


def test_vtt_round_trip(tmp_path):
    cues = [(0.0, 1.5, "你好"), (61.25, 63.0, "我是阿芝。")]
    p = tmp_path / "a.vtt"
    write_vtt(p, cues)
    assert read_vtt(p) == cues


def test_txt(tmp_path):
    p = tmp_path / "a.txt"
    write_txt(p, [(61.25, 63.0, "Hi")], "# head")
    assert p.read_text(encoding="utf-8") == "# head\n\n[01:01] Hi\n"


from subs_common import punctuate_segments  # noqa: E402


def test_punctuate_segments_restores_marks():
    segs = [(0, 2, "阿芷你在哪儿"), (3, 5, "爸设备到了从今天起他"), (5, 7, "就在这儿了")]
    full = "阿芷，你在哪儿？爸，设备到了，从今天起他就在这儿了。"
    assert punctuate_segments(segs, full) == [
        (0, 2, "阿芷，你在哪儿？"), (3, 5, "爸，设备到了，从今天起他"), (5, 7, "就在这儿了。")]


def test_punctuate_segments_mismatch_keeps_raw():
    segs = [(0, 2, "你好"), (2, 4, "再见")]
    assert punctuate_segments(segs, "完全不同的文字。") == segs

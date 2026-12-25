"""Text normalisation and question identity.

The id of a question is a hash of its normalised text, so the same question
printed in two runs, with different quote glyphs or spacing, gets one id.
"""
import hashlib
import json
import re
import unicodedata
from pathlib import Path

# Students' progress is saved under question ids. A question whose text is corrected after it was
# published keeps the id it had: this maps the hash of the corrected text to that id.
KEPT_IDS = json.loads((Path(__file__).parent / "kept_ids.json").read_text(encoding="utf-8"))

_TRANSLATE = str.maketrans({
    "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'",
    "\u201c": '"', "\u201d": '"', "\u201e": '"',
    "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2212": "-",
    "\u00a0": " ", "\u200b": "", "\ufeff": "",
})


def normalise(text: str) -> str:
    """Lower-cased NFKC text with one glyph per quote/dash and single spaces."""
    text = unicodedata.normalize("NFKC", text).translate(_TRANSLATE)
    return re.sub(r"\s+", " ", text).strip().casefold()


def option_key(text: str, image_hash: str | None) -> str:
    """What an option is identified by: its text, and its picture when it has one."""
    return f"{text} [img:{image_hash}]" if image_hash else text


def question_id(stem: str, option_texts: list[str], image_hashes: list[str]) -> str:
    """Stable id: the stem, the options as a set, and the images as a set.

    Options are sorted because NPTEL does not keep option order between runs.
    Image hashes are part of the identity because many stems are only
    "What is the output of the following code?" with the code in a picture.
    """
    basis = "\n".join(
        [normalise(stem)]
        + ["opt:" + o for o in sorted(normalise(t) for t in option_texts)]
        + ["img:" + h for h in sorted(image_hashes)]
    )
    fresh = "q" + hashlib.sha256(basis.encode("utf-8")).hexdigest()[:20]
    return KEPT_IDS.get(fresh, fresh)


_MD_SPECIAL = re.compile(r"([\\`*_$<>\[\]])")


def to_markdown(text: str) -> str:
    """Escape plain text so Markdown and KaTeX show it literally.

    A bare "$" would open a KaTeX span, and "_" or "*" would italicise code
    identifiers such as print_sentence.
    """
    text = _MD_SPECIAL.sub(r"\\\1", text)
    text = re.sub(r"^(\d+)([.)])", r"\1\\\2", text)
    return re.sub(r"^([#+-])", r"\\\1", text)

"""Load the versioned prompt files (extract.md, judge_vendor_name.md, draft_message.md).

Each file has a `version: N` first line, a ```text block under "## System prompt" and a
```text block under "## User message template".
"""

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

PROMPT_DIR = Path(__file__).parent


@dataclass(frozen=True)
class Prompt:
    name: str
    version: int
    system: str
    user_template: str

    #: Wrapper tags a template may use around untrusted text.
    WRAPPERS = ("document", "names")

    def render_user(self, **values: str) -> str:
        """Fill the template, after neutering any attempt to close the wrapper early.

        Untrusted text that contains "</document>" would otherwise escape its own
        wrapper and the rest of it would read to the model as instructions.
        """
        safe = {}
        for key, value in values.items():
            for tag in self.WRAPPERS:
                value = value.replace(f"</{tag}>", f"</ {tag}>")
            safe[key] = value
        return self.user_template.format(**safe)


def _block_after(heading: str, text: str, name: str) -> str:
    m = re.search(rf"^## {re.escape(heading)}\s*\n+```text\n(.*?)\n```", text, re.S | re.M)
    if not m:
        raise ValueError(f"{name}: missing '{heading}' text block")
    return m.group(1)


def _output_shapes(text: str, name: str) -> str:
    """The ```json blocks under "## Output shape (exact)", each with its `label`: line if it has one.

    Only the JSON goes to the model, not the notes for humans in that section. (Prompt v1 never sent
    the shape at all, so live models guessed the nesting and failed the schema check: found in initial build.)
    """
    m = re.search(r"^## Output shape \(exact\)\s*\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    shapes = re.findall(r"(?:^`(\w+)`:\s*\n+)?```json\n(.*?)\n```", m.group(1), re.S | re.M) if m else []
    if not shapes:
        raise ValueError(f"{name}: missing 'Output shape (exact)' json block")
    return "\n\n".join((f"For {label}:\n" if label else "") + block for label, block in shapes)


@lru_cache
def load_prompt(name: str) -> Prompt:
    text = (PROMPT_DIR / f"{name}.md").read_text(encoding="utf-8")
    m = re.match(r"version:\s*(\d+)", text)
    if not m:
        raise ValueError(f"{name}: first line must be 'version: N'")
    system = _block_after("System prompt", text, name)
    shape = _output_shapes(text, name)
    return Prompt(
        name=name,
        version=int(m.group(1)),
        system=f"{system}\n\nOutput shape (exact). Use exactly these keys, nested exactly like this:\n{shape}",
        user_template=_block_after("User message template", text, name),
    )

"""Mirror the first five current projects in the homepage's curated order."""

import re
import textwrap
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

README = Path(__file__).resolve().parents[1] / "README.md"
LIMIT = 5


class ProjectIndex(HTMLParser):
    def __init__(self):
        super().__init__()
        self.projects = []
        self.item = None
        self.field = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "article" and "data-selected" in attrs:
            self.item = {}
        if self.item is None:
            return
        if tag == "button" and "aria-pressed" in attrs:
            self.field = "title"
        elif tag == "a" and "aria-label" in attrs:
            self.item["link"] = attrs.get("href", "")
        elif tag == "p":
            classes = attrs.get("class", "")
            if not classes:
                self.field = "description"
            elif "tools" in classes:
                self.field = "stack"

    def handle_data(self, data):
        if self.field:
            self.item[self.field] = self.item.get(self.field, "") + data

    def handle_endtag(self, tag):
        if tag in ("button", "p", "article"):
            self.field = None
        if tag == "article" and self.item is not None:
            self.projects.append(self.item)
            self.item = None


def cell(value, width):
    value = " ".join(value.split())
    if len(value) > width:
        boundary = value.rfind(". ", 0, width)
        value = value[:boundary + 1] if boundary >= width // 2 else textwrap.shorten(value, width, placeholder="…")
    return re.sub(r"([\\|`*_\[\]<>])", r"\\\1", value)


def update(readme, html):
    index = ProjectIndex()
    index.feed(html)
    index.close()
    if not index.projects:
        raise ValueError("Homepage project index missing or empty")

    rows = ["| Project | What it does | Stack |", "|---|---|---|"]
    for project in index.projects[:LIMIT]:
        title = cell(project.get("title", ""), 48)
        description = cell(project.get("description", ""), 130)
        stack = cell(project.get("stack", "").replace(", ", " · "), 55)
        link = project.get("link", "")
        if not title or not description:
            raise ValueError("Incomplete homepage project")
        if link:
            url = urlsplit(link)
            if url.scheme not in ("https", "http") or not url.hostname or re.search(r"[\s<>|\\]", link):
                raise ValueError("Invalid project link")
            title = f"[{title}](<{link}>)"
        rows.append(f"| {title} | {description} | {stack} |")

    start, end = "<!-- projects:start -->", "<!-- projects:end -->"
    if readme.count(start) != 1 or readme.count(end) != 1 or readme.index(start) > readme.index(end):
        raise ValueError("Invalid README project markers")
    before, _, rest = readme.partition(start)
    return before + start + "\n\n" + "\n".join(rows) + "\n\n" + end + rest.partition(end)[2]


if __name__ == "__main__":
    with urlopen("https://respire.my/", timeout=20) as response:
        html = response.read().decode("utf-8")
    original = README.read_text(encoding="utf-8")
    updated = update(original, html)
    if updated != original:
        README.write_text(updated, encoding="utf-8")

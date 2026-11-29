"""Extract the paste-ready form texts from an application HTML into a Markdown file.

Usage: python3 -I shared/tools/extract-fields.py <track>/docs/application/<name>.html <track>/docs/application/<name>-form-fields.md

Each <pre class="paste" id=... data-label=... data-limit=...> block becomes one section with a
```text fence. Highlight tags inside the block are dropped, so the text matches what the
"복사" button copies.
"""
import html
import re
import sys

PRE = re.compile(r'<pre class="paste[^"]*" id="([^"]+)" data-label="([^"]+)" data-limit="(\d+)">\n?(.*?)</pre>', re.S)


def main(src: str, out: str) -> None:
    page = open(src, encoding="utf-8").read()
    m = re.search(r"<title>(.*?)</title>", page)
    title = html.unescape(m.group(1)) if m else "참가 신청서"
    parts = [
        f"# {title} · 칸별 붙여 넣기 원고",
        "",
        f"`{src.split('/')[-1]}`에서 추출했다. 반영 위치, 근거, 제출 체크리스트는 그 HTML 문서에 있다.",
        "원고를 고칠 때는 HTML을 고친 뒤 이 파일을 다시 만든다:",
        f"`python3 -I shared/tools/extract-fields.py {src} {out}`",
        "",
        "성명·생년월일·연락처·이메일은 이 파일에 넣지 않는다. 신청 양식에서 직접 입력한다.",
    ]
    count = 0
    for field_id, label, limit, body in PRE.findall(page):
        text = html.unescape(re.sub(r"<[^>]+>", "", body))
        count += 1
        parts += ["", f"## {html.unescape(label)} ({len(text):,} / {int(limit):,}자)", "", "```text", text, "```"]
    if not count:
        sys.exit("no paste blocks found")
    open(out, "w", encoding="utf-8").write("\n".join(parts) + "\n")
    print(f"{count} fields -> {out}")


if __name__ == "__main__":
    main(*sys.argv[1:3])

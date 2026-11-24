"""Analyze a photo with the signed-in Codex CLI for a local preview."""

import base64
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path


def codex_menu(image, content, instructions, schema):
    cli = shutil.which("codex")
    if not cli:
        raise OSError("Codex CLI unavailable")
    folder = Path(tempfile.mkdtemp(prefix="majung-codex-menu-"))
    photo = folder / "menu.jpg"
    output_schema = folder / "schema.json"
    try:
        photo.write_bytes(base64.b64decode(image, validate=True))
        output_schema.write_text(json.dumps(schema), encoding="utf-8")
        command = [
            cli, "exec", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check",
            "--sandbox", "read-only", "--disable", "shell_tool", "--disable", "unified_exec",
            "--disable", "plugins", "--disable", "remote_plugin", "-c", 'web_search="disabled"',
            "-c", 'approval_policy="never"', "-c", "project_doc_max_bytes=0",
            "-c", 'model_reasoning_effort="low"', "--output-schema", str(output_schema),
            "--json", "-i", str(photo), "-",
        ]
        environment = {
            key: value for key, value in os.environ.items()
            if not key.upper().startswith(("CODEX_", "MAJUNG_"))
            and key.upper() not in {"OPENAI_API_KEY", "ANTHROPIC_API_KEY"}
        }
        prompt = instructions + "\n" + json.dumps(content) + "\nRead only the supplied image. Do not call tools."
        job = subprocess.run(command, input=prompt.encode(), cwd=folder, env=environment,
                             capture_output=True, timeout=75, check=True,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        answer = ""
        for line in job.stdout.splitlines():
            event = json.loads(line)
            item = event.get("item")
            if item and item["type"] not in {"reasoning", "agent_message"}:
                raise ValueError("Unexpected Codex activity")
            if event["type"] == "item.completed" and item["type"] == "agent_message":
                answer = item["text"]
        return json.loads(answer)
    finally:
        photo.unlink(missing_ok=True)
        output_schema.unlink(missing_ok=True)
        folder.rmdir()

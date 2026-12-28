#!/usr/bin/env python3
"""Real-time per-conversation process logger and model-switch handoff hook for Antigravity."""

import json
import os
import sys
from datetime import datetime
from pathlib import Path


MAX_RECENT_STEPS = 12
MAX_FILES_LIST = 20
MAX_ARG_PREVIEW = 120


def truncate(text: str, limit: int = MAX_ARG_PREVIEW) -> str:
    text = " ".join(str(text).split())
    if len(text) <= limit:
        return text
    return text[: limit - 3] + "..."


def summarize_tool_args(tool_name: str, args: dict) -> str:
    if not isinstance(args, dict) or not args:
        return ""
    priority_keys = (
        "Path",
        "path",
        "CommandLine",
        "command",
        "query",
        "Url",
        "url",
        "Role",
        "TypeName",
        "Action",
        "Description",
        "ScriptPath",
        "ServerName",
        "ToolName",
    )
    parts = []
    for key in priority_keys:
        if key in args and args[key] not in (None, "", []):
            parts.append(f"{key}={truncate(args[key])}")
            if len(parts) >= 2:
                break
    if not parts:
        for key, val in args.items():
            if val not in (None, "", []):
                parts.append(f"{key}={truncate(val, 60)}")
                if len(parts) >= 2:
                    break
    return ", ".join(parts)


def get_artifact_dir(payload: dict) -> Path:
    art_dir = payload.get("artifactDirectoryPath")
    if art_dir:
        return Path(art_dir)
    conv_id = payload.get("conversationId", "default")
    return Path.home() / ".gemini" / "antigravity-cli" / "brain" / conv_id


def load_state(state_path: Path) -> dict:
    if state_path.exists():
        try:
            return json.loads(state_path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "lastModel": "",
        "stepCount": 0,
        "filesRead": [],
        "filesModified": [],
        "recentSteps": [],
    }


def save_state(state_path: Path, state: dict) -> None:
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")


def append_log(log_path: Path, line: str, conv_id: str) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    if not log_path.exists():
        header = (
            f"# Realtime Process Log\n\n"
            f"- **Conversation ID**: `{conv_id}`\n"
            f"- **Created**: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n"
            f"---\n\n"
        )
        log_path.write_text(header, encoding="utf-8")
    with log_path.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def add_unique_capped(items: list, value: str, cap: int = MAX_FILES_LIST) -> list:
    if not value:
        return items
    if value in items:
        items.remove(value)
    items.append(value)
    return items[-cap:]


def handle_post_tool_use(payload: dict, art_dir: Path) -> dict:
    state_path = art_dir / ".process-state.json"
    log_path = art_dir / "process-log.md"
    state = load_state(state_path)

    now = datetime.now().strftime("%H:%M:%S")
    model = payload.get("modelName") or "unknown"
    step_idx = payload.get("stepIdx", "?")
    tool_call = payload.get("toolCall") or {}
    tool_name = tool_call.get("name") or "unknown_tool"
    args = tool_call.get("args") or {}
    error = payload.get("error")
    conv_id = payload.get("conversationId", "unknown")

    summary = summarize_tool_args(tool_name, args)
    status = f"ERROR: {truncate(error, 80)}" if error else "OK"
    entry = f"- `[{now}]` `[step {step_idx} | {model}]` **{tool_name}**"
    if summary:
        entry += f" ({summary})"
    entry += f" -> `{status}`"

    append_log(log_path, entry, conv_id)

    # Track files read/modified to prevent redundant tool calls after model switch
    path_arg = args.get("Path") or args.get("path")
    if path_arg and not error:
        if tool_name in ("read_file", "view_file"):
            start = args.get("StartLine")
            end = args.get("EndLine")
            label = f"{path_arg}" + (f" (L{start}-{end})" if start or end else "")
            state["filesRead"] = add_unique_capped(state.get("filesRead", []), label)
        elif tool_name in ("write_file", "edit_file", "replace_file_content", "multi_replace_file_content"):
            state["filesModified"] = add_unique_capped(state.get("filesModified", []), str(path_arg))

    recent = state.get("recentSteps", [])
    recent.append(f"[{now}] {tool_name}: {summary or status} ({'ERR' if error else 'OK'})")
    state["recentSteps"] = recent[-MAX_RECENT_STEPS:]
    state["stepCount"] = state.get("stepCount", 0) + 1
    if model and model != "unknown":
        state["lastModel"] = model
    state["lastUpdated"] = datetime.now().isoformat(timespec="seconds")

    save_state(state_path, state)
    return {}


def handle_pre_invocation(payload: dict, art_dir: Path) -> dict:
    state_path = art_dir / ".process-state.json"
    log_path = art_dir / "process-log.md"
    state = load_state(state_path)

    model = payload.get("modelName") or ""
    last_model = state.get("lastModel") or ""
    conv_id = payload.get("conversationId", "unknown")

    if not model:
        return {}

    if not last_model:
        state["lastModel"] = model
        save_state(state_path, state)
        return {}

    if last_model != model:
        now = datetime.now().strftime("%H:%M:%S")
        append_log(
            log_path,
            f"\n### Model Switched: `{last_model}` -> `{model}` ({now})\n",
            conv_id,
        )
        state["lastModel"] = model
        save_state(state_path, state)

        recent = state.get("recentSteps", [])
        files_read = state.get("filesRead", [])
        files_mod = state.get("filesModified", [])

        if not recent and not files_read and not files_mod:
            return {}

        lines = [
            f"[REALTIME PROCESS HANDOFF] Model switched from `{last_model}` to `{model}`.",
            f"Full real-time log: `{log_path}`",
            "Do NOT re-read files or re-run commands already completed below unless a file was modified since or you need a different line range:",
        ]
        if files_mod:
            lines.append("Files modified in this conversation:")
            lines.extend(f"  - {p}" for p in files_mod[-10:])
        if files_read:
            lines.append("Files already read:")
            lines.extend(f"  - {p}" for p in files_read[-10:])
        if recent:
            lines.append("Recent completed steps:")
            lines.extend(f"  - {s}" for s in recent[-8:])

        return {
            "injectSteps": [
                {
                    "systemMessage": {
                        "systemMessage": "\n".join(lines),
                    }
                }
            ]
        }

    return {}


def handle_stop(payload: dict, art_dir: Path) -> dict:
    log_path = art_dir / "process-log.md"
    conv_id = payload.get("conversationId", "unknown")
    reason = payload.get("terminationReason", "UNKNOWN")
    model = payload.get("modelName") or "unknown"
    now = datetime.now().strftime("%H:%M:%S")
    append_log(log_path, f"- `[{now}]` `[TURN END | {model}]` reason=`{reason}`\n", conv_id)
    return {}


def main() -> None:
    try:
        raw = sys.stdin.read()
        if not raw or not raw.strip():
            print("{}")
            return
        payload = json.loads(raw)
        event = payload.get("hookEventName", "")
        art_dir = get_artifact_dir(payload)

        if event == "PostToolUse":
            result = handle_post_tool_use(payload, art_dir)
        elif event == "PreInvocation":
            result = handle_pre_invocation(payload, art_dir)
        elif event == "Stop":
            result = handle_stop(payload, art_dir)
        else:
            result = {}

        print(json.dumps(result, ensure_ascii=False))
    except Exception:
        # Never block or crash the agent loop on hook errors
        print("{}")


if __name__ == "__main__":
    main()

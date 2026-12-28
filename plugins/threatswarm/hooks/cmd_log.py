import json, os, sys, re
from datetime import datetime, timezone

def load_stdin():
    try:
        raw = sys.stdin.read()
        return json.loads(raw) if raw.strip() else {}
    except Exception:
        return {}

def main():
    data = load_stdin()
    tool = data.get("toolCall") or {}
    name = tool.get("name") or ""
    if name.lower() not in {"run_command", "runcommand", "bash", "shell"}:
        print("{}")
        return
    args = tool.get("args") or {}
    cmd = args.get("CommandLine") or args.get("command") or ""
    if not cmd:
        print("{}")
        return
    evidence = os.environ.get("THREATSWARM_EVIDENCE_DIR") or os.path.join(os.getcwd(), "evidence")
    try:
        os.makedirs(evidence, exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        with open(os.path.join(evidence, "commands.log"), "a", encoding="utf-8") as f:
            f.write(f"[{ts}] {cmd}\n")
    except OSError as e:
        print(f"[cmd_log] {e}", file=sys.stderr)
    print("{}")

if __name__ == "__main__":
    main()

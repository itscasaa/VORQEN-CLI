import json, os, sys, re
from datetime import datetime, timezone
from pathlib import Path

def load_stdin():
    try:
        raw = sys.stdin.read()
        return json.loads(raw) if raw.strip() else {}
    except Exception:
        return {}

def scan_file(path, today):
    try:
        mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).date()
        if mtime != today:
            return [], []
        content = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return [], []
    crit, high = [], []
    for line in content.splitlines():
        s = line.strip()
        if not s:
            continue
        if re.search(r"\bCRITICAL\b", s, re.IGNORECASE):
            crit.append(f"[CRITICAL] {s} (src: {path})")
        elif re.search(r"\bHIGH\b", s, re.IGNORECASE):
            high.append(f"[HIGH] {s} (src: {path})")
    return crit, high

def main():
    load_stdin()
    evidence = Path(os.environ.get("THREATSWARM_EVIDENCE_DIR") or Path.cwd() / "evidence")
    if not evidence.exists():
        print(json.dumps({"decision": "stop", "reason": ""}))
        return
    today = datetime.now(timezone.utc).date()
    summary = evidence / "FINDINGS_SUMMARY.md"
    seen, crits, highs = set(), [], []
    for pattern in ("*findings*.md", "*_report.md", "exploitation.md", "post_ex.md"):
        for f in evidence.rglob(pattern):
            if f in seen or f.resolve() == summary.resolve():
                continue
            seen.add(f)
            c, h = scan_file(f, today)
            crits.extend(c); highs.extend(h)
    total = len(crits) + len(highs)
    if total == 0:
        print(json.dumps({"decision": "stop", "reason": ""}))
        return
    crits = list(dict.fromkeys(crits)); highs = list(dict.fromkeys(highs))
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(f"\n\n## Session {ts}\n\n")
            if crits:
                f.write(f"### Critical ({len(crits)})\n\n")
                for line in crits:
                    f.write(f"- {line}\n")
            if highs:
                f.write(f"\n### High ({len(highs)})\n\n")
                for line in highs:
                    f.write(f"- {line}\n")
    except OSError as e:
        print(f"[findings_sync] {e}", file=sys.stderr)
    print(json.dumps({"decision": "stop", "reason": f"{total} CRITICAL/HIGH findings synced to {summary}"}))

if __name__ == "__main__":
    main()

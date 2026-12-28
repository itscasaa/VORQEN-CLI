#!/usr/bin/env python3
"""
AGY2 Unified Security Toolkit Hub & Parallel Recon Orchestrator (rt.py)
Centralizes all local security tools under C:\\Users\\ndenz\\.gemini\\antigravity-ag2\\redteam
and runs multi-tool reconnaissance stages in parallel with compact auto-generated reports.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

HUB_ROOT = Path(__file__).resolve().parent
BIN_DIR = HUB_ROOT / "bin"
TOOLS_DIR = HUB_ROOT / "tools"
PROFILES_FILE = HUB_ROOT / "profiles" / "pipelines.json"
MODES_FILE = HUB_ROOT / "profiles" / "modes.json"
REGISTRY_FILE = HUB_ROOT / "registry.json"
REPORTS_ROOT = HUB_ROOT / "reports"
GEMINI_CONFIG_DIR = Path.home() / ".gemini" / "config"
MCP_CONFIG_FILE = GEMINI_CONFIG_DIR / "mcp_config.json"
AGY_CONFIG_FILE = GEMINI_CONFIG_DIR / "config.json"

PHASES = [
    "subdomain", "dns", "ports", "http", "urls", "fuzz", "params",
    "vuln", "xss", "sqli", "proxy", "orchestrator", "zap", "ad",
    "jwt", "ssti", "waf", "api", "payloads", "exploit", "batch",
]

INTERESTING_KEYWORDS = (
    "admin", "login", "signin", "auth", "oauth", "sso", "token", "jwt",
    "api", "graphql", "swagger", "openapi", "v1", "v2", "internal",
    "debug", "actuator", "metrics", "health", "status", "config",
    "env", "backup", "upload", "download", "export", "import", "file",
    "redirect", "callback", "webhook", "reset", "register", "user",
)

STATIC_EXTS = (
    ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".webp", ".woff",
    ".woff2", ".ttf", ".eot", ".css", ".mp4", ".mp3", ".avi", ".pdf",
)


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def sanitize_target_name(raw: str) -> str:
    s = raw.strip()
    if "://" in s:
        p = urlparse(s)
        host = p.netloc or p.path
    else:
        host = s.split("/")[0]
    host = re.sub(r"[^A-Za-z0-9._-]+", "_", host).strip("_")
    return host or "target"


def extract_host(raw: str) -> str:
    s = raw.strip()
    if "://" in s:
        p = urlparse(s)
        return (p.hostname or s).lower()
    return s.split("/")[0].split(":")[0].lower()


def is_ip(host: str) -> bool:
    return bool(re.fullmatch(r"\d{1,3}(\.\d{1,3}){3}", host))


def resolve_tool(name: str, prefer_hub: bool = False) -> str | None:
    if prefer_hub:
        for ext in (".cmd", ".bat", ".exe"):
            cand = BIN_DIR / f"{name}{ext}"
            if cand.is_file():
                return str(cand)
    # Search outside hub bin first when syncing so shims don't point to themselves
    path_env = os.environ.get("PATH", "")
    hub_bin_norm = str(BIN_DIR).lower()
    filtered_dirs = [
        d for d in path_env.split(os.pathsep)
        if d and os.path.normpath(d).lower() != os.path.normpath(hub_bin_norm).lower()
    ]
    found = shutil.which(name, path=os.pathsep.join(filtered_dirs))
    if found:
        return found
    return shutil.which(name)


def ensure_workspace(target_slug: str) -> Path:
    base = REPORTS_ROOT / target_slug
    base.mkdir(parents=True, exist_ok=True)
    for d in PHASES:
        (base / d).mkdir(exist_ok=True)
    return base


def write_lines(path: Path, lines: list[str]) -> int:
    clean = sorted({ln.strip() for ln in lines if ln and ln.strip()})
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(clean) + ("\n" if clean else ""), encoding="utf-8")
    return len(clean)


def read_lines(path: Path) -> list[str]:
    if not path.is_file():
        return []
    return [ln.strip() for ln in path.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]


def run_tool_proc(
    name: str,
    cmd: list[str],
    log_path: Path,
    timeout: int = 180,
    stdin_text: str | None = None,
) -> dict[str, Any]:
    t0 = time.monotonic()
    log_path.parent.mkdir(parents=True, exist_ok=True)
    exe = cmd[0]
    resolved = resolve_tool(exe, prefer_hub=False) or resolve_tool(exe, prefer_hub=True)
    if not resolved:
        msg = f"[MISSING] Tool not found: {exe}\n"
        log_path.write_text(msg, encoding="utf-8")
        return {
            "name": name,
            "cmd": " ".join(cmd),
            "status": "MISSING",
            "exit_code": 127,
            "duration_s": 0.0,
            "lines": 0,
            "log": str(log_path),
        }

    full_cmd = [resolved] + cmd[1:]
    # .cmd / .bat on Windows run cleanly via cmd /c when called from subprocess
    if resolved.lower().endswith((".cmd", ".bat")):
        full_cmd = ["cmd", "/c", resolved] + cmd[1:]

    status = "OK"
    exit_code = 0
    out_text = ""
    proc: subprocess.Popen[str] | None = None
    try:
        proc = subprocess.Popen(
            full_cmd,
            stdin=subprocess.PIPE if stdin_text is not None else subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        out_text, _ = proc.communicate(input=stdin_text, timeout=timeout)
        out_text = out_text or ""
        exit_code = proc.returncode or 0
        if exit_code != 0:
            status = "WARN"
    except subprocess.TimeoutExpired as exc:
        if proc is not None:
            # Force-kill entire child process tree on Windows so zero recon tools linger
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            try:
                rem, _ = proc.communicate(timeout=3)
            except Exception:
                rem = ""
        else:
            rem = ""
        raw_out = exc.stdout or rem or ""
        if isinstance(raw_out, bytes):
            raw_out = raw_out.decode("utf-8", errors="replace")
        out_text = raw_out + f"\n[TIMEOUT after {timeout}s - process tree terminated]\n"
        status = "TIMEOUT"
        exit_code = 124
    except Exception as exc:
        if proc is not None and proc.poll() is None:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        out_text = f"[ERROR] {exc}\n"
        status = "ERROR"
        exit_code = 1

    log_path.write_text(out_text, encoding="utf-8")
    dur = round(time.monotonic() - t0, 2)
    line_count = sum(1 for ln in out_text.splitlines() if ln.strip())
    return {
        "name": name,
        "cmd": " ".join(cmd),
        "status": status,
        "exit_code": exit_code,
        "duration_s": dur,
        "lines": line_count,
        "log": str(log_path),
    }


def cmd_sync(_args: argparse.Namespace) -> int:
    reg = load_json(REGISTRY_FILE)
    BIN_DIR.mkdir(parents=True, exist_ok=True)
    created = 0
    missing = []
    for tool_name in reg["tools"].keys():
        src = resolve_tool(tool_name, prefer_hub=False)
        shim = BIN_DIR / f"{tool_name}.cmd"
        if not src:
            missing.append(tool_name)
            continue
        if src.lower().endswith((".cmd", ".bat")):
            content = f'@echo off\r\ncall "{src}" %*\r\nexit /b %ERRORLEVEL%\r\n'
        else:
            content = f'@echo off\r\n"{src}" %*\r\nexit /b %ERRORLEVEL%\r\n'
        shim.write_text(content, encoding="utf-8")
        created += 1

    # Also ensure rt.cmd inside HUB_ROOT\bin and %USERPROFILE%\.local\bin
    rt_shim = f'@echo off\r\nsetlocal\r\nset "PYTHONUTF8=1"\r\npython "{HUB_ROOT / "rt.py"}" %*\r\nexit /b %ERRORLEVEL%\r\n'
    (HUB_ROOT / "rt.cmd").write_text(rt_shim, encoding="utf-8")
    (BIN_DIR / "rt.cmd").write_text(rt_shim, encoding="utf-8")
    local_bin = Path.home() / ".local" / "bin"
    if local_bin.is_dir():
        (local_bin / "rt.cmd").write_text(rt_shim, encoding="utf-8")

    print(f"[SYNC] Shims generated: {created}/{len(reg['tools'])} in {BIN_DIR}")
    if missing:
        print(f"[SYNC] Missing tools ({len(missing)}): {', '.join(missing)}")
    return 0


def cmd_doctor(_args: argparse.Namespace) -> int:
    reg = load_json(REGISTRY_FILE)
    tools = reg["tools"]
    ok = 0
    miss = []
    shim_miss = []
    for name, info in tools.items():
        src = resolve_tool(name, prefer_hub=False)
        shim = BIN_DIR / f"{name}.cmd"
        if src:
            ok += 1
            if not shim.is_file():
                shim_miss.append(name)
        else:
            miss.append((name, info["desc"]))

    ruby = resolve_tool("ruby", prefer_hub=False)
    templates_ok = (TOOLS_DIR / "nuclei-templates").exists()
    wordlists_ok = (TOOLS_DIR / "wordlists").exists()
    junctions = sorted(p.name for p in TOOLS_DIR.iterdir()) if TOOLS_DIR.is_dir() else []

    print(f"=== AGY2 RedTeam Hub Doctor ({HUB_ROOT}) ===")
    print(f"Tools OK        : {ok}/{len(tools)}")
    print(f"Hub Shims Ready : {ok - len(shim_miss)}/{ok} (dir: {BIN_DIR})")
    print(f"Tool Junctions  : {len(junctions)} ({', '.join(junctions)})")
    print(f"Nuclei Templates: {'OK' if templates_ok else 'MISSING'}")
    print(f"Wordlists Dir   : {'OK' if wordlists_ok else 'MISSING'}")
    print(f"Ruby (for MSF)  : {'OK -> ' + ruby if ruby else 'MISSING (msfconsole/msfvenom need Ruby)'}")
    print(f"MCP Servers     : {', '.join(reg.get('mcp_servers', {}).keys())}")
    if miss:
        print("\nMissing Tools:")
        for n, d in miss:
            print(f"  - {n:<15} {d}")
    if shim_miss:
        print(f"\nRun 'rt sync' to create {len(shim_miss)} missing hub shims.")
    return 0


def cmd_list(args: argparse.Namespace) -> int:
    reg = load_json(REGISTRY_FILE)
    cat_filter = (args.category or "").lower().strip()
    by_cat: dict[str, list[tuple[str, str, str]]] = {}
    for name, info in reg["tools"].items():
        cat = info["category"]
        if cat_filter and cat.lower() != cat_filter:
            continue
        state = "OK" if resolve_tool(name, prefer_hub=False) else "MISS"
        by_cat.setdefault(cat, []).append((name, state, info["desc"]))
    for cat, items in by_cat.items():
        print(f"\n[{cat.upper()}]")
        for n, st, desc in items:
            print(f"  {n:<15} [{st:<4}] {desc}")
    if not cat_filter:
        print("\n[MCP SERVERS]")
        for m, desc in reg.get("mcp_servers", {}).items():
            print(f"  {m:<15} [MCP ] {desc}")
    return 0


def cmd_exec(args: argparse.Namespace) -> int:
    cmd = list(args.command)
    if cmd and cmd[0] == "--":
        cmd = cmd[1:]
    if not cmd:
        print("Error: no command provided after --", file=sys.stderr)
        return 2
    slug = sanitize_target_name(args.target)
    base = ensure_workspace(slug)
    tool = Path(cmd[0]).stem
    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    log_path = base / args.phase / f"{tool}_{ts}.txt"
    res = run_tool_proc(tool, cmd, log_path, timeout=args.timeout)
    lines = read_lines(log_path)
    print(f"[{res['status']}] {tool} (exit={res['exit_code']}, {res['duration_s']}s, {res['lines']} lines) -> {log_path}")
    preview = args.preview
    if preview > 0 and lines:
        for ln in lines[:preview]:
            print(f"  {ln[:180]}")
        if len(lines) > preview:
            print(f"  ... (+{len(lines) - preview} more lines in log)")
    return 0 if res["exit_code"] == 0 else res["exit_code"]


def cmd_batch(args: argparse.Namespace) -> int:
    slug = sanitize_target_name(args.target)
    base = ensure_workspace(slug)
    jobs: list[dict[str, Any]] = []
    if args.file:
        spec = load_json(Path(args.file))
        jobs.extend(spec if isinstance(spec, list) else spec.get("jobs", []))
    for spec_str in args.job or []:
        if ":" not in spec_str:
            print(f"Invalid --job '{spec_str}'. Expected 'phase:command args...'", file=sys.stderr)
            return 2
        phase, cmd_str = spec_str.split(":", 1)
        tokens = shlex.split(cmd_str, posix=False)
        tokens = [t.strip('"') for t in tokens]
        jobs.append({"phase": phase.strip(), "cmd": tokens, "name": Path(tokens[0]).stem})

    if not jobs:
        print("No jobs provided. Use --job 'phase:tool args' or --file jobs.json", file=sys.stderr)
        return 2

    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(args.workers, len(jobs))) as pool:
        futs = []
        for idx, j in enumerate(jobs, 1):
            phase = j.get("phase", "batch")
            cmd = j["cmd"] if isinstance(j["cmd"], list) else shlex.split(j["cmd"], posix=False)
            name = j.get("name") or f"{Path(cmd[0]).stem}_{idx}"
            timeout = int(j.get("timeout", args.timeout))
            log_path = base / phase / f"{name}_{ts}.txt"
            futs.append(pool.submit(run_tool_proc, name, cmd, log_path, timeout))
        for f in concurrent.futures.as_completed(futs):
            results.append(f.result())

    meta_path = base / "batch" / f"batch_{ts}.json"
    meta_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(f"=== Batch Completed ({len(results)} jobs) -> {meta_path} ===")
    for r in sorted(results, key=lambda x: x["name"]):
        print(f"  [{r['status']:<7}] {r['name']:<18} {r['duration_s']:>6.1f}s  {r['lines']:>5} lines  -> {r['log']}")
    return 0


def parse_httpx_json(path: Path) -> list[dict[str, Any]]:
    rows = []
    for ln in read_lines(path):
        if not ln.startswith("{"):
            continue
        try:
            obj = json.loads(ln)
        except json.JSONDecodeError:
            continue
        rows.append({
            "url": obj.get("url", ""),
            "status_code": obj.get("status_code"),
            "title": (obj.get("title") or "").replace("\n", " ").strip()[:80],
            "webserver": obj.get("webserver") or "",
            "tech": obj.get("tech") or [],
            "cdn": obj.get("cdn_name") or ("CDN" if obj.get("cdn") else ""),
            "content_length": obj.get("content_length", 0),
            "host": obj.get("host", ""),
            "a": obj.get("a") or [],
        })
    return rows


def parse_nuclei_json(path: Path) -> list[dict[str, Any]]:
    findings = []
    for ln in read_lines(path):
        if not ln.startswith("{"):
            continue
        try:
            obj = json.loads(ln)
        except json.JSONDecodeError:
            continue
        info = obj.get("info") or {}
        findings.append({
            "template_id": obj.get("template-id", ""),
            "name": info.get("name", ""),
            "severity": (info.get("severity") or "info").lower(),
            "matched_at": obj.get("matched-at") or obj.get("host") or "",
            "tags": info.get("tags") or [],
        })
    return findings


def classify_urls(urls: list[str]) -> dict[str, list[str]]:
    seen = set()
    all_clean: list[str] = []
    param_urls: list[str] = []
    js_urls: list[str] = []
    api_urls: list[str] = []
    interesting_urls: list[str] = []

    for u in urls:
        u = u.strip()
        if not u.startswith(("http://", "https://")):
            continue
        if u in seen:
            continue
        seen.add(u)
        low = u.lower()
        p = urlparse(u)
        path_low = p.path.lower()
        if any(path_low.endswith(ext) for ext in STATIC_EXTS):
            continue
        all_clean.append(u)
        if p.query:
            param_urls.append(u)
        if path_low.endswith(".js") or ".js?" in low:
            js_urls.append(u)
        if any(k in path_low for k in ("/api/", "/v1/", "/v2/", "/v3/", "/graphql", "/swagger", "/openapi", "/rest/")):
            api_urls.append(u)
        if any(k in low for k in INTERESTING_KEYWORDS):
            interesting_urls.append(u)

    return {
        "all": sorted(all_clean),
        "params": sorted(param_urls),
        "js": sorted(js_urls),
        "api": sorted(api_urls),
        "interesting": sorted(interesting_urls),
    }


def compile_report(base: Path, target_display: str, mode: str = "manual", runs: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    subs = read_lines(base / "subdomain" / "subdomains.txt")
    dns_live = read_lines(base / "dns" / "dns_live.txt")
    http_rows = parse_httpx_json(base / "http" / "httpx.jsonl")
    http_live = read_lines(base / "http" / "http_live.txt")
    ports = read_lines(base / "ports" / "open_ports.txt")
    all_urls = read_lines(base / "urls" / "all_urls.txt")
    param_urls = read_lines(base / "urls" / "param_urls.txt")
    js_urls = read_lines(base / "urls" / "js_urls.txt")
    api_urls = read_lines(base / "urls" / "api_urls.txt")
    interesting_urls = read_lines(base / "urls" / "interesting_urls.txt")
    nuclei_findings = parse_nuclei_json(base / "vuln" / "nuclei.jsonl")

    if runs is None:
        meta_file = base / "run_meta.json"
        if meta_file.is_file():
            try:
                runs = load_json(meta_file).get("runs", [])
            except Exception:
                runs = []
        else:
            runs = []

    sev_order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    nuclei_findings.sort(key=lambda f: (sev_order.get(f["severity"], 9), f["template_id"]))
    sev_counts: dict[str, int] = {}
    for f in nuclei_findings:
        sev_counts[f["severity"]] = sev_counts.get(f["severity"], 0) + 1

    tech_counts: dict[str, int] = {}
    waf_cdn_hosts: list[str] = []
    for row in http_rows:
        for t in row.get("tech") or []:
            tech_counts[t] = tech_counts.get(t, 0) + 1
        if row.get("cdn"):
            waf_cdn_hosts.append(f"{row['url']} ({row['cdn']})")

    summary = {
        "target": target_display,
        "mode": mode,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "workspace": str(base),
        "metrics": {
            "subdomains": len(subs),
            "dns_live": len(dns_live),
            "http_live": len(http_rows) or len(http_live),
            "open_ports": len(ports),
            "urls_total": len(all_urls),
            "urls_with_params": len(param_urls),
            "urls_js": len(js_urls),
            "urls_api": len(api_urls),
            "urls_interesting": len(interesting_urls),
            "nuclei_findings": len(nuclei_findings),
            "nuclei_by_severity": sev_counts,
        },
        "top_tech": sorted(tech_counts.items(), key=lambda x: -x[1])[:15],
        "runs": runs,
    }
    (base / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

    # Build compact, token-efficient REPORT.md
    m = summary["metrics"]
    md: list[str] = [
        f"# Recon & Assessment Report: `{target_display}`",
        "",
        f"- **Generated:** {summary['generated_at']}",
        f"- **Profile:** `{mode}`",
        f"- **Workspace:** `{base}`",
        "",
        "## 1. Executive Surface Metrics",
        "",
        "| Metric | Count | File |",
        "| :--- | ---: | :--- |",
        f"| Subdomains | {m['subdomains']} | `subdomain/subdomains.txt` |",
        f"| DNS Live | {m['dns_live']} | `dns/dns_live.txt` |",
        f"| HTTP Live Hosts | {m['http_live']} | `http/http_live.txt` |",
        f"| Open TCP Ports | {m['open_ports']} | `ports/open_ports.txt` |",
        f"| Filtered URLs | {m['urls_total']} | `urls/all_urls.txt` |",
        f"| Parameterized URLs | {m['urls_with_params']} | `urls/param_urls.txt` |",
        f"| API Endpoints | {m['urls_api']} | `urls/api_urls.txt` |",
        f"| JS Assets | {m['urls_js']} | `urls/js_urls.txt` |",
        f"| High-Value URLs | {m['urls_interesting']} | `urls/interesting_urls.txt` |",
        f"| Nuclei Findings | {m['nuclei_findings']} | `vuln/nuclei.jsonl` |",
        "",
    ]

    if nuclei_findings:
        md.append("## 2. Automated Scanner Findings (Nuclei)")
        md.append("")
        md.append("| Severity | Template | Name | Matched At |")
        md.append("| :--- | :--- | :--- | :--- |")
        for f in nuclei_findings[:40]:
            md.append(f"| **{f['severity'].upper()}** | `{f['template_id']}` | {f['name']} | `{f['matched_at']}` |")
        if len(nuclei_findings) > 40:
            md.append(f"\n_... +{len(nuclei_findings) - 40} additional findings in `vuln/nuclei.jsonl`._")
        md.append("")
    else:
        md.append("## 2. Automated Scanner Findings (Nuclei)\n\n_No findings recorded (or Nuclei not enabled in this profile)._\n")

    md.append("## 3. Live HTTP Attack Surface (Top 30)")
    md.append("")
    if http_rows:
        md.append("| Status | URL | Title | Tech | Server/CDN |")
        md.append("| ---: | :--- | :--- | :--- | :--- |")
        # Prioritize 200/30x/401/403/500
        prio_rows = sorted(
            http_rows,
            key=lambda r: (0 if r["status_code"] in (200, 401, 403, 500) else 1, r["url"]),
        )
        for r in prio_rows[:30]:
            tech = ", ".join(r["tech"][:4])
            srv = " / ".join(x for x in (r["webserver"], r["cdn"]) if x)
            md.append(f"| {r['status_code']} | `{r['url']}` | {r['title']} | {tech} | {srv} |")
        if len(http_rows) > 30:
            md.append(f"\n_... +{len(http_rows) - 30} more hosts in `http/http_live.txt`._")
    elif http_live:
        for u in http_live[:30]:
            md.append(f"- `{u}`")
    else:
        md.append("_No live HTTP hosts discovered._")
    md.append("")

    if ports:
        md.append("## 4. Open Ports (Top 40)")
        md.append("")
        for p in ports[:40]:
            md.append(f"- `{p}`")
        if len(ports) > 40:
            md.append(f"\n_... +{len(ports) - 40} more in `ports/open_ports.txt`._")
        md.append("")

    md.append("## 5. Prioritized Endpoints for Manual Review")
    md.append("")
    if api_urls:
        md.append(f"### API Endpoints ({len(api_urls)} total, showing up to 20)")
        for u in api_urls[:20]:
            md.append(f"- `{u}`")
        md.append("")
    if interesting_urls:
        md.append(f"### High-Value / Auth / Admin / Config URLs ({len(interesting_urls)} total, showing up to 25)")
        for u in interesting_urls[:25]:
            md.append(f"- `{u}`")
        md.append("")
    if param_urls:
        md.append(f"### Parameterized URLs ({len(param_urls)} total, showing up to 20)")
        for u in param_urls[:20]:
            md.append(f"- `{u}`")
        md.append("")
    if js_urls:
        md.append(f"### JavaScript Bundles ({len(js_urls)} total, showing up to 15)")
        for u in js_urls[:15]:
            md.append(f"- `{u}`")
        md.append("")

    if runs:
        md.append("## 6. Execution Telemetry")
        md.append("")
        md.append("| Stage/Tool | Status | Duration | Lines | Log |")
        md.append("| :--- | :--- | ---: | ---: | :--- |")
        for r in runs:
            rel_log = os.path.relpath(r["log"], base) if r.get("log") else "-"
            md.append(f"| `{r['name']}` | {r['status']} | {r['duration_s']}s | {r['lines']} | `{rel_log}` |")
        md.append("")

    (base / "REPORT.md").write_text("\n".join(md), encoding="utf-8")

    # Build REVIEW_QUEUE.md (structured checklist for manual phase-by-phase verification)
    rq: list[str] = [
        f"# Manual Verification Checklist: `{target_display}`",
        "",
        "Generated automatically from parallel recon results so you can review high-signal targets 1-by-1 without re-running discovery.",
        "",
    ]
    step_no = 1
    if nuclei_findings:
        rq.append(f"## {step_no}. Validate Scanner Findings ({len(nuclei_findings)})")
        for f in nuclei_findings[:15]:
            rq.append(f"- [ ] `[{f['severity'].upper()}]` `{f['template_id']}` -> `{f['matched_at']}`")
        rq.append("")
        step_no += 1

    if api_urls or interesting_urls:
        rq.append(f"## {step_no}. Inspect High-Value & API Endpoints")
        for u in (api_urls[:10] + interesting_urls[:10])[:15]:
            rq.append(f"- [ ] Review auth/access control & response headers: `{u}`")
        rq.append("")
        step_no += 1

    if param_urls:
        rq.append(f"## {step_no}. Input Validation Review (Parameterized Endpoints)")
        for u in param_urls[:15]:
            rq.append(f"- [ ] Inspect parameter handling & sanitization: `{u}`")
        rq.append("")
        step_no += 1

    if js_urls:
        rq.append(f"## {step_no}. Client-Side JS & Secret Exposure Audit")
        rq.append(f"- [ ] Run `cybermes_scan_secrets` or inspect top JS bundles ({len(js_urls)} found in `urls/js_urls.txt`)")
        for u in js_urls[:8]:
            rq.append(f"  - `{u}`")
        rq.append("")
        step_no += 1

    if waf_cdn_hosts:
        rq.append(f"## {step_no}. WAF / CDN Presence Noted")
        for w in waf_cdn_hosts[:10]:
            rq.append(f"- [ ] `{w}`")
        rq.append("")
        step_no += 1

    if ports:
        non_web = [p for p in ports if not p.endswith((":80", ":443"))]
        if non_web:
            rq.append(f"## {step_no}. Non-HTTP Open Ports ({len(non_web)})")
            for p in non_web[:15]:
                rq.append(f"- [ ] Banner / service audit on `{p}`")
            rq.append("")

    (base / "REVIEW_QUEUE.md").write_text("\n".join(rq), encoding="utf-8")

    # Build CONTEXT_BRIEF.md (ultra-compact <=35 lines for context pruning / post-/compact resume)
    brief: list[str] = [
        f"# Context Brief: `{target_display}` (`{mode}`)",
        f"Stats: subs={m['subdomains']} | dns={m['dns_live']} | http={m['http_live']} | ports={m['open_ports']} | urls={m['urls_total']} (params={m['urls_with_params']}, api={m['urls_api']}, js={m['urls_js']}) | nuclei={m['nuclei_findings']}",
        f"Top Tech: {', '.join(f'{k}({v})' for k, v in summary['top_tech'][:6]) or 'none'}",
        "",
        "## Top Live Hosts",
    ]
    if http_rows:
        prio_rows = sorted(
            http_rows,
            key=lambda r: (0 if r["status_code"] in (200, 401, 403, 500) else 1, r["url"]),
        )
        for r in prio_rows[:8]:
            t = ", ".join(r["tech"][:3])
            brief.append(f"- [{r['status_code']}] {r['url']} ({r['title'] or '-'} | {t or r['webserver'] or '-'})")
    elif http_live:
        for u in http_live[:8]:
            brief.append(f"- {u}")
    else:
        brief.append("- (none)")

    if nuclei_findings:
        brief.append("\n## Top Scanner Findings")
        for f in nuclei_findings[:8]:
            brief.append(f"- [{f['severity'].upper()}] {f['template_id']} -> {f['matched_at']}")

    top_ep = (api_urls[:4] + interesting_urls[:4] + param_urls[:4])[:8]
    if top_ep:
        brief.append("\n## Priority Endpoints")
        for u in top_ep:
            brief.append(f"- {u}")

    brief.append(f"\nFiles: REPORT.md | REVIEW_QUEUE.md | summary.json (workspace: {base})")
    (base / "CONTEXT_BRIEF.md").write_text("\n".join(brief) + "\n", encoding="utf-8")
    return summary


def cmd_recon(args: argparse.Namespace) -> int:
    profiles = load_json(PROFILES_FILE)
    mode = args.mode
    if mode not in profiles:
        print(f"Unknown mode '{mode}'. Choose from: {', '.join(profiles.keys())}", file=sys.stderr)
        return 2

    cfg = dict(profiles[mode])
    if args.timeout:
        cfg["tool_timeout"] = args.timeout
    if args.rate:
        cfg["rate_limit"] = args.rate

    raw_target = args.target.strip()
    host = extract_host(raw_target)
    slug = sanitize_target_name(raw_target)
    base = ensure_workspace(slug)
    timeout = int(cfg.get("tool_timeout", 180))
    rate = int(cfg.get("rate_limit", 20))
    conc = int(cfg.get("concurrency", 15))
    runs: list[dict[str, Any]] = []
    t_start = time.monotonic()

    single_mode = (mode == "single") or is_ip(host) or ("://" in raw_target and not args.force_subdomains)

    print(f"=== AGY2 Parallel Recon: {raw_target} (mode={mode}, workspace={base}) ===")

    # STAGE 1: Parallel Passive Subdomain Discovery + DNS Validation
    subs_file = base / "subdomain" / "subdomains.txt"
    dns_file = base / "dns" / "dns_live.txt"
    if not single_mode and cfg.get("subdomains"):
        print("[Stage 1/4] Passive subdomain discovery (parallel)...")
        sub_jobs: list[tuple[str, list[str], Path]] = []
        if "subfinder" in cfg["subdomains"]:
            sub_jobs.append(("subfinder", ["subfinder", "-d", host, "-all", "-silent", "-duc"], base / "subdomain" / "subfinder.txt"))
        if "assetfinder" in cfg["subdomains"]:
            sub_jobs.append(("assetfinder", ["assetfinder", "--subs-only", host], base / "subdomain" / "assetfinder.txt"))
        if "amass" in cfg["subdomains"]:
            sub_jobs.append(("amass", ["amass", "enum", "-passive", "-d", host], base / "subdomain" / "amass.txt"))

        with concurrent.futures.ThreadPoolExecutor(max_workers=len(sub_jobs)) as pool:
            futs = [pool.submit(run_tool_proc, n, c, lp, timeout) for n, c, lp in sub_jobs]
            for f in concurrent.futures.as_completed(futs):
                runs.append(f.result())

        merged_subs = [host]
        for _, _, lp in sub_jobs:
            for ln in read_lines(lp):
                cand = ln.split()[-1].strip().lower().rstrip(".")
                if (cand == host or cand.endswith("." + host)) and " " not in cand and not cand.startswith("["):
                    merged_subs.append(cand)
        sub_cnt = write_lines(subs_file, merged_subs)
        print(f"  -> {sub_cnt} unique subdomains collected.")

        if cfg.get("dns") and sub_cnt > 0:
            dns_file.write_text("", encoding="utf-8")
            dns_res = run_tool_proc(
                "dnsx",
                ["dnsx", "-l", str(subs_file), "-silent", "-duc", "-t", str(conc), "-o", str(dns_file)],
                base / "dns" / "dnsx.log",
                timeout=timeout,
            )
            runs.append(dns_res)
            dns_cnt = len(read_lines(dns_file))
            if dns_cnt == 0:
                write_lines(dns_file, [host])
                dns_cnt = 1
            print(f"  -> {dns_cnt} live DNS hosts resolved.")
    else:
        write_lines(subs_file, [host])
        write_lines(dns_file, [host])

    # STAGE 2: Parallel HTTP Probing + Port Scan + Historical Archives
    print("[Stage 2/4] HTTP probing, port discovery & archive URLs (parallel)...")
    httpx_jsonl = base / "http" / "httpx.jsonl"
    http_live_file = base / "http" / "http_live.txt"
    ports_file = base / "ports" / "open_ports.txt"
    httpx_jsonl.write_text("", encoding="utf-8")
    if cfg.get("ports"):
        ports_file.write_text("", encoding="utf-8")

    stage2_futs = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        if cfg.get("http"):
            httpx_input = [raw_target] if (single_mode and "://" in raw_target) else read_lines(dns_file)
            httpx_in_file = base / "http" / "targets_in.txt"
            write_lines(httpx_in_file, httpx_input)
            stage2_futs.append(pool.submit(
                run_tool_proc,
                "httpx",
                [
                    "httpx", "-l", str(httpx_in_file), "-silent", "-duc", "-json",
                    "-sc", "-title", "-td", "-server", "-cdn", "-cl", "-ip",
                    "-timeout", "10", "-rl", str(rate), "-t", str(conc), "-o", str(httpx_jsonl),
                ],
                base / "http" / "httpx.log",
                timeout,
            ))

        if cfg.get("ports"):
            stage2_futs.append(pool.submit(
                run_tool_proc,
                "naabu",
                [
                    "naabu", "-l", str(dns_file), "-top-ports", "100",
                    "-silent", "-duc", "-rate", str(max(rate * 10, 200)), "-c", str(conc),
                    "-o", str(ports_file),
                ],
                base / "ports" / "naabu.log",
                timeout,
            ))

        if "gau" in cfg.get("archives", []) and not is_ip(host):
            stage2_futs.append(pool.submit(
                run_tool_proc,
                "gau",
                ["gau", "--threads", "4", "--subs", host],
                base / "urls" / "gau.txt",
                timeout,
            ))

        if "waybackurls" in cfg.get("archives", []) and not is_ip(host):
            stage2_futs.append(pool.submit(
                run_tool_proc,
                "waybackurls",
                ["waybackurls", host],
                base / "urls" / "waybackurls.txt",
                timeout,
            ))

        for f in concurrent.futures.as_completed(stage2_futs):
            runs.append(f.result())

    http_rows = parse_httpx_json(httpx_jsonl)
    live_urls = [r["url"] for r in http_rows if r.get("url")]
    if not live_urls and "://" in raw_target:
        live_urls = [raw_target]
    write_lines(http_live_file, live_urls)
    print(f"  -> {len(live_urls)} live HTTP hosts, {len(read_lines(ports_file))} open ports.")

    # STAGE 3: Parallel Active Crawling + Nuclei Vulnerability Scan
    print("[Stage 3/4] Active crawling & template scanning (parallel)...")
    stage3_futs = []
    katana_out = base / "urls" / "katana.txt"
    hakrawler_out = base / "urls" / "hakrawler.txt"
    nuclei_out = base / "vuln" / "nuclei.jsonl"

    if live_urls:
        # Cap crawl targets to top 25 live hosts for speed & token sanity
        crawl_targets_file = base / "urls" / "crawl_targets.txt"
        write_lines(crawl_targets_file, live_urls[:25])

        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            if "katana" in cfg.get("crawl", []):
                stage3_futs.append(pool.submit(
                    run_tool_proc,
                    "katana",
                    [
                        "katana", "-list", str(crawl_targets_file), "-d", "2",
                        "-silent", "-duc", "-jc", "-rl", str(rate), "-c", str(min(conc, 10)),
                        "-o", str(katana_out),
                    ],
                    base / "urls" / "katana.log",
                    timeout,
                ))

            if "hakrawler" in cfg.get("crawl", []):
                stage3_futs.append(pool.submit(
                    run_tool_proc,
                    "hakrawler",
                    ["hakrawler", "-d", "2", "-u", "-t", "5"],
                    hakrawler_out,
                    timeout,
                    "\n".join(live_urls[:15]) + "\n",
                ))

            if cfg.get("nuclei"):
                sev = cfg.get("nuclei_severity", "medium,high,critical")
                stage3_futs.append(pool.submit(
                    run_tool_proc,
                    "nuclei",
                    [
                        "nuclei", "-l", str(http_live_file), "-severity", sev,
                        "-silent", "-duc", "-jsonl", "-rl", str(rate), "-c", str(min(conc, 15)),
                        "-o", str(nuclei_out),
                    ],
                    base / "vuln" / "nuclei.log",
                    timeout,
                ))

            for f in concurrent.futures.as_completed(stage3_futs):
                runs.append(f.result())

    # STAGE 4: Merge, Classify & Compile Report
    print("[Stage 4/4] Merging URLs & compiling REPORT.md + REVIEW_QUEUE.md...")
    raw_urls = (
        read_lines(base / "urls" / "gau.txt")
        + read_lines(base / "urls" / "waybackurls.txt")
        + read_lines(katana_out)
        + read_lines(hakrawler_out)
    )
    classified = classify_urls(raw_urls)
    write_lines(base / "urls" / "all_urls.txt", classified["all"])
    write_lines(base / "urls" / "param_urls.txt", classified["params"])
    write_lines(base / "urls" / "js_urls.txt", classified["js"])
    write_lines(base / "urls" / "api_urls.txt", classified["api"])
    write_lines(base / "urls" / "interesting_urls.txt", classified["interesting"])

    total_dur = round(time.monotonic() - t_start, 2)
    (base / "run_meta.json").write_text(
        json.dumps({"target": raw_target, "mode": mode, "duration_s": total_dur, "runs": runs}, indent=2),
        encoding="utf-8",
    )
    summary = compile_report(base, raw_target, mode=mode, runs=runs)
    m = summary["metrics"]

    print(f"\n=== DONE in {total_dur}s ===")
    print(f"Summary : subs={m['subdomains']} | dns={m['dns_live']} | http={m['http_live']} | ports={m['open_ports']} | urls={m['urls_total']} (params={m['urls_with_params']}, api={m['urls_api']}, js={m['urls_js']}) | nuclei={m['nuclei_findings']}")
    print(f"Brief   : {base / 'CONTEXT_BRIEF.md'}")
    print(f"Report  : {base / 'REPORT.md'}")
    print(f"Queue   : {base / 'REVIEW_QUEUE.md'}")
    print(f"JSON    : {base / 'summary.json'}")
    if getattr(args, "auto_off", False):
        post_mode = getattr(args, "post_mode", "report") or "report"
        print(f"\n[AUTO-OFF] Switching active MCP/plugin profile -> '{post_mode}' to save tokens...")
        apply_mode(post_mode)
        print("[PRUNE] Tip: Jalankan '/compact' di chat agar percakapan lama diringkas, lalu lanjutkan dari CONTEXT_BRIEF.md.")
    return 0


def _backup_once(path: Path) -> None:
    bak = path.with_suffix(path.suffix + ".rt-backup")
    if path.is_file() and not bak.is_file():
        shutil.copy2(path, bak)


def _save_json(path: Path, data: dict[str, Any]) -> None:
    _backup_once(path)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def _print_mode_status() -> None:
    print("=== Selective Tool Loading Status ===")
    if MCP_CONFIG_FILE.is_file():
        mcp = load_json(MCP_CONFIG_FILE)
        servers = mcp.get("mcpServers", {})
        print("\n[MCP Servers] (" + str(MCP_CONFIG_FILE) + ")")
        active_cnt = 0
        for name, cfg in sorted(servers.items()):
            disabled = bool(cfg.get("disabled", False))
            if not disabled:
                active_cnt += 1
            st = "OFF" if disabled else "ON "
            print(f"  {name:<15} [{st}]")
        print(f"  Active MCP: {active_cnt}/{len(servers)}")
    else:
        print(f"[MCP] Config not found: {MCP_CONFIG_FILE}")

    if AGY_CONFIG_FILE.is_file():
        cfg = load_json(AGY_CONFIG_FILE)
        plugins = cfg.get("plugins", {})
        plugin_dirs = sorted(p.name for p in (GEMINI_CONFIG_DIR / "plugins").iterdir() if p.is_dir()) if (GEMINI_CONFIG_DIR / "plugins").is_dir() else []
        print("\n[Plugins] (" + str(AGY_CONFIG_FILE) + ")")
        for pname in sorted(set(plugin_dirs) | set(plugins.keys())):
            ent = plugins.get(pname)
            enabled = True if ent is None else bool(ent.get("enabled", True))
            st = "ON " if enabled else "OFF"
            print(f"  {pname:<15} [{st}]")


def apply_mode(mode_name: str) -> int:
    modes = load_json(MODES_FILE)["profiles"]
    if mode_name not in modes:
        print(f"Unknown mode '{mode_name}'. Available: {', '.join(modes.keys())}", file=sys.stderr)
        return 2
    spec = modes[mode_name]
    wanted_mcp = set(spec.get("mcp_enabled", []))

    if MCP_CONFIG_FILE.is_file():
        mcp = load_json(MCP_CONFIG_FILE)
        for sname, scfg in mcp.get("mcpServers", {}).items():
            scfg["disabled"] = sname not in wanted_mcp
        _save_json(MCP_CONFIG_FILE, mcp)

    if AGY_CONFIG_FILE.is_file():
        cfg = load_json(AGY_CONFIG_FILE)
        plugins = cfg.setdefault("plugins", {})
        for pname, enabled in spec.get("plugins", {}).items():
            plugins[pname] = {"enabled": bool(enabled)}
        _save_json(AGY_CONFIG_FILE, cfg)

    print(f"[MODE] Applied '{mode_name}': {spec['description']}")
    print(f"  MCP ON     : {', '.join(sorted(wanted_mcp)) or '(none)'}")
    pl_summary = ", ".join(f"{k}={'ON' if v else 'OFF'}" for k, v in spec.get("plugins", {}).items())
    print(f"  Plugins    : {pl_summary or '(unchanged)'}")
    print("  Note       : Perubahan MCP/plugin aktif penuh pada sesi baru atau setelah reload agy2.")
    return 0


def cmd_mode(args: argparse.Namespace) -> int:
    if args.profile == "status":
        _print_mode_status()
        modes = load_json(MODES_FILE)["profiles"]
        print("\n[Available Profiles]")
        for k, v in modes.items():
            print(f"  {k:<10} - {v['description']}")
        return 0
    return apply_mode(args.profile)


def cmd_mcp(args: argparse.Namespace) -> int:
    if args.subaction == "status":
        _print_mode_status()
        return 0
    if not MCP_CONFIG_FILE.is_file():
        print(f"MCP config not found: {MCP_CONFIG_FILE}", file=sys.stderr)
        return 1
    mcp = load_json(MCP_CONFIG_FILE)
    servers = mcp.get("mcpServers", {})
    disable = args.subaction == "off"
    targets = list(servers.keys()) if "all" in args.names else args.names
    changed = []
    for n in targets:
        if n not in servers:
            print(f"[WARN] MCP server '{n}' not found in mcp_config.json", file=sys.stderr)
            continue
        servers[n]["disabled"] = disable
        changed.append(n)
    _save_json(MCP_CONFIG_FILE, mcp)
    state = "OFF" if disable else "ON"
    print(f"[MCP] Set {state}: {', '.join(changed) or '(none)'}")
    return 0


def cmd_plugin(args: argparse.Namespace) -> int:
    if args.subaction == "status":
        _print_mode_status()
        return 0
    if not AGY_CONFIG_FILE.is_file():
        print(f"Config not found: {AGY_CONFIG_FILE}", file=sys.stderr)
        return 1
    cfg = load_json(AGY_CONFIG_FILE)
    plugins = cfg.setdefault("plugins", {})
    enable = args.subaction == "on"
    for n in args.names:
        plugins[n] = {"enabled": enable}
    _save_json(AGY_CONFIG_FILE, cfg)
    print(f"[PLUGIN] Set {'ON' if enable else 'OFF'}: {', '.join(args.names)}")
    return 0


def cmd_prune(args: argparse.Namespace) -> int:
    slug = sanitize_target_name(args.target)
    base = REPORTS_ROOT / slug
    if not base.is_dir():
        print(f"Workspace not found: {base}", file=sys.stderr)
        return 1
    compile_report(base, args.target, mode="pruned")
    brief_path = base / "CONTEXT_BRIEF.md"
    print(brief_path.read_text(encoding="utf-8"))
    print("[PRUNE] Gunakan '/compact' di chat untuk meringkas riwayat lama, lalu lanjutkan dari CONTEXT_BRIEF.md.")
    return 0


def cmd_finish(args: argparse.Namespace) -> int:
    slug = sanitize_target_name(args.target)
    base = REPORTS_ROOT / slug
    if not base.is_dir():
        print(f"Workspace not found: {base}", file=sys.stderr)
        return 1
    compile_report(base, args.target, mode="finished")
    apply_mode(args.post_mode)
    brief_path = base / "CONTEXT_BRIEF.md"
    print(f"\n=== FINISH: {args.target} ===")
    print(f"Brief  : {brief_path}")
    print(f"Report : {base / 'REPORT.md'}")
    print(f"Queue  : {base / 'REVIEW_QUEUE.md'}")
    print("[NEXT] Ketik '/compact' di chat untuk context pruning, lalu eksekusi 1-per-1 dari REVIEW_QUEUE.md.")
    return 0


def cmd_report(args: argparse.Namespace) -> int:
    slug = sanitize_target_name(args.target)
    base = REPORTS_ROOT / slug
    if not base.is_dir():
        print(f"Workspace not found: {base}", file=sys.stderr)
        return 1
    summary = compile_report(base, args.target, mode="recompiled")
    m = summary["metrics"]
    print(f"[OK] Report rebuilt -> {base / 'REPORT.md'}")
    print(f"Metrics: subs={m['subdomains']}, http={m['http_live']}, ports={m['open_ports']}, urls={m['urls_total']}, nuclei={m['nuclei_findings']}")
    return 0


def cmd_status(args: argparse.Namespace) -> int:
    if not REPORTS_ROOT.is_dir():
        print("No reports directory yet.")
        return 0
    if args.target:
        slug = sanitize_target_name(args.target)
        sfile = REPORTS_ROOT / slug / "summary.json"
        if not sfile.is_file():
            print(f"No summary.json for '{slug}' in {REPORTS_ROOT / slug}")
            return 1
        print(sfile.read_text(encoding="utf-8"))
        return 0

    print(f"=== Workspaces in {REPORTS_ROOT} ===")
    for d in sorted(REPORTS_ROOT.iterdir()):
        if not d.is_dir():
            continue
        sfile = d / "summary.json"
        if sfile.is_file():
            try:
                s = load_json(sfile)
                m = s.get("metrics", {})
                print(f"  {d.name:<28} mode={s.get('mode','-'):<8} http={m.get('http_live',0):<4} urls={m.get('urls_total',0):<6} nuclei={m.get('nuclei_findings',0)}")
            except Exception:
                print(f"  {d.name:<28} (unreadable summary.json)")
        else:
            print(f"  {d.name:<28} (no summary.json)")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="rt", description="AGY2 Unified Security Toolkit Hub & Parallel Recon Runner")
    sub = p.add_subparsers(dest="action", required=True)

    sub.add_parser("doctor", help="Verify all tools, shims, junctions, templates, and MCP registry")
    sub.add_parser("sync", help="Generate/refresh hub bin/*.cmd shims for all installed tools")

    pl = sub.add_parser("list", help="List all registered tools and MCP servers")
    pl.add_argument("--category", "-c", help="Filter by category (recon, urls, fuzz, vuln, auth, proxy, etc.)")

    pr = sub.add_parser("recon", help="Run parallel multi-tool recon pipeline and compile REPORT.md")
    pr.add_argument("target", help="Domain, URL, or IP address")
    pr.add_argument("--mode", "-m", default="fast", choices=["fast", "single", "web", "full"], help="Pipeline profile (default: fast)")
    pr.add_argument("--timeout", type=int, help="Override per-tool timeout in seconds")
    pr.add_argument("--rate", type=int, help="Override rate limit (req/s)")
    pr.add_argument("--force-subdomains", action="store_true", help="Force subdomain enum even if target is a URL")
    pr.add_argument("--auto-off", action="store_true", help="Automatically disable heavy recon MCPs & plugins after recon finishes")
    pr.add_argument("--post-mode", default="report", help="Target mode for --auto-off (default: report; or minimal/coding)")

    pm = sub.add_parser("mode", help="Selective tool loading: switch MCP + plugin preset (status|minimal|coding|recon|web|cve|report|all-sec|roblox)")
    pm.add_argument("profile", nargs="?", default="status", help="Profile name or 'status'")

    pmcp = sub.add_parser("mcp", help="Enable/disable individual MCP servers (status|on|off)")
    pmcp.add_argument("subaction", choices=["status", "on", "off"])
    pmcp.add_argument("names", nargs="*", help="MCP server names or 'all'")

    ppl = sub.add_parser("plugin", help="Enable/disable AGY2 plugins (status|on|off)")
    ppl.add_argument("subaction", choices=["status", "on", "off"])
    ppl.add_argument("names", nargs="*", help="Plugin directory names (e.g. threatswarm, superpowers)")

    ppr = sub.add_parser("prune", help="Generate & print ultra-compact CONTEXT_BRIEF.md (<500 tokens) for context pruning")
    ppr.add_argument("target", help="Target workspace name")

    pfin = sub.add_parser("finish", help="Post-recon teardown: build brief/report + turn off heavy recon MCPs + /compact prompt")
    pfin.add_argument("target", help="Target workspace name")
    pfin.add_argument("--post-mode", default="report", choices=["report", "minimal", "coding"], help="Profile after recon finishes (default: report)")

    pe = sub.add_parser("exec", help="Run a single tool with logging and compact preview")
    pe.add_argument("target", help="Target workspace name")
    pe.add_argument("phase", help="Phase subdirectory (subdomain, http, fuzz, vuln, etc.)")
    pe.add_argument("--timeout", type=int, default=300, help="Timeout in seconds")
    pe.add_argument("--preview", type=int, default=20, help="Max preview lines printed to stdout")
    pe.add_argument("command", nargs=argparse.REMAINDER, help="Command after --")

    pb = sub.add_parser("batch", help="Run multiple custom commands in parallel in one call")
    pb.add_argument("target", help="Target workspace name")
    pb.add_argument("--job", action="append", help="Job spec: 'phase:tool arg1 arg2' (repeatable)")
    pb.add_argument("--file", help="Path to JSON job list")
    pb.add_argument("--workers", type=int, default=4, help="Max concurrent jobs")
    pb.add_argument("--timeout", type=int, default=240, help="Default timeout per job (seconds)")

    prep = sub.add_parser("report", help="Recompile REPORT.md & REVIEW_QUEUE.md from existing workspace files")
    prep.add_argument("target", help="Target workspace name")

    ps = sub.add_parser("status", help="List target workspaces or show summary.json for one target")
    ps.add_argument("target", nargs="?", help="Optional target workspace name")
    return p


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    dispatch = {
        "doctor": cmd_doctor,
        "sync": cmd_sync,
        "list": cmd_list,
        "recon": cmd_recon,
        "exec": cmd_exec,
        "batch": cmd_batch,
        "report": cmd_report,
        "status": cmd_status,
        "mode": cmd_mode,
        "mcp": cmd_mcp,
        "plugin": cmd_plugin,
        "prune": cmd_prune,
        "finish": cmd_finish,
    }
    return dispatch[args.action](args)


if __name__ == "__main__":
    sys.exit(main())

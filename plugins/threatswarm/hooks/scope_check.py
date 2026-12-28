import json, ipaddress, os, re, sys
SCOPE_ENV = "THREATSWARM_SCOPE_FILE"
DEFAULT_SCOPE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scope.txt")

def load_scope(path):
    entries = []
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                try:
                    entries.append(("network", ipaddress.ip_network(line, strict=False)))
                    continue
                except ValueError:
                    pass
                try:
                    addr = ipaddress.ip_address(line)
                    entries.append(("network", ipaddress.ip_network(f"{addr}/32", strict=False)))
                    continue
                except ValueError:
                    pass
                entries.append(("domain", line.lower()))
    except FileNotFoundError:
        print(f"[scope] WARNING: scope file not found at {path}", file=sys.stderr)
    return entries

IP_RE = r"\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b"
HOST_RE = r"(?<![a-zA-Z0-9\-\._])(?!-)[a-zA-Z0-9](?:[a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}(?![a-zA-Z0-9\-\._])"

FALSE_POSITIVES = [r"\.(log|txt|py|sh|md|json|yaml|yml|conf|rule|xml|cfg|ini|toml|rb|go|c|cpp|h|so|dll|exe|bin|pcap|cap|zip|gz|tar|bak|old|orig|swp)$", r"^\d+\.\d+$"]

NETWORK_TOOLS = [
    r"\bnmap\b", r"\bnuclei\b", r"\bhttpx\b", r"\bferoxbuster\b", r"\bffuf\b", r"\bgobuster\b",
    r"\bnikto\b", r"\bsqlmap\b", r"\bhydra\b", r"\bmedusa\b", r"\bcrackmapexec\b", r"\bcme\b",
    r"\bsmbclient\b", r"\brpcclient\b", r"\benum4linux\b", r"\bsubfinder\b", r"\bamass\b",
    r"\btheHarvester\b", r"\bshodan\b", r"\bresponder\b", r"\bbettercap\b", r"\barpspoof\b",
    r"\bntlmrelayx\b", r"\bbloodhound\b", r"\bcertipy\b", r"\bevil-winrm\b", r"\bwmiexec\b",
    r"\bpsexec\b", r"\bsmbexec\b", r"\bssh\b", r"\bsftp\b", r"\bftp\b", r"\btelnet\b",
    r"\bnetcat\b", r"\bncat\b", r"\bnc\b", r"\bcurl\b", r"\bwget\b", r"\bmsfconsole\b",
    r"\bmsfvenom\b", r"\bsliver\b", r"\bairodump-ng\b", r"\baireplay-ng\b", r"\breaver\b",
    r"\bhostapd\b", r"\btcpdump\b", r"\btshark\b", r"\bwireshark\b", r"\bfrida\b", r"\badb\b",
    r"\bmosquitto\b", r"\bimpacket-\w+", r"\bkerbrute\b", r"\bldapsearch\b",
    r"\bldapdomaindump\b", r"\brpcscan\b", r"\bsmbmap\b", r"\bnetexec\b", r"\bdalfox\b",
    r"\barjun\b", r"\bgrpcurl\b", r"\bkatana\b", r"\bnaabu\b", r"\bdnsx\b", r"\bwhatweb\b",
    r"\btestssl\.sh\b", r"\bsslscan\b",
]

def extract_targets(command):
    ips = re.findall(IP_RE, command)
    hosts = re.findall(HOST_RE, command)
    filtered = []
    for h in hosts:
        h = h.strip()
        if not h:
            continue
        if any(re.search(p, h, re.IGNORECASE) for p in FALSE_POSITIVES):
            continue
        filtered.append(h)
    return ips, filtered

def is_localhost(target):
    if target in {"localhost", "127.0.0.1", "::1", "0.0.0.0", "127.0.0.0", "127.255.255.255"}:
        return True
    try:
        addr = ipaddress.ip_address(target)
        return addr.is_loopback or addr == ipaddress.ip_address("0.0.0.0")
    except ValueError:
        return target.lower() in {"localhost", "localhost.localdomain"}

def in_scope(target, entries):
    if is_localhost(target):
        return True
    try:
        ip = ipaddress.ip_address(target)
        return any(kind == "network" and ip in net for kind, net in entries)
    except ValueError:
        pass
    tgt = target.lower().rstrip(".")
    return any(kind == "domain" and (tgt == e or tgt.endswith("." + e)) for kind, e in entries)

def looks_network(command):
    low = command.lower()
    return any(re.search(pat, low) for pat in NETWORK_TOOLS)

def main():
    try:
        raw = sys.stdin.read()
        data = json.loads(raw) if raw.strip() else {}
    except (json.JSONDecodeError, ValueError):
        return
    tool = data.get("toolCall") or {}
    name = tool.get("name") or data.get("tool_name") or ""
    if name.lower() not in {"run_command", "runcommand", "bash", "shell"}:
        return
    args = tool.get("args") or {}
    command = args.get("CommandLine") or args.get("command") or ""
    if not command or not looks_network(command):
        return
    scope_path = os.environ.get(SCOPE_ENV) or DEFAULT_SCOPE
    entries = load_scope(scope_path)
    if not entries:
        print(json.dumps({"decision": "ask", "reason": f"No scope entries loaded from {scope_path}."}))
        return
    ips, hosts = extract_targets(command)
    violations = [t for t in ips + hosts if not in_scope(t, entries)]
    if not violations:
        return
    print(json.dumps({"decision": "deny", "reason": "SCOPE VIOLATION BLOCKED\nTarget(s) not in scope: " + ", ".join(violations) + "\nCommand: " + command[:200]}))

if __name__ == "__main__":
    main()

<div align="center">

# ⚡ VORQEN-CLI (`agy2`)

**Ekosistem Agentic AI CLI, Multi-Model Reverse Proxy, Ultra-Fast Rust Memory Engine, Custom Skills, Plugins & Unified Security Toolkit Hub**

[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20(PowerShell)-0078D6?style=for-the-badge&logo=windows)](https://github.com/itscasaa/VORQEN-CLI)
[![Core](https://img.shields.io/badge/Core-TypeScript%20%2B%20Rust-F74C00?style=for-the-badge&logo=rust)](./core)
[![Skills & Plugins](https://img.shields.io/badge/Skills%20%26%20Plugins-45%2B%20Modules-10B981?style=for-the-badge)](./skills)
[![Security Hub](https://img.shields.io/badge/RedTeam%20Hub-38%20Tools%20%2B%205%20MCP-EF4444?style=for-the-badge)](./redteam)

</div>

---

## 📖 Tentang VORQEN-CLI

**VORQEN-CLI** adalah repositori *backup* penuh, modular, dan siap pakai (*turnkey*) untuk seluruh ekosistem **`agy2`** — lingkungan asisten AI berbasis terminal yang dikustomisasi secara mendalam untuk **Full-Stack Software Engineering**, **UI/UX Frontend Anti-Slop**, **Cybersecurity / Authorized Penetration Testing**, dan **Motion Design Automation**.

Seluruh komponen di dalam repositori ini telah disusun agar **100% portabel** (bebas *hardcoded path* pengguna) dan **aman** (seluruh *API key*, *token*, serta kredensial pribadi telah disanitasi ke dalam file `*.template.json`).

---

## ✨ Fitur Utama

- 🧠 **Custom Multi-Model CLI & Proxy (`core/free-antigravity-cli`)**  
  Mendukung model bawaan Antigravity berdampingan dengan model kustom (*OpenAI-compatible, Anthropic, OpenRouter, DeepSeek, Qwen, Ollama, Google AI Studio*) lengkap dengan *Custom Model Wizard*, *Fast Context Optimizer*, *Stream/Network Resilience*, serta injeksi memori percakapan otomatis.
- 🦀 **Ultra-Fast Conversation Recall (`core/agy2-recall`)**  
  *Engine* native berbasis **Rust** (`agy2-recall.exe`) yang memindai puluhan megabyte riwayat `transcript.jsonl` hanya dalam hitungan milidetik untuk menyambung konteks sesi lama secara instan.
- 🛡️ **Unified Security Toolkit Hub (`redteam` / CLI `rt`)**  
  Orkestrator paralel hemat token (`rt.py`) yang mengelola **38 tool keamanan lokal** + *Selective MCP/Plugin Mode Switching* (`rt mode recon|web|cve|report|coding|minimal`) sehingga konsumsi *context window* tetap super irit.
- 🧩 **45+ Custom Skills & 2 Bundled Plugins (`threatswarm` & `superpowers`)**  
  Mulai dari desain antarmuka modern (*Impeccable*, *Design-Taste-Frontend*), optimasi algoritma $O(n^2) \rightarrow O(n)$ (*Complexity Optimizer*), hingga puluhan modul spesialis Red Team, Blue Team, OSINT, Active Directory, Cloud, DFIR, dan pelaporan CVSS 3.1.
- 🔌 **5+ Custom MCP Servers & Lazy Schemas (`mcp/`)**  
  Integrasi langsung dengan **Cybermes**, **BugBountyMCP** (dengan *custom patch*), **Camofox** (browser anti-deteksi), **CVE-MCP** (EPSS/KEV/NVD), dan **AbsentMotion MCP** (90+ tool otomasi motion video).
- 🚀 **1-Click Bootstrap & Restore (`install.ps1`)**  
  Pulihkan seluruh *core engine*, *skills*, *plugins*, *rules*, *hooks*, *shims*, dan repositori *toolchain* di perangkat Windows baru hanya dengan satu perintah PowerShell.

---

## 🗂️ Arsitektur Direktori

```text
VORQEN-CLI/
├── install.ps1                        # Script instalasi, auto-heal & restore otomatis seluruh ekosistem AGY2
├── update.ps1                         # Script 1-klik tarik update terbaru dari GitHub + jalankan installer
├── core/
│   ├── free-antigravity-cli/          # Engine utama AGY2 (TypeScript CLI + Local Reverse Proxy)
│   └── agy2-recall/                   # Engine Rust pencarian & recall konteks percakapan (+ binary .exe)
├── bin/
│   ├── agy2 / agy2.cmd / agy2-yolo.cmd# Launcher utama AGY2 (terisolasi di ~/.gemini/antigravity-ag2)
│   ├── rt.cmd                         # Shortcut CLI Unified Security Hub
│   ├── shims/                         # Wrapper .cmd/.bat untuk tool lokal (jwt_tool, sstimap, zap, dll.)
│   └── powershell-profile.ps1         # Snippet integrasi $PROFILE PowerShell
├── config/
│   ├── GEMINI.md & AGENTS.md          # Aturan global workspace & pedoman eksekusi agen
│   ├── config.template.json           # Konfigurasi plugin & kebijakan auto-execution
│   ├── settings.template.json         # Pengaturan runtime AGY2
│   ├── keybindings.json               # Pintasan keyboard terminal kustom
│   ├── mcp_config.template.json       # Template konfigurasi MCP Server (tersanitasi)
│   ├── models.template.json           # Template daftar endpoint model AI kustom (tersanitasi)
│   └── hooks/                         # Lifecycle hooks & realtime_process_logger.py
├── skills/
│   ├── global/                        # Global skills (~/.gemini/config/skills)
│   └── workspace/                     # Workspace skills (~/.agents/skills)
├── rules/                             # Aturan modifikasi kode, efisiensi token, & Fox manifest
├── plugins/
│   ├── threatswarm/                   # Bundle 27+ skill spesialis Red Team, Blue Team, & Pentest
│   └── superpowers/                   # Bundle engineering workflow (TDD, Debugging, Code Review)
├── redteam/                           # AGY2 Unified Security Toolkit Hub (rt.py, registry.json, 38 shims)
├── mcp/
│   ├── schemas/                       # Schema lazy-loading MCP hemat token
│   ├── servers/                       # Source code AbsentMotion, BugBountyMCP, Camofox, CVE-MCP, dll.
│   └── mcp-manifest.json              # Manifest instalasi & dependensi MCP Server
└── tools/
    ├── tools-manifest.json            # Daftar repo Git upstream, Go tools, & Python tools
    ├── patches/                       # Custom git patches (WAFFEN & BugBountyMCP)
    └── restore-tools.ps1              # Otomasi clone toolchain & penerapan patch
```

---

## 🧩 Daftar Modul, Skills & Plugins

### 1. Custom Global & Workspace Skills (`skills/`)

| Skill | Kategori | Fungsi Utama |
| :--- | :--- | :--- |
| `conversation-recall` | Memory | Pencarian instan & pemulihan konteks percakapan lama via `agy2-recall` (Rust) |
| `pentest-toolkit` | Security | Registry resmi 24 fase recon/fuzz/scan/exploit + routing tool tanpa halusinasi |
| `camofox-browser` | Automation | Otomasi browser anti-deteksi (47 MCP tools untuk SPA, sesi login, & ekstraksi) |
| `impeccable` | Frontend / UI | Sistem desain, audit tipografi, hirarki visual, motion, dan pemolesan UI berkelas |
| `design-taste-frontend` | Frontend / UI | Anti-slop UI engineering untuk landing page, dashboard, & portofolio modern |
| `taste-skill` | Frontend / UI | Kurasi estetika desain antarmuka modern & pre-flight quality check |
| `complexity-optimizer` | Performance | Deteksi & perbaikan bottleneck performa ($O(n^2)$, N+1 query, sequential await) |
| `anti-ai-writer` | Writing | Penulisan natural & parafrase bersih bebas pola kaku detektor AI |
| `coursera-auto-solver` | E-Learning | Pipeline pembaca silabus & otomasi asesmen berbasis Chrome DevTools Protocol |
| `find-skills` | Ecosystem | Penemuan & instalasi skill agen baru secara modular |

### 2. Bundled Plugins (`plugins/`)

- **`threatswarm`** *(Offensive & Defensive Security Suite)*:  
  `recon` • `osint` • `web-attacker` • `api-attacker` • `active-directory` • `ad-attacks` • `cloud-attacker` • `container-attacker` • `mobile-attacker` • `iot-attacker` • `wireless-attacker` • `network-ops` • `crypto-attacker` • `password-attacks` • `exploit` • `exploit-db` • `post-ex` • `c2-operator` • `evasion` • `reverse-engineer` • `malware-analyst` • `vuln-researcher` • `social-engineer` • `blue-team` • `threat-hunter` • `dfir` • `log-analyst` • `compliance-scanner` • `mitre-attack` • `wordlists` • `report-writer` • `report-templates`
- **`superpowers`** *(Software Engineering Discipline)*:  
  *Brainstorming, Test-Driven Development (TDD), Systematic Debugging, Subagent-Driven Execution, Git Worktree Workflow, & Verification Before Completion.*

### 3. MCP Servers (`mcp/`)

| MCP Server | Runtime | Kapabilitas |
| :--- | :--- | :--- |
| **`cybermes`** | Node.js | Validasi scope target, subdomain discovery, HTTP probe, Nuclei scan, secret scan, & laporan PDF |
| **`bugbounty`** | Python | `ultimate_recon`, `smart_vuln_scan`, `smart_fuzzer`, `web_app_attack`, `p1_chain_advisor` |
| **`camofox`** | Node.js | Browser stealth automation, snapshot DOM, form filler, multi-profile session, & ekstraksi resource |
| **`cve-mcp`** | Python | Lookup CVE, skor EPSS, CISA KEV, PoC checker, Shodan/AbuseIPDB/VirusTotal intel, & SBOM scan |
| **`absentmotion`** | Node.js | Pembuatan & pengeditan proyek motion graphics/video, layer, keyframe, efek, TTS, & render frame |

---

## 🚀 Panduan Instalasi & Restore

### Prasyarat
- **Windows 10 / 11** dengan **PowerShell 5.1+**
- **Node.js 20+** & `npm` (untuk *core CLI* dan MCP berbasis Node)
- **Python 3.11+** (untuk `rt` orchestrator, hooks, dan MCP berbasis Python)
- **Git** *(opsional: **Go 1.22+** & **Rust/Cargo** bila ingin kompilasi ulang dari source)*
- Binary dasar Antigravity CLI terpasang di `%LOCALAPPDATA%\agy\bin\agy.exe`

### Langkah Cepat (1-Klik Restore)

```powershell
# 1. Clone repositori VORQEN-CLI
git clone https://github.com/itscasaa/VORQEN-CLI.git
cd VORQEN-CLI

# 2. Pulihkan seluruh core engine, skills, plugins, rules, hooks, MCP, & PowerShell shortcuts
powershell -ExecutionPolicy Bypass -File .\install.ps1 -UpdateProfile

# 3. (Opsional) Sekalian clone seluruh 7 repo pentest (.agents/tools) + terapkan custom patch
powershell -ExecutionPolicy Bypass -File .\install.ps1 -WithTools -UpdateProfile

# 4. (Opsional) Sekalian install seluruh binary Go (ProjectDiscovery, ffuf, dalfox, dll.) & Python tools
powershell -ExecutionPolicy Bypass -File .\install.ps1 -WithGoAndPythonTools -UpdateProfile

# 5. PENTING: Tutup & buka ulang jendela PowerShell (atau jalankan `. $PROFILE`), lalu mulai:
agy2
```

### 🔄 Cara Update & Perbaikan di PC Teman / Perangkat Lain

Bila Anda atau teman Anda sudah pernah melakukan `git clone` sebelumnya dan ingin mengambil pembaruan terbaru (atau memperbaiki error instalasi awal):

#### Opsi A — Update Otomatis 1-Klik *(Direkomendasikan)*
```powershell
cd VORQEN-CLI
git pull origin main
powershell -ExecutionPolicy Bypass -File .\update.ps1
```

#### Opsi B — Update + Reset Bersih Konfigurasi (*Jika `agy2` Sebelumnya Error*)
Gunakan flag `-ForceResetConfigs` bila file konfigurasi awal sempat rusak/error agar dibuat ulang secara bersih (UTF-8 tanpa BOM):
```powershell
cd VORQEN-CLI
git pull origin main
powershell -ExecutionPolicy Bypass -File .\install.ps1 -ForceResetConfigs -WithTools -UpdateProfile
```
> Setelah muncul tulisan **`[SELESAI]`**, **tutup jendela PowerShell lama lalu buka jendela PowerShell baru**, kemudian jalankan `agy2` atau `agy2-yolo`.

#### 🛠️ Troubleshooting Umum di PC Baru

| Gejala / Pesan Error | Penyebab | Solusi Cepat |
| :--- | :--- | :--- |
| `'agy2' is not recognized...` | Sesi terminal lama belum memuat `PATH` baru | Tutup & buka ulang PowerShell, atau jalankan `. $PROFILE` |
| `Binary resmi 'agy.exe' belum ditemukan` | Antigravity CLI resmi belum terpasang di PC tersebut | Instal **Antigravity CLI (`agy`)** resmi dari [antigravity.google](https://antigravity.google), lalu jalankan `agy2` lagi |
| Error `401 / Invalid API Key` pada Custom Model | Placeholder `<YOUR_API_KEY>` belum diganti | Jalankan `agy2 custom-models add` untuk memasukkan API key Anda, atau pilih model bawaan Gemini lewat `/model` |
| Ingin fokus *coding* tanpa menyalakan MCP Pentest | Semua MCP keamanan aktif secara default | Jalankan `rt mode coding` atau `rt mode minimal` di terminal |

### Mengisi API Key Setelah Restore

Setelah menjalankan `install.ps1`, lengkapi kredensial pribadi Anda pada dua file lokal berikut *(file ini diabaikan oleh `.gitignore` sehingga tidak akan pernah bocor ke Git)*:
1. **`~/.gemini/config/mcp_config.json`** — Isi placeholder `<YOUR_VIRUSTOTAL_API_KEY>`, `<YOUR_SHODAN_API_KEY>`, `<YOUR_NVD_API_KEY>`, `<YOUR_ABUSEIPDB_KEY>`, dan `<YOUR_GITHUB_TOKEN>`.
2. **`~/.free-antigravity/models.json`** *(atau jalankan `agy2 custom-models add`)* — Isi `<YOUR_API_KEY>` pada provider model kustom yang Anda gunakan.

---

## 💻 Penggunaan Sehari-hari

### Menjalankan VORQEN-CLI (`agy2`)
```powershell
agy2                    # Jalankan sesi interaktif standar (terisolasi dari agy utama)
agy2-yolo               # Jalankan sesi dengan auto-approve (--dangerously-skip-permissions)
agy2 custom-models list # Lihat daftar model AI kustom yang terdaftar
agy2 custom-models add  # Tambah / perbarui API key model kustom lewat wizard interaktif
```

### Mencari Riwayat Percakapan (`agy2-recall`)
```powershell
agy2-recall list                        # Tampilkan daftar percakapan terbaru
agy2-recall search "konfigurasi mcp"    # Cari topik di seluruh riwayat chat dalam hitungan milidetik
agy2-recall show <conversation-id>      # Tampilkan detail prompt & jawaban sesi tertentu
```

### Mengelola Unified Security Hub & Hemat Token (`rt`)
```powershell
rt doctor                               # Cek kesehatan seluruh 38 tool keamanan, shim, & template
rt mode status                          # Cek MCP server & plugin mana yang sedang ON / OFF
rt mode coding                          # Matikan semua MCP cyber saat fokus ngoding (super hemat token!)
rt mode recon                           # Aktifkan hanya cybermes + bugbounty + threatswarm
rt mode web                             # Aktifkan hanya cybermes + camofox + threatswarm
rt mode cve                             # Aktifkan hanya cve-mcp + threatswarm

# Eksekusi recon paralel (hanya pada target yang memiliki izin resmi / authorized scope!)
rt recon example.com --mode web --auto-off
rt prune example.com                    # Hasilkan CONTEXT_BRIEF.md (<500 token) yang siap dibaca agen
```

---

## 🔒 Keamanan & Etika Penggunaan

1. **Perlindungan Kredensial**: Seluruh file konfigurasi di dalam `config/` telah melalui proses sanitasi otomatis. Jangan pernah menyimpan API key asli di dalam `*.template.json`.
2. **Penggunaan Beretika (*Authorized Testing Only*)**: Seluruh modul keamanan di dalam `redteam/`, `plugins/threatswarm/`, `mcp/`, dan `tools/` disediakan **khusus untuk pengujian keamanan yang sah (*authorized penetration testing*), program Bug Bounty resmi, riset CTF, dan penguatan pertahanan (*Blue Team hardening*)**. Pengguna bertanggung jawab penuh atas kepatuhan terhadap hukum dan ruang lingkup (*scope*) pengujian.

---

<div align="center">

Dikembangkan & dipelihara oleh **[@itscasaa](https://github.com/itscasaa)** • Powered by **VORQEN-CLI (`agy2`)**

</div>

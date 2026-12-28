# AGY2 Unified Security Toolkit Hub (`redteam`)

Semua tool keamanan lokal, repo, wordlist, template, dan output report kini terpusat di satu direktori:
`~\.gemini\antigravity-ag2\redteam`

## Struktur Folder

- `rt.py` / `rt.cmd` — CLI utama & orchestrator paralel (hemat token: 1 perintah untuk banyak tool sekaligus).
- `bin/` — Shim `.cmd` untuk seluruh 38 tool lokal (terdaftar di User PATH, termasuk `rt.cmd` di `%USERPROFILE%\.local\bin`).
- `tools/` — NTFS Directory Junction ke seluruh repo & aset (`APIClient`, `burp-ai-agent`, `jwt_tool`, `NetExec`, `PayloadsAllTheThings`, `SSTImap`, `WAFFEN`, `metasploit-framework`, `reconftw`, `zap`, `Cybermes`, `wordlists`, `nuclei-templates`, `go-bin`, `pentest-toolkit`). Tidak menggandakan ukuran disk dan tidak memutus PATH lama.
- `profiles/pipelines.json` — Preset profil paralel (`fast`, `single`, `web`, `full`).
- `registry.json` — Daftar tunggal seluruh tool lokal + MCP server.
- `reports/` — Junction ke `~\reports` untuk seluruh hasil scan & laporan.

## Perintah Utama (`rt`)

```powershell
rt doctor                           # Cek kesehatan 38 tool, shim, junction, template, wordlist
rt list                             # Daftar semua tool per kategori (+ -c recon / vuln / fuzz / ...)
rt sync                             # Regenerasi shim di redteam\bin bila ada tool baru diinstall

# 1 perintah = seluruh recon jalan paralel + otomatis matikan MCP berat + susun REPORT.md & CONTEXT_BRIEF.md
rt recon example.com --auto-off     # Mode fast + auto-off MCP recon berat setelah selesai
rt recon example.com --mode web --auto-off
rt recon example.com --mode full --auto-off
rt recon https://app.example.com --mode single --auto-off

# Selective Tool Loading (MCP Servers + Plugins)
rt mode status                      # Lihat MCP & plugin mana yang ON/OFF
rt mode recon                       # ON: cybermes, bugbounty, threatswarm (lainnya OFF)
rt mode web                         # ON: cybermes, camofox, threatswarm
rt mode cve                         # ON: cve-mcp, threatswarm
rt mode report                      # ON: cybermes saja (hemat token saat susun laporan)
rt mode coding                      # Semua cyber MCP & threatswarm OFF, superpowers ON
rt mode minimal                     # Semua MCP & plugin berat OFF (paling irit token)
rt mcp on cybermes                  # Nyalakan MCP tertentu saja
rt mcp off bugbounty camofox        # Matikan MCP tertentu saja
rt plugin off threatswarm           # Matikan/nyalakan plugin tertentu

# Context Pruning & Teardown Pasca-Recon
rt prune example.com                # Buat/cetak CONTEXT_BRIEF.md (<500 token) untuk post-/compact
rt finish example.com               # Recompile report + buat brief + matikan MCP recon berat

# Jalankan beberapa tool kustom sekaligus secara paralel dalam 1 panggilan
rt batch example.com --job "http:httpx -u https://example.com -sc -title" --job "dns:dnsx -d example.com -silent"

# Jalankan 1 tool spesifik dengan log otomatis & preview ringkas (hemat token)
rt exec example.com vuln -- nuclei -u https://example.com -severity medium,high,critical -silent

# Cek status workspace / recompile laporan
rt status
rt report example.com
```

## Alur Kerja Hemat Token (Untuk AI Agent)

1. Validasi scope terlebih dahulu (`cybermes_validate_scope` atau konfirmasi user).
2. Jalankan **1 perintah** `rt recon <target> --mode <fast|single|web|full>` (semua tool berjalan paralel di latar belakang).
3. Baca **hanya** `reports/<target>/REPORT.md` dan `reports/<target>/REVIEW_QUEUE.md` (jangan dump log mentah ribuan baris).
4. Lakukan verifikasi/pendalaman 1-per-1 pada target prioritas menggunakan `rt exec` atau `rt batch`.

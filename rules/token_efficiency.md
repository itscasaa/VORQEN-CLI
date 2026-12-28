# Token Efficiency: Parallel Recon, Selective Tool Loading & Context Pruning

1. **Batch-First Recon**: Jangan jalankan tool recon satu per satu di banyak turn. Jalankan 1 perintah paralel `rt recon <target> --mode <fast|single|web|full> --auto-off` (atau `rt batch`), lalu baca `CONTEXT_BRIEF.md` / `REPORT.md` saja — jangan dump log mentah ke chat.
2. **Selective Tool Loading**: Hanya aktifkan MCP server & plugin yang dibutuhkan untuk fase berjalan lewat `rt mode <minimal|coding|recon|web|cve|report|all-sec|roblox>` (atau `rt mcp on/off`).
3. **Auto-Off Setelah Recon**: Begitu recon selesai, pastikan tool/MCP recon berat dimatikan (`--auto-off` atau `rt finish <target>`) agar tidak membebani context & proses background di fase berikutnya.
4. **Context Pruning**: Setelah fase besar selesai (mis. selesai Recon -> lanjut Verifikasi/Report), jalankan `rt prune <target>` untuk memperbarui `CONTEXT_BRIEF.md` (<500 token) dan sarankan user memakai `/compact` untuk meringkas percakapan lama.

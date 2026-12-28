---
name: conversation-recall
description: Mencari dan memuat ulang konteks percakapan sebelumnya dengan sangat cepat menggunakan binary Rust `agy2-recall`. Gunakan setiap kali user meminta melanjutkan percakapan sebelumnya, menanyakan apa yang dibahas di sesi/chat sebelumnya, atau mencari topik/setup dari riwayat percakapan lama.
---

# Conversation Recall (`agy2-recall` — Rust Engine)

Binary native Rust `agy2-recall` sudah terpasang di `PATH` (`C:\Users\ndenz\.local\bin\agy2-recall.exe`) dan memindai puluhan MB file `transcript.jsonl` hanya dalam hitungan milidetik.

## Kapan Digunakan
- Saat user berkata *"lanjutkan percakapan tentang..."*, *"tadi/kemarin kita bahas apa..."*, *"cek chat sebelumnya soal..."*, atau ingin menyambung pekerjaan dari sesi sebelumnya.
- Catatan: Di `agy2`, proxy otomatis menyuntikkan `<PREVIOUS_CONVERSATION_MEMORY>` jika terdeteksi kalimat minta lanjut percakapan. Jika butuh detail langkah yang lebih lengkap dari suatu percakapan, panggil CLI `agy2-recall` secara langsung.

## Perintah Cepat

```powershell
# 1. Lihat daftar percakapan terbaru di agy2
agy2-recall list

# 2. Cari percakapan berdasarkan topik atau kalimat natural
agy2-recall search "tools pentest cve mcp apikey"

# 3. Lihat detail lengkap seluruh prompt & jawaban terakhir dari ID percakapan tertentu
agy2-recall show <conversation-id-atau-prefix>
```

> **Isolasi Sesi**: Secara default `agy2-recall` hanya membaca sesi `agy2` (`~/.gemini/antigravity-ag2/brain`) agar tidak tercampur dengan `agy`. Jangan menggabungkan percakapan dari `~/.gemini/antigravity-cli` kecuali diminta secara eksplisit oleh user dengan flag `--dir`.

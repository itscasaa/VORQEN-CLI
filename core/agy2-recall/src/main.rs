use std::collections::{HashMap, HashSet};
use std::env;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

// ─── Minimal RFC-8259 JSON Parser (Zero External Crates) ─────────────────────

#[derive(Debug, Clone, PartialEq)]
enum JsonVal {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<JsonVal>),
    Obj(HashMap<String, JsonVal>),
}

impl JsonVal {
    fn as_str(&self) -> Option<&str> {
        match self {
            JsonVal::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }
    fn as_arr(&self) -> Option<&[JsonVal]> {
        match self {
            JsonVal::Arr(a) => Some(a.as_slice()),
            _ => None,
        }
    }
    fn get(&self, key: &str) -> Option<&JsonVal> {
        match self {
            JsonVal::Obj(m) => m.get(key),
            _ => None,
        }
    }
    fn get_str(&self, key: &str) -> Option<&str> {
        self.get(key).and_then(|v| v.as_str())
    }
}

struct JsonParser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> JsonParser<'a> {
    fn new(input: &'a str) -> Self {
        Self {
            bytes: input.as_bytes(),
            pos: 0,
        }
    }

    fn skip_ws(&mut self) {
        while self.pos < self.bytes.len() {
            match self.bytes[self.pos] {
                b' ' | b'\t' | b'\r' | b'\n' => self.pos += 1,
                _ => break,
            }
        }
    }

    fn parse_value(&mut self) -> Option<JsonVal> {
        self.skip_ws();
        if self.pos >= self.bytes.len() {
            return None;
        }
        match self.bytes[self.pos] {
            b'"' => self.parse_string().map(JsonVal::Str),
            b'{' => self.parse_object(),
            b'[' => self.parse_array(),
            b't' => self.consume_literal(b"true", JsonVal::Bool(true)),
            b'f' => self.consume_literal(b"false", JsonVal::Bool(false)),
            b'n' => self.consume_literal(b"null", JsonVal::Null),
            b'-' | b'0'..=b'9' => self.parse_number(),
            _ => None,
        }
    }

    fn consume_literal(&mut self, lit: &[u8], val: JsonVal) -> Option<JsonVal> {
        if self.bytes.get(self.pos..self.pos + lit.len()) == Some(lit) {
            self.pos += lit.len();
            Some(val)
        } else {
            None
        }
    }

    fn parse_number(&mut self) -> Option<JsonVal> {
        let start = self.pos;
        while self.pos < self.bytes.len() {
            match self.bytes[self.pos] {
                b'0'..=b'9' | b'-' | b'+' | b'.' | b'e' | b'E' => self.pos += 1,
                _ => break,
            }
        }
        let s = std::str::from_utf8(&self.bytes[start..self.pos]).ok()?;
        s.parse::<f64>().ok().map(JsonVal::Num)
    }

    fn parse_hex4(&mut self) -> Option<u16> {
        let slice = self.bytes.get(self.pos..self.pos + 4)?;
        let s = std::str::from_utf8(slice).ok()?;
        let v = u16::from_str_radix(s, 16).ok()?;
        self.pos += 4;
        Some(v)
    }

    fn parse_string(&mut self) -> Option<String> {
        if self.bytes.get(self.pos) != Some(&b'"') {
            return None;
        }
        self.pos += 1;
        let mut out = String::new();
        while self.pos < self.bytes.len() {
            let b = self.bytes[self.pos];
            if b == b'"' {
                self.pos += 1;
                return Some(out);
            }
            if b == b'\\' {
                self.pos += 1;
                let esc = *self.bytes.get(self.pos)?;
                self.pos += 1;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\u{0008}'),
                    b'f' => out.push('\u{000c}'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let hi = self.parse_hex4()?;
                        if (0xD800..=0xDBFF).contains(&hi) {
                            if self.bytes.get(self.pos..self.pos + 2) == Some(b"\\u") {
                                self.pos += 2;
                                let lo = self.parse_hex4()?;
                                let cp = 0x10000 + (((hi as u32 - 0xD800) << 10) | (lo as u32 - 0xDC00));
                                if let Some(ch) = char::from_u32(cp) {
                                    out.push(ch);
                                }
                            }
                        } else if let Some(ch) = char::from_u32(hi as u32) {
                            out.push(ch);
                        }
                    }
                    other => out.push(other as char),
                }
            } else {
                let start = self.pos;
                self.pos += 1;
                while self.pos < self.bytes.len() {
                    let c = self.bytes[self.pos];
                    if c == b'"' || c == b'\\' {
                        break;
                    }
                    self.pos += 1;
                }
                if let Ok(chunk) = std::str::from_utf8(&self.bytes[start..self.pos]) {
                    out.push_str(chunk);
                }
            }
        }
        None
    }

    fn parse_array(&mut self) -> Option<JsonVal> {
        self.pos += 1; // '['
        let mut arr = Vec::new();
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b']') {
            self.pos += 1;
            return Some(JsonVal::Arr(arr));
        }
        loop {
            arr.push(self.parse_value()?);
            self.skip_ws();
            match self.bytes.get(self.pos)? {
                b',' => self.pos += 1,
                b']' => {
                    self.pos += 1;
                    return Some(JsonVal::Arr(arr));
                }
                _ => return None,
            }
        }
    }

    fn parse_object(&mut self) -> Option<JsonVal> {
        self.pos += 1; // '{'
        let mut map = HashMap::new();
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b'}') {
            self.pos += 1;
            return Some(JsonVal::Obj(map));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            self.skip_ws();
            if self.bytes.get(self.pos) != Some(&b':') {
                return None;
            }
            self.pos += 1;
            let val = self.parse_value()?;
            map.insert(key, val);
            self.skip_ws();
            match self.bytes.get(self.pos)? {
                b',' => self.pos += 1,
                b'}' => {
                    self.pos += 1;
                    return Some(JsonVal::Obj(map));
                }
                _ => return None,
            }
        }
    }
}

fn parse_json(line: &str) -> Option<JsonVal> {
    let mut p = JsonParser::new(line);
    p.parse_value()
}

// ─── Conversation Digest & Search Engine ─────────────────────────────────────

#[derive(Debug, Clone)]
pub struct ConversationDigest {
    pub id: String,
    pub modified_secs: u64,
    pub created_at: String,
    pub updated_at: String,
    pub title: String,
    pub user_prompts: Vec<String>,
    pub assistant_replies: Vec<String>,
    pub actions: Vec<String>,
}

pub fn extract_user_request(raw: &str) -> String {
    if let Some(start) = raw.find("<USER_REQUEST>") {
        let after = &raw[start + "<USER_REQUEST>".len()..];
        if let Some(end) = after.find("</USER_REQUEST>") {
            return after[..end].trim().to_string();
        }
        return after.trim().to_string();
    }
    raw.trim().to_string()
}

fn clean_quoted(s: &str) -> String {
    s.trim().trim_matches('"').trim().to_string()
}

fn is_valid_tool_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 40 && !name.contains("write_filewrite_file") && !name.contains("run_commandrun_command")
}

pub fn scan_transcript_file(conv_id: &str, path: &Path) -> Option<ConversationDigest> {
    let meta = fs::metadata(path).ok()?;
    let modified_secs = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let file = File::open(path).ok()?;
    let reader = BufReader::with_capacity(64 * 1024, file);

    let mut user_prompts: Vec<String> = Vec::new();
    let mut assistant_replies: Vec<String> = Vec::new();
    let mut actions: Vec<String> = Vec::new();
    let mut seen_actions: HashSet<String> = HashSet::new();
    let mut created_at = String::new();
    let mut updated_at = String::new();

    for line_res in reader.lines() {
        let line = match line_res {
            Ok(l) => l,
            Err(_) => continue,
        };
        // Fast byte-level pre-filter: skip bulky tool outputs & invalid tool errors without JSON parsing
        if !line.contains("\"USER_INPUT\"") && !line.contains("\"PLANNER_RESPONSE\"") {
            continue;
        }
        let Some(obj) = parse_json(&line) else { continue };
        if obj.get_str("status") == Some("INVALID") {
            continue;
        }
        if let Some(ts) = obj.get_str("created_at") {
            if created_at.is_empty() {
                created_at = ts.to_string();
            }
            updated_at = ts.to_string();
        }

        match obj.get_str("type") {
            Some("USER_INPUT") => {
                if let Some(raw) = obj.get_str("content") {
                    let cleaned = extract_user_request(raw);
                    if !cleaned.is_empty() && user_prompts.last().map(|s| s.as_str()) != Some(cleaned.as_str()) {
                        user_prompts.push(cleaned);
                    }
                }
            }
            Some("PLANNER_RESPONSE") => {
                if let Some(content) = obj.get_str("content") {
                    let trimmed = content.trim();
                    if !trimmed.is_empty() {
                        assistant_replies.push(trimmed.to_string());
                    }
                }
                if let Some(tcs) = obj.get("tool_calls").and_then(|v| v.as_arr()) {
                    for tc in tcs {
                        let Some(name) = tc.get_str("name") else { continue };
                        if !is_valid_tool_name(name) {
                            continue;
                        }
                        let mut desc = String::new();
                        if let Some(args) = tc.get("args") {
                            if let Some(p) = args.get_str("Path").or_else(|| args.get_str("AbsolutePath")) {
                                desc = format!("{}: {}", name, clean_quoted(p));
                            } else if let Some(summary) = args.get_str("toolSummary") {
                                desc = format!("{}: {}", name, clean_quoted(summary));
                            }
                        }
                        if !desc.is_empty() && seen_actions.insert(desc.clone()) && actions.len() < 25 {
                            actions.push(desc);
                        }
                    }
                }
            }
            _ => {}
        }
    }

    if user_prompts.is_empty() {
        return None;
    }

    let first_meaningful = user_prompts
        .iter()
        .find(|p| p.chars().count() > 6)
        .unwrap_or(&user_prompts[0]);
    let title = truncate_chars(&first_meaningful.replace('\n', " "), 80);

    Some(ConversationDigest {
        id: conv_id.to_string(),
        modified_secs,
        created_at,
        updated_at,
        title,
        user_prompts,
        assistant_replies,
        actions,
    })
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let mut chars = s.chars();
    let taken: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{}...", taken)
    } else {
        taken
    }
}

pub fn load_all_digests(brain_dir: &Path, exclude_id: Option<&str>) -> Vec<ConversationDigest> {
    let Ok(entries) = fs::read_dir(brain_dir) else {
        return Vec::new();
    };
    let mut digests = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(conv_id) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if exclude_id == Some(conv_id) {
            continue;
        }
        let transcript = path.join(".system_generated").join("logs").join("transcript.jsonl");
        if transcript.is_file() {
            if let Some(d) = scan_transcript_file(conv_id, &transcript) {
                digests.push(d);
            }
        }
    }
    digests.sort_by(|a, b| b.modified_secs.cmp(&a.modified_secs));
    digests
}

const STOPWORDS: &[&str] = &[
    "saya", "aku", "gue", "gw", "kita", "kamu", "lu", "anda", "ingin", "mau", "pengen", "tolong",
    "coba", "bisa", "buat", "bikin", "lanjut", "lanjutkan", "lanjutin", "melanjutkan", "sambung",
    "percakapan", "obrolan", "chat", "sesi", "bahasan", "diskusi", "topik", "yang", "yg", "tentang",
    "soal", "mengenai", "sebelumnya", "kemarin", "tadi", "lama", "terakhir", "barusan", "dong",
    "deh", "nih", "ya", "aja", "saja", "itu", "ini", "di", "ke", "dari", "dan", "atau", "dengan",
    "untuk", "pada", "adalah", "ada", "gimana", "bagaimana", "please", "continue", "resume",
    "previous", "last", "conversation", "chat", "session", "about", "the", "with", "from", "that",
    "this", "want", "let", "lets",
];

pub fn extract_query_keywords(query: &str) -> Vec<String> {
    let stop: HashSet<&str> = STOPWORDS.iter().copied().collect();
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for raw in query
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric() && c != '-' && c != '_')
    {
        let tok = raw.trim_matches(|c| c == '-' || c == '_');
        if tok.len() < 2 || stop.contains(tok) {
            continue;
        }
        if seen.insert(tok.to_string()) {
            out.push(tok.to_string());
        }
    }
    out
}

fn is_trivial_ping(d: &ConversationDigest) -> bool {
    d.user_prompts.len() == 1 && d.user_prompts[0].chars().count() <= 40 && d.actions.is_empty()
}

pub fn search_digests<'a>(digests: &'a [ConversationDigest], query: &str, top_n: usize) -> Vec<(&'a ConversationDigest, f64)> {
    let keywords = extract_query_keywords(query);
    let now_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    // If user asked "lanjutkan percakapan sebelumnya" with no specific topic keywords,
    // pick the most recent substantive conversation(s).
    if keywords.is_empty() {
        let mut substantive: Vec<(&ConversationDigest, f64)> = digests
            .iter()
            .filter(|d| !is_trivial_ping(d))
            .take(top_n)
            .map(|d| (d, 1.0))
            .collect();
        if substantive.is_empty() {
            substantive = digests.iter().take(top_n).map(|d| (d, 1.0)).collect();
        }
        return substantive;
    }

    let mut scored: Vec<(&ConversationDigest, f64)> = Vec::new();
    for d in digests {
        let user_blob = d.user_prompts.join(" \n ").to_lowercase();
        let reply_blob = d.assistant_replies.join(" \n ").to_lowercase();
        let action_blob = d.actions.join(" \n ").to_lowercase();

        let mut score = 0.0;
        let mut matched_keywords = 0usize;

        for kw in &keywords {
            // Also match singular/stem prefix >= 4 chars (e.g. "tools" <-> "tool")
            let stem = if kw.len() > 4 && kw.ends_with('s') {
                &kw[..kw.len() - 1]
            } else {
                kw.as_str()
            };

            let u_hits = user_blob.matches(stem).count();
            let a_hits = action_blob.matches(stem).count();
            let r_hits = reply_blob.matches(stem).count();

            if u_hits > 0 || a_hits > 0 || r_hits > 0 {
                matched_keywords += 1;
                score += (u_hits.min(8) as f64) * 5.0;
                score += (a_hits.min(8) as f64) * 3.0;
                score += (r_hits.min(10) as f64) * 1.5;
            }
        }

        if matched_keywords > 0 {
            score += (matched_keywords as f64) * 10.0;
            if !is_trivial_ping(d) {
                score += 4.0;
            }
            // Mild recency boost (up to +3.0 for conversations within last 24h)
            if now_secs > d.modified_secs {
                let age_hours = ((now_secs - d.modified_secs) as f64) / 3600.0;
                score += 3.0 / (1.0 + age_hours / 12.0);
            }
            scored.push((d, score));
        }
    }

    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(top_n);
    scored
}

pub fn format_recall_brief(results: &[(&ConversationDigest, f64)], elapsed_ms: u128) -> String {
    if results.is_empty() {
        return String::new();
    }
    let mut out = String::new();
    out.push_str(&format!(
        "[Rust agy2-recall — ditemukan {} percakapan relevan dalam {} ms]\n",
        results.len(),
        elapsed_ms
    ));

    for (idx, (d, _score)) in results.iter().enumerate() {
        out.push_str(&format!(
            "\n=== Percakapan #{} (ID: {}, Update: {}) ===\n",
            idx + 1,
            d.id,
            if d.updated_at.is_empty() { "unknown" } else { &d.updated_at }
        ));
        out.push_str("Permintaan User Sebelumnya:\n");
        let start_u = d.user_prompts.len().saturating_sub(6);
        for u in &d.user_prompts[start_u..] {
            out.push_str(&format!("- {}\n", truncate_chars(&u.replace('\n', " "), 240)));
        }
        if !d.actions.is_empty() {
            out.push_str("File / Aksi yang Dikerjakan:\n");
            let start_a = d.actions.len().saturating_sub(8);
            for a in &d.actions[start_a..] {
                out.push_str(&format!("- {}\n", truncate_chars(a, 160)));
            }
        }
        if !d.assistant_replies.is_empty() {
            out.push_str("Jawaban / Status Terakhir AI:\n");
            let start_r = d.assistant_replies.len().saturating_sub(2);
            for r in &d.assistant_replies[start_r..] {
                out.push_str(&format!("- {}\n", truncate_chars(&r.replace('\n', " "), 500)));
            }
        }
    }
    out
}

fn default_brain_dir() -> PathBuf {
    let home = env::var("USERPROFILE")
        .or_else(|_| env::var("HOME"))
        .unwrap_or_else(|_| ".".to_string());
    let dir_name = env::var("AGY_DATA_DIR_NAME")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "antigravity-ag2".to_string());
    PathBuf::from(home).join(".gemini").join(dir_name).join("brain")
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let cmd = args.first().map(|s| s.as_str()).unwrap_or("list");

    let mut brain_dir = default_brain_dir();
    let mut exclude_id: Option<String> = None;
    let mut top_n: usize = 2;
    let mut positional: Vec<String> = Vec::new();

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--dir" if i + 1 < args.len() => {
                brain_dir = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--exclude" if i + 1 < args.len() => {
                exclude_id = Some(args[i + 1].clone());
                i += 2;
            }
            "--top" if i + 1 < args.len() => {
                top_n = args[i + 1].parse().unwrap_or(2);
                i += 2;
            }
            other => {
                positional.push(other.to_string());
                i += 1;
            }
        }
    }

    let started = Instant::now();
    let digests = load_all_digests(&brain_dir, exclude_id.as_deref());

    match cmd {
        "list" => {
            println!(
                "Daftar percakapan di {} ({} ditemukan dalam {} ms):",
                brain_dir.display(),
                digests.len(),
                started.elapsed().as_millis()
            );
            for d in digests.iter().take(20) {
                println!(
                    "- {} | {} | {} turn user | {}",
                    d.id,
                    if d.updated_at.is_empty() { "-" } else { &d.updated_at },
                    d.user_prompts.len(),
                    d.title
                );
            }
        }
        "search" | "recall" => {
            let query = positional.join(" ");
            let results = search_digests(&digests, &query, top_n);
            let brief = format_recall_brief(&results, started.elapsed().as_millis());
            if brief.is_empty() {
                if cmd == "search" {
                    println!("Tidak ditemukan percakapan yang cocok.");
                }
            } else {
                print!("{}", brief);
            }
        }
        "show" => {
            let Some(target) = positional.first() else {
                eprintln!("Usage: agy2-recall show <conversation-id>");
                std::process::exit(1);
            };
            let found = digests.iter().find(|d| d.id == *target || d.id.starts_with(target));
            let Some(d) = found else {
                eprintln!("Percakapan '{}' tidak ditemukan.", target);
                std::process::exit(1);
            };
            println!("=== Percakapan {} (Update: {}) ===", d.id, d.updated_at);
            println!("\n-- Semua Permintaan User --");
            for (idx, u) in d.user_prompts.iter().enumerate() {
                println!("[{}] {}", idx + 1, u);
            }
            if !d.actions.is_empty() {
                println!("\n-- Aksi & File --");
                for a in &d.actions {
                    println!("- {}", a);
                }
            }
            if !d.assistant_replies.is_empty() {
                println!("\n-- Ringkasan Jawaban AI Terakhir --");
                let start_r = d.assistant_replies.len().saturating_sub(5);
                for r in &d.assistant_replies[start_r..] {
                    println!("---\n{}", truncate_chars(r, 1200));
                }
            }
        }
        _ => {
            eprintln!("Usage: agy2-recall <list|search|recall|show> [query/id] [--dir <path>] [--top N] [--exclude <id>]");
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_meaningful_keywords_from_indonesian_natural_sentence() {
        let q = "saya ingin melanjutkan percakapan yg tentang tools sebelumnya";
        let kw = extract_query_keywords(q);
        assert_eq!(kw, vec!["tools".to_string()]);
    }

    #[test]
    fn empty_keywords_when_only_generic_continue_prompt() {
        let q = "tolong lanjutkan percakapan kita yang sebelumnya dong";
        let kw = extract_query_keywords(q);
        assert!(kw.is_empty());
    }

    #[test]
    fn scans_transcript_skips_corrupted_tool_loops_and_ranks_matching_topic() {
        let tmp = env::temp_dir().join(format!("agy2_recall_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);

        let c1 = tmp.join("conv-tools-1").join(".system_generated").join("logs");
        let c2 = tmp.join("conv-web-2").join(".system_generated").join("logs");
        fs::create_dir_all(&c1).unwrap();
        fs::create_dir_all(&c2).unwrap();

        let t1 = concat!(
            r#"{"step_index":0,"type":"USER_INPUT","status":"DONE","created_at":"2026-12-04T03:00:00Z","content":"<USER_REQUEST>\nsetup cve-mcp-server dan pentest tools apikey\n</USER_REQUEST>"}"#, "\n",
            r#"{"step_index":1,"type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-04T03:01:00Z","content":"Saya sudah cek cve-mcp membutuhkan NVD_API_KEY dan SHODAN_KEY.","tool_calls":[{"name":"write_file","args":{"Path":"C:\\Users\\ndenz\\cve-mcp-server\\.env"}}]}"#, "\n",
            r#"{"step_index":2,"type":"PLANNER_RESPONSE","status":"INVALID","error":"bad","tool_calls":[{"name":"write_filewrite_filewrite_file","args":{}}]}"#, "\n"
        );
        fs::write(c1.join("transcript.jsonl"), t1).unwrap();

        let t2 = concat!(
            r#"{"step_index":0,"type":"USER_INPUT","status":"DONE","created_at":"2026-12-04T04:00:00Z","content":"<USER_REQUEST>\nbikin landing page portfolio nextjs\n</USER_REQUEST>"}"#, "\n",
            r#"{"step_index":1,"type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-04T04:01:00Z","content":"Siap, membuat komponen Hero."}"#, "\n"
        );
        fs::write(c2.join("transcript.jsonl"), t2).unwrap();

        let digests = load_all_digests(&tmp, None);
        assert_eq!(digests.len(), 2);

        let hits = search_digests(&digests, "saya ingin melanjutkan percakapan yg tentang tools sebelumnya", 2);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].0.id, "conv-tools-1");
        assert_eq!(hits[0].0.actions.len(), 1);

        let brief = format_recall_brief(&hits, 2);
        assert!(brief.contains("conv-tools-1"));
        assert!(brief.contains("SHODAN_KEY"));
        assert!(!brief.contains("write_filewrite_file"));

        let _ = fs::remove_dir_all(&tmp);
    }
}

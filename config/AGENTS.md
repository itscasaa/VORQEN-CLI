# Workspace Guidelines

- Keep responses direct, accurate, and practical.
- Inspect actual system state before making assumptions.
- Ask for confirmation before deleting files or directories.
- For `read_file`, `write_file`, and `edit_file`, ALWAYS use parameter `Path` (never `AbsolutePath` or `TargetFile`), and use `edit_file` (`Target`/`Replacement`/`Edits`) instead of legacy `replace_file_content`.

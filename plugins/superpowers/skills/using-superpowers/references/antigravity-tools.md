# Antigravity CLI (`agy`) Tool Mapping

Skills speak in actions ("dispatch a subagent", "create a todo", "read a file"). On the Antigravity CLI (`agy`) these resolve to the tools below.

| Action skills request | Antigravity CLI equivalent |
|----------------------|----------------------|
| Read / Write / Edit a file | `read_file`, `write_file`, `edit_file` — always pass `Path` (never `AbsolutePath` or `TargetFile`) |
| Dispatch a subagent (`Subagent (general-purpose):` template) | `invoke_subagent` with a built-in `TypeName` — `self` for full-capability work, `research` for read-only |
| Task tracking ("create a todo", "mark complete") | `update_steps` for live checklists, or a markdown artifact via `write_file` with `ArtifactMetadata` (edited with `edit_file`). **Not** `manage_task`, which manages background processes. |

## Task tracking

Use `update_steps` for live task checklists (`manage_task` manages background
processes — `list`/`kill`/`status`/`send_input` — it is *not* a checklist). When a
skill needs a persistent task artifact, save a markdown checklist with `write_file`
(using `Path`, `Content`, and `ArtifactMetadata`) and update it with `edit_file`
(`Path`, `Target`, `Replacement`).

At the start of any multi-step task, create the task artifact listing every step of
your plan. As you complete each step, edit the artifact to mark it done (`- [x]`).
If the plan changes, update the checklist. Keep it current — it is your source of
truth for what remains; once the conversation gets long, re-read it before starting
each step.

# Realtime Process Log & Model-Switch Efficiency

- Every tool execution in a conversation is automatically logged in real time to `process-log.md` inside the conversation's artifact directory (`artifactDirectoryPath`).
- When a `[REALTIME PROCESS HANDOFF]` system message appears (after the user switches models), treat the listed files read, files modified, and recent completed steps as already done.
- Do NOT re-read those files or re-run those commands unless a file was modified afterward or you need a different line range.
- If you need full earlier context, read `process-log.md` in the artifact directory instead of re-exploring the codebase.

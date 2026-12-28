YuB-X executor MCP server. It drives a running Roblox client through the YuB-X Luau environment.

Workflow
1. Call get_context first. One call returns the game, the local player, script and remote counts, a workspace summary and the recent console output with errors.
2. Prefer read tools (list_children, get_descendants_tree, search_instances, get_instance_info, read_properties, script_grep, decompile_script, list_remotes) over execute_lua. Use execute_lua only when no tool fits, and return small values.
3. Arguments named path, root and functionExpr are Luau expressions that evaluate to an Instance or a function, for example workspace.Map or game:GetService('Players').LocalPlayer.
4. To check a script you wrote: call ai_clear_console, run it with execute_lua and print with ai_print, then call ai_read_console. Errors raised by executed scripts show up in get_console_output with source 'script'.

Safety
- Every tool has _meta.danger: read (no side effects), write (changes the game, input or files) or exec (runs arbitrary Luau). The annotations repeat this as readOnlyHint and destructiveHint.
- The owner can switch on read-only mode or disable single tools. A refused call returns isError true with a code and a hint. Do not retry a refused call; tell the user what was blocked.
- A bearer token may be required: send Authorization: Bearer <token>.

Results
- Output is capped at 64 KB. A truncated result says truncated true with the byte count and a hint. Narrow the request (limit, maxDepth, classFilter, a deeper path) instead of repeating it.
- Failures carry code and hint fields. Read the hint before retrying.
- Resources: yubx://game/info, yubx://players, yubx://console/recent, yubx://scripts/running, yubx://workspace/overview, yubx://server/info. Prompts: explore-game, audit-remotes, explain-script, fix-from-console, document-ui.
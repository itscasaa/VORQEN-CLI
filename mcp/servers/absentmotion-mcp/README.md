# AbsentMotion MCP Server (`absentmotion-mcp`)

Complete **Hybrid MCP Server** for **AbsentMotion PC** (v5.7.1+) with **98 tools** & **3 resources**, enabling AI agents (Antigravity, Claude Desktop, Cursor, etc.) to inspect, create, cut, trim, pause/freeze, speed-ramp, animate, beat-sync, draw vector paths/SVGs, direct 3D parallax cameras, link properties, generate SRT captions & TTS voiceovers, audit/relink media, apply transitions & effects, visually preview single frames or multi-frame storyboards, export videos, and control AbsentMotion live in real time.

## Architecture (3-in-1 Hybrid)

1. **Direct Project XML & Catalog Engine** (works even when AbsentMotion is closed)
   - Lossless ordered XML read/write (`%APPDATA%\AbsentMotion\files\projects\*.xml`) + atomic `projects.index` sync.
   - Automatic versioned backups in `projects\versions\<projectId>\` before every edit.
   - Built-in schema catalog of **256 built-in effects** (`assets\effects\*.json`), **958 community effects** (`effect-packs.json`), **68 shapes** (`shapes.xml`), installed **fonts**, **34 transitions**, and **easing presets**.
2. **Headless Native Render Preview & Export** (`amdesktop.dll` + JVM Helper)
   - `render_frame`: Renders any timestamp (ms) to PNG and returns both file path + inline MCP `image/png` so vision models can visually inspect edits.
   - `export_project`: Native headless export to Video (MP4/MOV/WebM/MKV with H264/HEVC/AV1/VP9/ProRes), GIF, Audio, or high-res PNG.
3. **Live App Bridge** (`http://127.0.0.1:47821`)
   - Launches AbsentMotion PC via `scripts\launch-live.bat` (or `launch_live_absentmotion`) without modifying any AbsentMotion installation files.
   - Real-time canvas sync with **native Undo/Redo**, playhead scrubbing, frame stepping, group navigation, canvas/timeline zoom, and **20 direct native EditorActions**.

## Quick Setup

```powershell
cd C:\Users\ndenz\absentmotion-mcp
npm install
npm run build:all
npm run test:smoke
```

### MCP Client Registration (`mcp.json`)

```json
{
  "mcpServers": {
    "absentmotion": {
      "command": "node",
      "args": ["C:\\Users\\ndenz\\absentmotion-mcp\\dist\\index.js"]
    }
  }
}
```

## Complete Tool Inventory (98 Tools)

- **System & Catalog (5)**: `get_system_status`, `list_effect_categories`, `list_shapes`, `list_fonts`, `list_easing_presets`
- **Projects & Backups (10)**: `list_projects`, `inspect_project`, `create_project`, `duplicate_project`, `backup_project`, `list_project_backups`, `restore_project_backup`, `import_xml_project`, `export_xml_project`, `replace_project_xml`
- **Scene & Bookmarks (2)**: `update_scene_settings`, `manage_bookmarks` (add/replace/clear/generate BPM beat grid)
- **Layers (12)**: `add_shape_layer`, `add_text_layer`, `add_media_layer`, `add_null_or_camera_layer`, `add_light_layer`, `update_layer`, `delete_layer`, `duplicate_layer`, `split_layer`, `reorder_layer`, `group_layers`, `ungroup_layer`
- **Timeline Cut, Pause, Speed & Time Remap (10)**: `trim_layer`, `cut_range` (with ripple delete), `split_layers_at` (batch / auto-slice at bookmarks), `stretch_layer_timing`, `align_clip_times` (align start/end/sequential stack), `freeze_frame` (pause/freeze frame insert or hold), `set_video_speed` (constant speed & speed ramp curves), `set_time_remap` (normal/reverse/boomerang/freeze/custom), `reverse_layer`, `apply_cycle_loop` (repeat/pingpong)
- **Animation, Keyframes & Expressions (8)**: `set_transform`, `set_transform_keyframes`, `apply_motion_preset`, `copy_keyframes`, `shift_or_clear_keyframes`, `set_easing_all`, `link_property` (`<valueLink>`), `unlink_properties`
- **Vector Paths, SVG & 3D Camera Rig (4)**: `add_vector_path_layer` (custom SVG path + trim reveal), `import_svg_file`, `camera_apply_move` (PushIn/PullOut/Orbit/Pan/DollyZoom/Handheld), `setup_3d_parallax`
- **Captions, Typography & TTS Voiceover (4)**: `import_srt_captions`, `apply_text_style_preset` (tiktok_bold/neon_glow/cinematic_minimal/comic_pop/karaoke_yellow/glass_subtitle), `list_tts_voices`, `generate_tts_voiceover`
- **Effects (6)**: `search_effects`, `get_effect_schema`, `add_effect`, `update_effect`, `remove_effect`, `copy_effects`
- **Audio, Beat-Sync & Transitions (5)**: `set_audio_gain` (volume/mute/fade-in/fade-out/keyframes), `extract_audio`, `apply_beat_sync`, `list_transitions` (34 transitions), `apply_transition`
- **Crop, Mask, Style & Layout (8)**: `set_crop`, `flip_layer`, `fit_to_canvas`, `reset_transform`, `set_mask`, `set_layer_style` (solid/gradient/border/shadow), `copy_style`, `align_or_distribute_layers`
- **Diagnostics, Presets, Palettes & Batch (10)**: `audit_project`, `relink_media`, `cleanup_unused_media`, `search_layers`, `batch_modify_layers`, `save_layer_preset`, `list_saved_presets`, `apply_saved_preset`, `manage_palettes`, `render_storyboard`
- **Render, Export & Live Bridge (14)**: `render_frame`, `export_project`, `launch_live_absentmotion`, `live_status`, `live_open_project`, `live_close_editor`, `live_set_playhead`, `live_playback`, `live_select_layer`, `live_undo_redo`, `live_step_frame`, `live_group_nav`, `live_canvas_view`, `live_native_action` (20 native AbsentMotion editor actions)

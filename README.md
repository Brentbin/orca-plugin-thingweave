# ThingWeave for Orca

Check cross-vendor electrical compatibility and plan regional BOM sourcing in Orca Studio. Choose the shipping country in Localize & Draft BOM to compare reference delivery policies, shipping thresholds and cart options before handing off to your workspace agent. This plugin version is `0.8.0`. It connects your agent to the hosted ThingWeave workspace through Model Context Protocol (MCP).

## Open ThingWeave Studio

Open **ThingWeave Studio** in the right sidebar to compare boards and sensors, build a draft bill of materials, or review radio and manufacturing readiness. Use **New Hardware Feasibility Brief** to create a visual .hardware-brief.md document. Switch to **Source** to edit the original Markdown. Studio keeps its draft in plugin-owned storage. Its tool connections continue to use the endpoints below.

Use **Localize & Draft BOM** to compare a reference project or pasted parts list, check each store and review unknown prices. Local Markdown remains editable without signing in. For purchasing files, open the browser and sign in or copy the prompt for the authorized `thingweave` server. The browser takes pasted parts through the clipboard. No BOM text goes in the link.

## Connect a workspace

1. Install and enable the plugin in Orca 1.4.291 or later.
2. In **Settings → MCP servers → From plugins**, enable **thingweave-public** for public guides and MCP Skills. Enable **thingweave** for the agent and workspace that need access to private projects.
3. Follow Orca’s sign-in prompt. Sign in with Google (`openid email profile` only) and review the per-scope OAuth 2.1 permissions on the ThingWeave consent screen before approving:
   - `read` *(required)* — read connected projects, requirements, research, build plans, compute tasks (`compute_tasks_list`, `compute_task_get`), and approved attachments.
   - `project:write` *(optional)* — create/bind projects (`project_create`, `project_bind`), submit requirements, checkpoints, research, build plans, decisions, and cases.
   - `attachment:write` *(optional)* — prepare and upload UTF-8 `.txt` attachments (`<= 5 MiB`, each requiring per-file SHA-256 web approval).
   - `export` *(optional)* — export owner-only UTF-8 project packages (`asset_export`).
   - `compute:write` *(optional)* — submit and update Topology 1 external compute/simulation/calibration tasks (`compute_task_submit`, `compute_task_update`) and structured experiment results (`experiment_result_submit`). ThingWeave never collects, stores, or proxies Google Colab OAuth tokens.
   - `offline_access` *(when requested)* — 5-minute access tokens, 30-day idle sliding refresh expiry, 90-day absolute maximum lifetime.
4. Ask your agent to list the ThingWeave projects you have connected. A new account can show an empty list. After connecting a project, try “Summarize the requirements and open questions for this project.”

Use **ThingWeave: Open Hardware Planning Board** in the command palette to open the Orca workspace board. Use **New Hardware Feasibility Brief** to start a `.hardware-brief.md` file from the included template.

## Endpoints & boundaries

- **Authenticated MCP**: `thingweave` connects to `https://thingweave.com/mcp` with OAuth for your scoped project tools (including all five Topology 1 compute tools: `compute_tasks_list`, `compute_task_get`, `compute_task_submit`, `compute_task_update`, `experiment_result_submit`) and nine public tools covering guides, XIAO boards, DFRobot compatibility, and IoT telemetry stacks.
- Your agent sends the inputs for the ThingWeave tools you invoke to that service.
- **Public read-only MCP (no sign-in)**: `thingweave-public` connects to `https://thingweave.com/mcp/public` with `search_guides`, `get_guide`, `certification_path`, `hardware_stage_checklist`, `search_dev_boards`, `get_dev_board_spec`, `search_compatible_sensors`, and `recommend_iot_cloud_stack`. Orca discovers `thingweave-hardware-planning` here through `io.modelcontextprotocol/skills`.
- **Explicit exclusions**: Formal quoting, parts procurement, manufacturing, payment, and engineering sign-off are explicitly out of scope (`payment.can_charge` is `false`).
- Keep access limited to the agents and workspaces where you need it. To disconnect, disable the plugin in Orca or [revoke the agent authorization in ThingWeave](https://thingweave.com/oauth/grants).

## Resources

[ThingWeave workspace](https://thingweave.com) · [Documentation (English)](https://thingweave.com/docs) · [Privacy](https://thingweave.com/privacy) · [Terms](https://thingweave.com/terms) · [Support](mailto:privacy@thingweave.com)

[Agent setup](https://thingweave.com/agent-setup) · [Agent setup guide (Markdown)](https://thingweave.com/agent-setup.md) · [Site and guide index](https://thingweave.com/llms.txt) · [ThingWeave skill](https://thingweave.com/SKILL.md)

The plugin is free to use and distributed under the [MIT License](LICENSE).

BOM 降本/整单预算/齐套核验/凑免邮/替代料号：先调用 `localize_hardware_bom`。 Public estimates include electrical diagnostics and estimated savings. Share the private 24-hour `resume_url` directly with the user. Never infer availability from the remaining budget. Sign in to unlock exact substitutions, wiring changes, batch carts and exports. On /mcp, project:write enables automatic project saving unless save_mode is none.

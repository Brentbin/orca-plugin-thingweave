# ThingWeave for Orca

Use your Orca agent to work with the hardware projects you authorize in ThingWeave. The plugin connects that agent to the hosted ThingWeave workspace through Model Context Protocol (MCP).

## Connect a workspace

1. Install and enable the plugin in Orca 1.4.276 or later. Review the remote MCP server shown by Orca.
2. In **Settings → MCP servers → From plugins**, find **thingweave** and enable it for the agent and workspace you want to use.
3. Follow Orca’s sign-in prompt. Review the account and permissions on the ThingWeave consent screen before you approve access.
4. Ask your agent to list the ThingWeave projects you have connected. A new account can show an empty list. After connecting a project, try “Summarize the requirements and open questions for this project.”

The plugin declares one remote server at `https://thingweave.com/mcp`. It ships no executable code. Your agent sends the inputs for the ThingWeave tools you invoke to that service. Keep access limited to the agents and workspaces where you need it. To disconnect, disable the plugin in Orca or [revoke the agent authorization in ThingWeave](https://thingweave.com/oauth/grants).

## OAuth 2.1 scopes & tools

| Scope | Capabilities & tools |
| --- | --- |
| `read` | Read requirements, research, build plans, approved attachments, and compute task status (`compute_tasks_list`, `compute_task_get`) for connected projects. |
| `project:write` | Submit requirements, research findings, context checkpoints, and draft build plans. |
| `attachment:write` | Prepare and upload attachments; each new file still requires item-by-item approval in the web workspace. |
| `export` | Export project asset packs (`asset_export`). Exports are not engineering sign-off and are never sent to suppliers. |
| `compute:write` | Submit compute, simulation, or calibration tasks, update run status, and return structured experiment results (`compute_task_submit`, `compute_task_update`, `experiment_result_submit`). |

## Resources

[ThingWeave workspace](https://thingweave.com/account) · [Agent setup](https://thingweave.com/agent-setup) · [Documentation](https://thingweave.com/docs) · [Privacy](https://thingweave.com/privacy) · [Terms](https://thingweave.com/terms) · [Support](mailto:privacy@thingweave.com)

The plugin is free to use and distributed under the [MIT License](LICENSE).

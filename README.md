# ThingWeave for Orca

Use your Orca agent to work with the hardware projects you authorize in ThingWeave. The plugin connects that agent to the hosted ThingWeave workspace through Model Context Protocol (MCP).

## Connect a workspace

1. Install and enable the plugin in Orca 1.4.276 or later. Review the remote MCP server shown by Orca.
2. In **Settings → MCP servers → From plugins**, find **thingweave** and enable it for the agent and workspace you want to use.
3. Follow Orca’s sign-in prompt. Review the account and permissions on the ThingWeave consent screen before you approve access.
4. Ask your agent to list the ThingWeave projects you have connected. A new account can show an empty list. After connecting a project, try “Summarize the requirements and open questions for this project.”

The plugin declares one remote server at `https://thingweave.com/mcp`. It ships no executable code. Your agent sends the inputs for the ThingWeave tools you invoke to that service. Keep access limited to the agents and workspaces where you need it. To disconnect, disable the plugin in Orca or [revoke the agent authorization in ThingWeave](https://thingweave.com/oauth/grants).

## Documentation & Agent Discovery

- [llms.txt](https://thingweave.com/llms.txt) — English site index of public pages, hardware guides, and official repositories.
- [Agent Setup Guide (Markdown)](https://thingweave.com/agent-setup.md) — English bootstrap instructions for `/mcp/public` (no sign-in) and `/mcp` (OAuth 2.1).
- [Agent Setup Page](https://thingweave.com/agent-setup) — Web setup overview and client repository links.
- [Agent Skill (SKILL.md)](https://thingweave.com/SKILL.md) — Full ThingWeave client skill, waypath workflow, and boundaries.
- [Public Read-Only MCP Endpoint](https://thingweave.com/mcp/public) — Unauthenticated JSON-RPC endpoint for four read-only hardware guide tools (`search_guides`, `get_guide`, `certification_path`, `hardware_stage_checklist`) without signing in.

## Resources

[ThingWeave workspace](https://thingweave.com) · [Agent Setup (English)](https://thingweave.com/agent-setup.md) · [llms.txt](https://thingweave.com/llms.txt) · [Docs (Simplified Chinese default)](https://thingweave.com/docs) · [Privacy](https://thingweave.com/privacy) · [Terms](https://thingweave.com/terms) · [Support](mailto:privacy@thingweave.com)

The plugin is free to use and distributed under the [MIT License](LICENSE).

# Stick Man Bridge Worker (V1.1 starter)

A small Cloudflare Worker exposing an authenticated MCP endpoint and KV-backed project tasks/artifacts.

## Endpoints
- `GET /health` — basic health check (no secret required)
- `POST /mcp` — JSON-RPC MCP endpoint; requires `Authorization: Bearer <BRIDGE_API_TOKEN>`

## Required Cloudflare configuration
1. Worker name: `stickman-bridge`
2. KV binding: variable `BRIDGE_KV`, bound to your `STICKMAN_BRIDGE` namespace.
3. Secret: `BRIDGE_API_TOKEN` (set as a Worker Secret; never commit it).
4. Deploy `src/index.js` as the Worker entry point.

## MCP tools
`bridge_status`, `save_artifact`, `read_artifact`, `list_artifacts`, `create_task`, `list_tasks`, `update_task`.

## Important limitations
This is a coordination/storage bridge only. It does not run Claude Free, invoke the Claude model, execute the installed Claude Skill, render video, or provide Chromium/FFmpeg. Claude must connect as an MCP client and separately run the Skill in an environment that supports its dependencies. API-based model calls may incur separate charges.

## Deployment
The easiest deployment path is Cloudflare Workers Git integration or Wrangler. If using Git integration, configure the repository root, entry point `src/index.js`, and keep the KV binding and secret in the Cloudflare dashboard. The `wrangler.toml` namespace ID is a placeholder until replaced with the actual namespace ID.

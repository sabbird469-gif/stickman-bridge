const VERSION = "1.0.0";

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extra },
  });
}

function rpcResult(id, result) { return json({ jsonrpc: "2.0", id, result }); }
function rpcError(id, code, message) {
  return json({ jsonrpc: "2.0", id, error: { code, message } }, 400);
}

function textResult(value) {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

const tools = [
  { name: "bridge_status", description: "Check whether the Stick Man Bridge is running and KV storage is bound.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "save_artifact", description: "Save a project artifact such as a script, production brief, captions, or QA report.", inputSchema: { type: "object", properties: { project_id: { type: "string" }, artifact_id: { type: "string" }, content: { type: "string" }, content_type: { type: "string" } }, required: ["project_id", "artifact_id", "content"], additionalProperties: false } },
  { name: "read_artifact", description: "Read a previously saved project artifact.", inputSchema: { type: "object", properties: { project_id: { type: "string" }, artifact_id: { type: "string" } }, required: ["project_id", "artifact_id"], additionalProperties: false } },
  { name: "list_artifacts", description: "List artifact IDs saved for a project.", inputSchema: { type: "object", properties: { project_id: { type: "string" } }, required: ["project_id"], additionalProperties: false } },
  { name: "create_task", description: "Create a production task for the Stick Man project.", inputSchema: { type: "object", properties: { project_id: { type: "string" }, title: { type: "string" }, instructions: { type: "string" } }, required: ["project_id", "title"], additionalProperties: false } },
  { name: "list_tasks", description: "List production tasks for a project.", inputSchema: { type: "object", properties: { project_id: { type: "string" } }, required: ["project_id"], additionalProperties: false } },
  { name: "update_task", description: "Update a task status and optional notes.", inputSchema: { type: "object", properties: { project_id: { type: "string" }, task_id: { type: "string" }, status: { type: "string", enum: ["queued", "in_progress", "blocked", "completed", "failed"] }, notes: { type: "string" } }, required: ["project_id", "task_id", "status"], additionalProperties: false } }
];

function safePart(s) { return String(s).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100); }

async function callTool(name, args, env) {
  if (!env.BRIDGE_KV) throw new Error("KV binding BRIDGE_KV is missing.");
  const project = safePart(args.project_id || "");
  if (name !== "bridge_status" && !project) throw new Error("project_id is required.");
  if (name === "bridge_status") return { ok: true, service: "stickman-bridge", version: VERSION, storage: "connected" };
  if (name === "save_artifact") {
    const id = safePart(args.artifact_id || "");
    if (!id || typeof args.content !== "string") throw new Error("artifact_id and string content are required.");
    const key = `p:${project}:artifact:${id}`;
    const record = { project_id: project, artifact_id: id, content_type: args.content_type || "text/plain", content: args.content, updated_at: new Date().toISOString() };
    await env.BRIDGE_KV.put(key, JSON.stringify(record));
    return { saved: true, artifact_id: id };
  }
  if (name === "read_artifact") {
    const id = safePart(args.artifact_id || "");
    const value = await env.BRIDGE_KV.get(`p:${project}:artifact:${id}`);
    if (!value) throw new Error("Artifact not found.");
    return JSON.parse(value);
  }
  if (name === "list_artifacts") {
    const listed = await env.BRIDGE_KV.list({ prefix: `p:${project}:artifact:` });
    return { artifacts: listed.keys.map(k => k.name.split(":").pop()) };
  }
  if (name === "create_task") {
    const id = crypto.randomUUID();
    const record = { task_id: id, project_id: project, title: String(args.title).slice(0, 300), instructions: String(args.instructions || ""), status: "queued", created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    await env.BRIDGE_KV.put(`p:${project}:task:${id}`, JSON.stringify(record));
    return record;
  }
  if (name === "list_tasks") {
    const listed = await env.BRIDGE_KV.list({ prefix: `p:${project}:task:` });
    const records = await Promise.all(listed.keys.map(async k => JSON.parse(await env.BRIDGE_KV.get(k.name))));
    return { tasks: records };
  }
  if (name === "update_task") {
    const id = safePart(args.task_id || "");
    const key = `p:${project}:task:${id}`;
    const raw = await env.BRIDGE_KV.get(key);
    if (!raw) throw new Error("Task not found.");
    const record = JSON.parse(raw);
    record.status = args.status;
    if (args.notes !== undefined) record.notes = String(args.notes);
    record.updated_at = new Date().toISOString();
    await env.BRIDGE_KV.put(key, JSON.stringify(record));
    return record;
  }
  throw new Error(`Unknown tool: ${name}`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return json({ ok: true, service: "stickman-bridge", version: VERSION });
    if (url.pathname !== "/mcp") return json({ error: "Not found", endpoints: ["GET /health", "POST /mcp"] }, 404);
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { allow: "POST" });
    const auth = request.headers.get("authorization") || "";
    if (!env.BRIDGE_API_TOKEN || auth !== `Bearer ${env.BRIDGE_API_TOKEN}`) return json({ error: "Unauthorized" }, 401);
    const body = await readJson(request);
    if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") return rpcError(body?.id ?? null, -32600, "Invalid Request");
    if (body.method === "notifications/initialized" || body.method.startsWith("notifications/")) return new Response(null, { status: 202 });
    if (body.method === "initialize") return rpcResult(body.id, { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "stickman-bridge", version: VERSION } });
    if (body.method === "ping") return rpcResult(body.id, {});
    if (body.method === "tools/list") return rpcResult(body.id, { tools });
    if (body.method === "tools/call") {
      const name = body.params?.name;
      const args = body.params?.arguments || {};
      try { return rpcResult(body.id, textResult(await callTool(name, args, env))); }
      catch (e) { return rpcResult(body.id, { ...textResult(e.message || "Tool failed"), isError: true }); }
    }
    return rpcError(body.id ?? null, -32601, "Method not found");
  }
};

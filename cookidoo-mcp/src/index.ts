import { sha256 } from "./auth";
import type { Env } from "./env";
import { handleMcp } from "./mcp";

export default {
  async fetch(request, env): Promise<Response> {
    if (new URL(request.url).pathname !== "/mcp") return new Response("Not found", { status: 404 });
    // This opens a real account, so without a long key of its own it stays shut.
    const key = env.CONNECTOR_KEY?.trim() ?? "";
    if (key.length < 24) {
      return Response.json({ error: "Set a CONNECTOR_KEY secret of at least 24 characters." }, { status: 503 });
    }
    const sent = (request.headers.get("authorization") ?? request.headers.get("x-api-key") ?? "")
      .replace(/^(\s*Bearer\s+)+/i, "")
      .trim();
    // Comparing hashes gives nothing away through timing.
    if ((await sha256(sent, "hex")) !== (await sha256(key, "hex"))) {
      return Response.json({ error: "Wrong or missing key." }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
    }
    return handleMcp(request, env);
  },
} satisfies ExportedHandler<Env>;

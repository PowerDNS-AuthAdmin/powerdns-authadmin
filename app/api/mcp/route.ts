/**
 * app/api/mcp/route.ts
 *
 * Model Context Protocol endpoint (Streamable HTTP transport, stateless).
 * Lets Claude Code, Codex and any other MCP-capable client manage zones
 * and records in natural language, authenticated with a personal access
 * token. Every tool call runs as the token's owner under the normal RBAC,
 * validation and audit path - see `_server.ts` and `_dispatch.ts`.
 *
 * Stateless by design: each POST builds a fresh server + transport, answers
 * with plain JSON (no SSE stream to keep alive), and tears down. That keeps
 * the endpoint proxy-friendly and horizontally scalable; MCP clients that
 * want a session simply get none and retry statelessly, which the spec
 * allows.
 *
 * Only POST reaches the transport. The transport itself does NOT refuse the
 * other methods in stateless mode: for GET it opens a standalone SSE stream,
 * which this route then tore down before a byte was written, so clients saw
 * an empty 200 text/event-stream and reconnected about once a second (#229).
 * Every other method answers 405 with `Allow: POST` here, before auth, so a
 * looping client costs no Argon2 token check and no `lastUsedAt` write.
 * OPTIONS is exported for the same reason: Next's automatic OPTIONS would
 * otherwise advertise GET and DELETE in `Allow`. No CORS headers are sent -
 * the endpoint is for tokens, never for a browser page.
 *
 * Auth: bearer personal access tokens only. Browser sessions are refused
 * even when a cookie is present, so a page in the operator's browser can
 * never be turned into an MCP client by a third-party site.
 */

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { requireUser } from "@/lib/auth/require-user";
import { errorResponse } from "@/lib/http/error-response";
import { buildMcpServer } from "./_server";

const ALLOW = "POST, OPTIONS";

function unauthorized(message: string): Response {
  return Response.json(
    { error: message },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Bearer realm="PowerDNS-AuthAdmin MCP", error="invalid_token"',
        "Cache-Control": "no-store",
      },
    },
  );
}

function methodNotAllowed(): Response {
  return new Response(null, { status: 405, headers: { Allow: ALLOW } });
}

async function handle(request: Request): Promise<Response> {
  if (!request.headers.get("authorization") && !request.headers.get("x-api-key")) {
    return unauthorized(
      "Send a personal access token as `Authorization: Bearer pda_pat_…` (create one under Profile → API tokens).",
    );
  }

  let auth;
  try {
    auth = await requireUser();
  } catch (err) {
    return errorResponse(err, "mcp.auth.error");
  }
  if (auth.source !== "token") {
    return unauthorized(
      "The MCP endpoint accepts personal access tokens only, not browser sessions.",
    );
  }

  const server = buildMcpServer({ request, auth });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void transport.close();
  }
}

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: { Allow: ALLOW } });
}

// GET also covers HEAD: Next answers HEAD through the GET handler.
export function GET(): Response {
  return methodNotAllowed();
}

export function DELETE(): Response {
  return methodNotAllowed();
}

export function PUT(): Response {
  return methodNotAllowed();
}

export function PATCH(): Response {
  return methodNotAllowed();
}

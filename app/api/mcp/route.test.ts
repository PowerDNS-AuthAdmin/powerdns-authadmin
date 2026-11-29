import { beforeEach, describe, expect, it, vi } from "vitest";

// The route must never reach auth for a non-POST method (#229: a looping
// client cost an Argon2 check per request), so the auth module is a spy and
// the MCP server factory is stubbed out - the transport is not under test.
const { requireUser } = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser }));
vi.mock("./_server", () => ({ buildMcpServer: vi.fn() }));

import { DELETE, GET, OPTIONS, PATCH, POST, PUT } from "./route";

const URL = "http://localhost:3000/api/mcp";

describe("MCP route method handling", () => {
  beforeEach(() => {
    requireUser.mockReset();
  });

  it.each([
    ["GET", GET],
    ["DELETE", DELETE],
    ["PUT", PUT],
    ["PATCH", PATCH],
  ])("%s answers 405 with Allow and never touches auth", (_method, handler) => {
    const res = handler();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST, OPTIONS");
    expect(res.headers.has("access-control-allow-origin")).toBe(false);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("OPTIONS answers 204 with the same Allow and never touches auth", () => {
    const res = OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("allow")).toBe("POST, OPTIONS");
    expect(res.headers.has("access-control-allow-origin")).toBe(false);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("POST without a token answers 401 with a Bearer challenge before auth runs", async () => {
    const res = await POST(new Request(URL, { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer /);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("POST with a browser session, not a token, answers 401", async () => {
    requireUser.mockResolvedValue({ source: "session" });
    const res = await POST(
      new Request(URL, {
        method: "POST",
        headers: { authorization: "Bearer not-a-token", cookie: "session=abc" },
        body: "{}",
      }),
    );
    expect(res.status).toBe(401);
    expect(requireUser).toHaveBeenCalledTimes(1);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/personal access tokens only/);
  });
});

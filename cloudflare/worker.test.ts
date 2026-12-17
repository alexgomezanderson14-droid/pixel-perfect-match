import { describe, expect, it, vi } from "vitest";
import worker from "./worker";

function makeEnv(rows: Record<string, unknown>[] = []) {
  const first = vi.fn(async () => ({ ok: 1 }));
  const all = vi.fn(async () => ({ success: true, results: rows }));
  const prepare = vi.fn(() => ({
    bind: vi.fn().mockReturnThis(),
    first,
    all,
  }));
  return { env: { DB: { prepare } }, prepare, first, all };
}

describe("FestAlfàs Cloudflare API", () => {
  it("reports healthy when D1 responds", async () => {
    const { env } = makeEnv();
    const response = await worker.fetch(new Request("https://festalfas.test/api/health"), env as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", service: "festalfas-api" });
  });

  it("returns approved peñas only using the public query", async () => {
    const { env, prepare } = makeEnv([{ id: "p1", nombre: "Penya Exemple" }]);
    const response = await worker.fetch(new Request("https://festalfas.test/api/penyes"), env as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{ id: "p1", nombre: "Penya Exemple" }] });
    expect(prepare.mock.calls[0][0]).toContain("estado = 'aprobada'");
  });

  it("rejects write methods until verified authorization exists", async () => {
    const { env, prepare } = makeEnv();
    const response = await worker.fetch(
      new Request("https://festalfas.test/api/penyes", { method: "POST" }),
      env as never,
    );
    expect(response.status).toBe(405);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("returns not found for unknown API routes", async () => {
    const { env } = makeEnv();
    const response = await worker.fetch(new Request("https://festalfas.test/api/unknown"), env as never);
    expect(response.status).toBe(404);
  });
});

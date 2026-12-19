import { describe, expect, it } from "vitest";
import server from "./server";

function makeD1() {
  const content = new Map<string, string>();
  const prepare = (sql: string) => {
    let values: unknown[] = [];
    const statement = {
      bind(...args: unknown[]) { values = args; return statement; },
      async run() {
        if (sql.startsWith("INSERT INTO site_content")) {
          content.set(String(values[0]), String(values[1]));
        }
        return { success: true };
      },
      async first<T>() {
        if (sql.includes("SELECT valor FROM site_content")) {
          const value = content.get(String(values[0]));
          return (value === undefined ? null : { valor: value }) as T | null;
        }
        return null as T | null;
      },
      async all<T>() {
        if (sql.includes("FROM site_content")) {
          return { results: [...content.entries()].map(([clave, valor]) => ({ clave, valor })) as T[] };
        }
        return { results: [] as T[] };
      },
    };
    return statement;
  };
  return { prepare };
}

const env = () => ({
  DB: makeD1(),
  FESTALFAS_ADMIN_PASSWORD: "test-admin-password",
  FESTALFAS_SESSION_SECRET: "test-session-secret-with-enough-entropy",
});

async function login(runtime: ReturnType<typeof env>) {
  const response = await server.fetch(
    new Request("https://festalfas.test/api/admin-login", {
      method: "POST",
      headers: { origin: "https://festalfas.test", "content-type": "application/json" },
      body: JSON.stringify({ email: "alexgomezanderson14@gmail.com", password: "test-admin-password" }),
    }),
    runtime as never,
    {} as never,
  );
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  expect(cookie).toContain("festalfas_admin_session=");
  return cookie as string;
}

describe("Cloudflare admin persistence", () => {
  it("authenticates the admin without Supabase and issues a secure session cookie", async () => {
    const runtime = env();
    const cookie = await login(runtime);
    const response = await server.fetch(
      new Request("https://festalfas.test/api/admin-session", { headers: { cookie } }),
      runtime as never,
      {} as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authenticated: true, email: "alexgomezanderson14@gmail.com" });
  });

  it("writes news to D1, reads it back, and refuses to report success without persistence", async () => {
    const runtime = env();
    const cookie = await login(runtime);
    const news = JSON.stringify([{ id: "test-news", titulo: "Noticia de prueba", publicado: true }]);
    const write = await server.fetch(
      new Request("https://festalfas.test/api/admin-data", {
        method: "POST",
        headers: { origin: "https://festalfas.test", cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "save-content", values: [{ clave: "noticias_json", valor: news }] }),
      }),
      runtime as never,
      {} as never,
    );
    expect(write.status).toBe(200);
    expect(await write.json()).toMatchObject({ ok: true, verified: true, count: 1 });

    const read = await server.fetch(
      new Request("https://festalfas.test/api/admin-data", { headers: { cookie } }),
      runtime as never,
      {} as never,
    );
    expect(read.status).toBe(200);
    const data = await read.json() as { site_content: Array<{ clave: string; valor: string }> };
    expect(data.site_content.find((row) => row.clave === "noticias_json")?.valor).toBe(news);
  });

  it("rejects incorrect admin credentials", async () => {
    const runtime = env();
    const response = await server.fetch(
      new Request("https://festalfas.test/api/admin-login", {
        method: "POST",
        headers: { origin: "https://festalfas.test", "content-type": "application/json" },
        body: JSON.stringify({ email: "alexgomezanderson14@gmail.com", password: "incorrect" }),
      }),
      runtime as never,
      {} as never,
    );
    expect(response.status).toBe(401);
  });
});

/**
 * FestAlfàs — Cloudflare Worker API
 *
 * Read-only public API foundation. Mutations are intentionally not exposed
 * until verified authentication and per-peña authorization are implemented.
 */

export interface Env {
  DB: D1Database;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, "cache-control": "no-store", ...extraHeaders },
  });
}

function isSafeMethod(method: string) {
  return method === "GET" || method === "HEAD";
}

async function listRows<T>(db: D1Database, sql: string): Promise<T[]> {
  const result = await db.prepare(sql).all<T>();
  if (!result.success) throw new Error("Database query failed");
  return result.results;
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (!isSafeMethod(request.method)) {
    return json({ error: "Method not allowed" }, 405, { allow: "GET, HEAD" });
  }

  if (path === "/api/health") {
    try {
      await env.DB.prepare("SELECT 1 AS ok").first();
      return json({ status: "ok", service: "festalfas-api" });
    } catch {
      return json({ status: "unavailable", service: "festalfas-api" }, 503);
    }
  }

  try {
    if (path === "/api/penyes") {
      const rows = await listRows(
        env.DB,
        `SELECT id, nombre, direccion, lat, lng, foto_url, tipo_musica,
                informacion, instagram, tiene_evento, estado, created_at
         FROM penyes
         WHERE estado = 'aprobada'
         ORDER BY nombre COLLATE NOCASE ASC`,
      );
      return json({ data: rows }, 200, { "cache-control": "public, max-age=60, stale-while-revalidate=300" });
    }

    if (path === "/api/actos") {
      const rows = await listRows(
        env.DB,
        `SELECT id, dia, hora, titulo, descripcion, tipo, lugar, lat, lng,
                imagen_url, publicado, created_at
         FROM actos
         WHERE publicado = 1
         ORDER BY dia ASC, hora ASC`,
      );
      return json({ data: rows }, 200, { "cache-control": "public, max-age=60, stale-while-revalidate=300" });
    }

    if (path === "/api/eventos") {
      const rows = await listRows(
        env.DB,
        `SELECT id, penya_id, titulo, descripcion, dia, hora, lugar, lat, lng,
                imagen_url, publicado, created_at
         FROM eventos
         WHERE publicado = 1
         ORDER BY dia ASC, hora ASC`,
      );
      return json({ data: rows }, 200, { "cache-control": "public, max-age=60, stale-while-revalidate=300" });
    }

    return json({ error: "Not found" }, 404);
  } catch {
    return json({ error: "No se ha podido consultar la información." }, 503);
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env);
  },
};

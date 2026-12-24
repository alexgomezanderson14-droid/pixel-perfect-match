import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};


type NewsRow = { id: string; titulo: string; resumen: string | null; imagen_url: string | null; publicado: number | boolean };
type D1Database = { prepare: (query: string) => { bind: (...values: unknown[]) => { first: <T>() => Promise<T | null>; all: <T>() => Promise<{ results?: T[] }>; run: () => Promise<unknown> }; all: <T>() => Promise<{ results?: T[] }>; run: () => Promise<unknown> }; };
type CloudflareEnv = { DB?: D1Database; FESTALFAS_ADMIN_EMAILS?: string; FESTALFAS_ADMIN_PASSWORD?: string; FESTALFAS_SESSION_SECRET?: string } & B2Env;


type B2Env = {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  B2_APPLICATION_KEY_ID?: string;
  B2_APPLICATION_KEY?: string;
  B2_BUCKET_ID?: string;
  B2_BUCKET_NAME?: string;
};
type B2Authorization = {
  authorizationToken: string;
  apiUrl: string;
  downloadUrl: string;
  bucketId: string;
  bucketName: string;
};
let cachedB2Authorization: { value: B2Authorization; expiresAt: number } | null = null;

async function authorizeB2(env: CloudflareEnv & B2Env): Promise<B2Authorization> {
  if (cachedB2Authorization && cachedB2Authorization.expiresAt > Date.now()) return cachedB2Authorization.value;
  if (!env.B2_APPLICATION_KEY_ID || !env.B2_APPLICATION_KEY) {
    throw new Error("El almacenamiento de archivos no está configurado en Cloudflare.");
  }
  const credentials = btoa(env.B2_APPLICATION_KEY_ID + ":" + env.B2_APPLICATION_KEY);
  const response = await fetch("https://api.backblazeb2.com/b2api/v4/b2_authorize_account", {
    headers: { Authorization: "Basic " + credentials },
  });
  if (!response.ok) throw new Error("No se pudo autenticar con el almacenamiento de archivos.");
  const data = await response.json() as {
    authorizationToken: string;
    apiInfo?: { storageApi?: { apiUrl?: string; downloadUrl?: string; allowed?: { buckets?: Array<{ id?: string; name?: string | null }> } } };
  };
  const apiUrl = data.apiInfo?.storageApi?.apiUrl;
  const downloadUrl = data.apiInfo?.storageApi?.downloadUrl;
  const allowedBuckets = data.apiInfo?.storageApi?.allowed?.buckets ?? [];
  const bucket = allowedBuckets.find((item) => item.name === env.B2_BUCKET_NAME) ?? allowedBuckets[0];
  const bucketId = env.B2_BUCKET_ID || bucket?.id;
  const bucketName = env.B2_BUCKET_NAME || bucket?.name || undefined;
  if (!data.authorizationToken || !apiUrl || !downloadUrl || !bucketId || !bucketName) {
    throw new Error("No se ha podido identificar el bucket B2 autorizado para esta clave.");
  }
  const value = { authorizationToken: data.authorizationToken, apiUrl, downloadUrl, bucketId, bucketName };
  cachedB2Authorization = { value, expiresAt: Date.now() + 23 * 60 * 60 * 1000 };
  return value;
}

const ADMIN_SESSION_COOKIE = "festalfas_admin_session";
const DEFAULT_ADMIN_EMAILS = ["alexgomezanderson14@gmail.com", "gomezandersonalex@gmail.com"];
const ADMIN_SESSION_SECONDS = 8 * 60 * 60;
const encoder = new TextEncoder();

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function hmacSha256(value: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}
async function equalSecret(left: string, right: string): Promise<boolean> {
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", encoder.encode(left)), crypto.subtle.digest("SHA-256", encoder.encode(right))]);
  const aa = new Uint8Array(a), bb = new Uint8Array(b);
  let difference = 0;
  for (let index = 0; index < aa.length; index++) difference |= aa[index] ^ bb[index];
  return difference === 0;
}
function adminEmails(env: CloudflareEnv): string[] {
  return (env.FESTALFAS_ADMIN_EMAILS || DEFAULT_ADMIN_EMAILS.join(",")).split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
}
async function createAdminSessionCookie(email: string, env: CloudflareEnv): Promise<string> {
  if (!env.FESTALFAS_SESSION_SECRET) throw new Error("Falta configurar FESTALFAS_SESSION_SECRET en Cloudflare.");
  const payload = encodeBase64Url(encoder.encode(JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS })));
  const signature = encodeBase64Url(await hmacSha256(payload, env.FESTALFAS_SESSION_SECRET));
  return ADMIN_SESSION_COOKIE + "=" + payload + "." + signature + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + ADMIN_SESSION_SECONDS;
}
async function getAdminSessionEmail(request: Request, env: CloudflareEnv): Promise<string | null> {
  if (!env.FESTALFAS_SESSION_SECRET) return null;
  const cookie = (request.headers.get("cookie") || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(ADMIN_SESSION_COOKIE + "="));
  if (!cookie) return null;
  const token = cookie.slice(ADMIN_SESSION_COOKIE.length + 1);
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return null;
  const payload = token.slice(0, separator), signature = token.slice(separator + 1);
  try {
    const expected = encodeBase64Url(await hmacSha256(payload, env.FESTALFAS_SESSION_SECRET));
    if (!(await equalSecret(signature, expected))) return null;
    const session = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as { email?: string; exp?: number };
    const email = String(session.email || "").trim().toLowerCase();
    if (!email || !Number.isFinite(session.exp) || Number(session.exp) <= Math.floor(Date.now() / 1000)) return null;
    return adminEmails(env).includes(email) ? email : null;
  } catch { return null; }
}
async function isAuthorizedAdminUpload(request: Request, env: CloudflareEnv): Promise<boolean> {
  return Boolean(await getAdminSessionEmail(request, env));
}


async function getAuthenticatedSupabaseUser(request: Request, env: CloudflareEnv): Promise<{id:string;email?:string}|null> {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;
  const token = authorization.slice("Bearer ".length).trim();
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || request.headers.get("apikey") || "";
  if (!token || !publishableKey) return null;
  let tokenIssuerUrl = "";
  try {
    const payloadPart = token.split(".")[1];
    if (payloadPart) {
      const normalized = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))) as { iss?: string };
      const match = String(payload.iss || "").match(/^(https:\/\/[^/]+)\/auth\/v1\/?$/i);
      if (match) tokenIssuerUrl = match[1];
    }
  } catch { return null; }
  const configuredUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || "";
  const supabaseUrl = configuredUrl || tokenIssuerUrl;
  if (!supabaseUrl || (tokenIssuerUrl && configuredUrl && new URL(configuredUrl).origin !== new URL(tokenIssuerUrl).origin)) return null;
  try {
    const response = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: publishableKey, Authorization: authorization },
    });
    if (!response.ok) return null;
    const user = await response.json() as { id?:string; email?:string };
    return user.id ? { id:user.id, email:user.email } : null;
  } catch { return null; }
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

async function handleB2Request(request: Request, env: CloudflareEnv & B2Env): Promise<Response | null> {
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/api/media/upload") {
    const origin = request.headers.get("origin");
    if (!origin || origin !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!(request.headers.get("content-type") ?? "").includes("multipart/form-data")) return jsonResponse({ error: "Formato de envío no válido." }, 415);
    try {
      const form = await request.formData();
      const file = form.get("file");
      const folder = form.get("folder");
      if (!(file instanceof File) || typeof folder !== "string") return jsonResponse({ error: "Falta el archivo o la carpeta." }, 400);
      const validFolder = folder === "penyes" || folder === "eventos" || folder === "actuaciones" || folder === "noticias" || folder === "site" || /^penyes\/(?:perfiles|tarjetas|galeria)\/[a-zA-Z0-9_-]{1,100}$/.test(folder);
      if (!validFolder) return jsonResponse({ error: "Carpeta de destino no válida." }, 400);
      const adminOnlyFolder = folder === "actuaciones" || folder === "noticias" || folder === "site" || (folder.startsWith("penyes/perfiles/") || folder.startsWith("penyes/tarjetas/"));
      if (adminOnlyFolder && !(await isAuthorizedAdminUpload(request, env))) return jsonResponse({ error: "Necesitas iniciar sesión con la cuenta administradora para subir este archivo." }, 401);
      const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/ogg": "ogg" };
      const extension = extensions[file.type];
      if (!extension) return jsonResponse({ error: "Formato no admitido. Usa JPG, PNG, WEBP, MP4, WEBM, OGG o MOV." }, 415);
      const isVideo = file.type.startsWith("video/");
      const maxBytes = isVideo ? 100 * 1024 * 1024 : 5 * 1024 * 1024;
      if (isVideo && !adminOnlyFolder) return jsonResponse({ error: "La subida de vídeos está reservada al administrador." }, 403);
      if (file.size <= 0 || file.size > maxBytes) return jsonResponse({ error: isVideo ? "El vídeo no puede superar los 100 MB." : "La imagen no puede superar los 5 MB." }, 413);

      // Si Backblaze no está configurado, subir al bucket público "penyes"
      // de Supabase desde el servidor. Así el panel con sesión Cloudflare no
      // depende de una sesión Supabase en el navegador.
      if (!env.B2_APPLICATION_KEY_ID || !env.B2_APPLICATION_KEY) {
        const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\\/$/, "");
        const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
        if (!supabaseUrl || !publishableKey) return jsonResponse({ error: "No está configurado el almacenamiento de imágenes. Faltan las variables públicas de Supabase en Cloudflare." }, 503);
        const path = folder + "/" + crypto.randomUUID() + "." + extension;
        const encodedPath = path.split("/").map(encodeURIComponent).join("/");
        const headers = new Headers({ apikey: publishableKey, "Content-Type": file.type, "Cache-Control": "3600", "x-upsert": "false" });
        // Las claves sb_publishable_* son opacas y no son JWT; las claves anon
        // antiguas sí se envían también como Bearer.
        if (!publishableKey.startsWith("sb_publishable_")) headers.set("Authorization", "Bearer " + publishableKey);
        const stored = await fetch(supabaseUrl + "/storage/v1/object/penyes/" + encodedPath, { method: "POST", headers, body: await file.arrayBuffer() });
        if (!stored.ok) {
          const detail = await stored.text().catch(() => "");
          console.error("[Supabase storage upload]", stored.status, detail.slice(0, 1000));
          return jsonResponse({ error: "Supabase no ha aceptado la imagen (" + stored.status + "). Comprueba los permisos de subida del bucket penyes." }, 502);
        }
        const publicBase = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || "").replace(/\\/$/, "");
        return jsonResponse({ path, url: publicBase + "/storage/v1/object/public/penyes/" + encodedPath });
      }

      const authorization = await authorizeB2(env);
      const uploadUrlResponse = await fetch(authorization.apiUrl + "/b2api/v4/b2_get_upload_url?bucketId=" + encodeURIComponent(authorization.bucketId), {
        headers: { Authorization: authorization.authorizationToken },
      });
      if (!uploadUrlResponse.ok) throw new Error("No se pudo preparar la subida del archivo.");
      const uploadInfo = await uploadUrlResponse.json() as { uploadUrl?: string; authorizationToken?: string };
      if (!uploadInfo.uploadUrl || !uploadInfo.authorizationToken) throw new Error("La dirección de subida no es válida.");

      const bytes = await file.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-1", bytes);
      const sha1 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const path = folder + "/" + crypto.randomUUID() + "." + extension;
      const uploaded = await fetch(uploadInfo.uploadUrl, {
        method: "POST",
        headers: {
          Authorization: uploadInfo.authorizationToken,
          "X-Bz-File-Name": path.split("/").map(encodeURIComponent).join("/"),
          "Content-Type": file.type,
          "Content-Length": String(bytes.byteLength),
          "X-Bz-Content-Sha1": sha1,
        },
        body: bytes,
      });
      if (!uploaded.ok) {
        cachedB2Authorization = null;
        throw new Error("Backblaze no ha aceptado el archivo. Comprueba los permisos de la clave y vuelve a intentarlo.");
      }
      const mediaUrl = new URL("/media/" + path.split("/").map(encodeURIComponent).join("/"), url.origin).toString();
      return jsonResponse({ path, url: mediaUrl });
    } catch (error) {
      console.error("[B2 upload]", error);
      return jsonResponse({ error: error instanceof Error ? error.message : "No se pudo subir el archivo." }, 500);
    }
  }

  if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/media/")) {
    try {
      const path = url.pathname.slice("/media/".length).split("/").map((part) => decodeURIComponent(part)).join("/");
      if (!path || path.split("/").some((part) => !part || part === "." || part === ".." || part.includes("\\"))) return new Response("Archivo no encontrado", { status: 404 });
      const authorization = await authorizeB2(env);
      const fileUrl = authorization.downloadUrl.replace(/\/$/, "") + "/file/" + encodeURIComponent(authorization.bucketName) + "/" + path.split("/").map(encodeURIComponent).join("/");
      const headers = new Headers({ Authorization: authorization.authorizationToken });
      const range = request.headers.get("range");
      if (range) headers.set("Range", range);
      const fileResponse = await fetch(fileUrl, { method: request.method, headers });
      if (!fileResponse.ok) return new Response(fileResponse.status === 404 ? "Archivo no encontrado" : "No se pudo recuperar el archivo", { status: fileResponse.status });
      const responseHeaders = new Headers();
      for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
        const value = fileResponse.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      responseHeaders.set("cache-control", "public, max-age=86400, stale-while-revalidate=604800");
      responseHeaders.set("x-content-type-options", "nosniff");
      return new Response(request.method === "HEAD" ? null : fileResponse.body, { status: fileResponse.status, headers: responseHeaders });
    } catch (error) {
      console.error("[B2 download]", error);
      return new Response("Almacenamiento no disponible", { status: 503 });
    }
  }
  return null;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function isSocialCrawler(userAgent: string): boolean {
  return /facebookexternalhit|facebot|whatsapp|telegrambot|twitterbot|linkedinbot|slackbot|discordbot|pinterest|vkshare|skypeuripreview/i.test(userAgent);
}

// Los registros originales ya se recuperan desde el catálogo histórico migrado a D1.
// Se desactiva la antigua semilla vacía que recreaba 26 peñas sin coordenadas ni logos.
const ORIGINAL_PENYES: ReadonlyArray<readonly [string, string]> = [];

let publicSeedPromise: Promise<void> | null = null;


const LEGACY_PENYA_RECOVERY = {
  penyaId: "3ba162b1-9708-4641-a2fc-5aecb1897ab8",
  awards: [{"id":"c50b902f-1f66-441f-bf23-30e89e8d425b","penya_id":"87f2c755-b4bb-40f8-9ef7-520acbda70cf","year":2026,"competition":"Paellas Mig Any","position":1,"created_at":"2026-11-21T11:34:15.558Z","penya_name":"Els 4 Gats"},{"id":"20a6c2de-3089-460f-ae03-dd078318989e","penya_id":"f5c0cd1b-14ef-4a88-9a85-13ff96dd9179","year":2026,"competition":"Paellas Mig Any","position":2,"created_at":"2026-11-21T11:34:37.711Z","penya_name":"DESPOPATS"},{"id":"ed8a6a6d-e1e4-4ef6-9a08-29a46e4825e2","penya_id":"9bc9526b-92b5-4576-bd97-67e08eeee9c3","year":2026,"competition":"Paellas Mig Any","position":3,"created_at":"2026-11-21T11:35:11.312Z","penya_name":"La Clau"},{"id":"d4cce11f-c452-4862-be7f-29c0bb87dce9","penya_id":"dd706139-b425-4c67-8811-ddc1844601a6","year":2026,"competition":"Paellas l’Albir","position":1,"created_at":"2026-11-21T11:35:27.272Z","penya_name":"Reflotats"},{"id":"87ae32bc-e870-47b7-b500-675ff04a9806","penya_id":"3ba162b1-9708-4641-a2fc-5aecb1897ab8","year":2026,"competition":"Paellas l’Albir","position":2,"created_at":"2026-11-21T11:35:36.801Z","penya_name":"Enredats"},{"id":"2ca89a23-95ce-4c76-9a4e-e033abadbc03","penya_id":"d6eefaa2-e0be-46c0-ae41-ddb9400d8329","year":2026,"competition":"Paellas l’Albir","position":3,"created_at":"2026-11-21T11:35:57.713Z","penya_name":"El Descontrol"},{"id":"482654bb-dd4b-435e-8a05-13640f22f99c","penya_id":"526f2fc0-6328-443c-a1b8-3c2939572639","year":2026,"competition":"Desfile del Humor","position":1,"created_at":"2026-11-21T11:36:22.978Z","penya_name":"Guirigall"},{"id":"079c5f8f-788f-4e55-a155-a0c7f9967ba6","penya_id":"9bc9526b-92b5-4576-bd97-67e08eeee9c3","year":2026,"competition":"Desfile del Humor","position":2,"created_at":"2026-11-21T11:36:35.314Z","penya_name":"La Clau"},{"id":"d775e37b-2910-48be-8752-75ec2ad07324","penya_id":"3ba162b1-9708-4641-a2fc-5aecb1897ab8","year":2026,"competition":"Desfile del Humor","position":3,"created_at":"2026-11-21T11:36:46.530Z","penya_name":"Enredats"},{"id":"9ac49dab-5052-42f3-9d10-6d91e382c291","penya_id":"1c61ce5d-4052-4a03-92ee-c65871670bea","year":2026,"competition":"Desfile del Humor","position":4,"created_at":"2026-11-21T11:37:00.739Z","penya_name":"Castanyeta Mal de Cap"},{"id":"a256d8de-5436-4a48-9084-82eddd16a220","penya_id":"8454f996-5220-46c5-b901-866e4f8759ef","year":2026,"competition":"Desfile del Humor","position":5,"created_at":"2026-11-21T11:37:10.851Z","penya_name":"Això ho pague jo!"},{"id":"081c4163-774f-4292-ba8d-014b8dbee417","penya_id":"08eeebda-0440-45af-a367-ef6702946fb3","year":2026,"competition":"Desfile del Humor","position":6,"created_at":"2026-11-21T11:37:37.332Z","penya_name":"Inducciò"},{"id":"aa2f0176-3d2e-4cb3-8cc7-136efce71909","penya_id":"7162f231-622d-4565-8ebb-a94cadda3aef","year":2026,"competition":"Desfile del Humor","position":7,"created_at":"2026-11-21T11:37:51.788Z","penya_name":"El Mussol Matiner"},{"id":"7a4b238e-c9e5-4d8e-ac6a-82afde0ae633","penya_id":"46ef766c-894a-46e3-b30b-1019a6292873","year":2026,"competition":"Desfile del Humor","position":8,"created_at":"2026-11-21T11:38:08.900Z","penya_name":"Pensat i fet"},{"id":"c5146458-35f4-4450-b763-dda10fd6bdc9","penya_id":"dd706139-b425-4c67-8811-ddc1844601a6","year":2026,"competition":"Desfile del Humor","position":9,"created_at":"2026-11-21T11:38:26.005Z","penya_name":"Reflotats"},{"id":"3ff5138d-fb60-4a96-821e-23e23792a438","penya_id":"9bc9526b-92b5-4576-bd97-67e08eeee9c3","year":2026,"competition":"Paellas Fiestas del Santísimo Cristo y Jubileo","position":1,"created_at":"2026-11-21T12:02:12.917Z"},{"id":"c984f0a9-4a77-45c2-9c26-fae46cd8c29e","penya_id":"3ba162b1-9708-4641-a2fc-5aecb1897ab8","year":2026,"competition":"Paellas Fiestas del Santísimo Cristo y Jubileo","position":2,"created_at":"2026-11-21T12:02:23.957Z","penya_name":"Enredats"},{"id":"2f13d0d3-f61f-45f8-a4ef-cea59658cc52","penya_id":"87101fcf-5c02-4d3e-86e9-4552e78ac192","year":2026,"competition":"Paellas Fiestas del Santísimo Cristo y Jubileo","position":3,"created_at":"2026-11-21T12:02:31.565Z"},{"id":"eff3163e-1c5b-489d-b0b6-fc29348cd79e","penya_id":"8f1f26f1-333d-4910-8da2-51bdbd99c81e","year":2026,"competition":"Playbacks","position":1,"created_at":"2026-11-21T12:04:22.929Z"},{"id":"a5e0d392-e3bb-4dec-85ab-b485ebf0eb80","penya_id":"3ba162b1-9708-4641-a2fc-5aecb1897ab8","year":2026,"competition":"Playbacks","position":2,"created_at":"2026-11-21T12:04:32.264Z","penya_name":"Enredats"},{"id":"2eae0228-1f08-4c75-b299-552dda69ec8f","penya_id":"ccee7d83-11ed-4386-bb1e-6b02061515a3","year":2026,"competition":"Playbacks","position":3,"created_at":"2026-11-21T12:04:45.457Z"},{"id":"b69731e0-6eba-492c-8eed-a5acb1897ab8","penya_id":"8fac7ca5-1050-4978-b608-831c06dea349","year":2026,"competition":"Playbacks","position":4,"created_at":"2026-11-21T12:04:57.105Z"},{"id":"01c34fa0-a2f6-4322-80cc-d68af20cd891","penya_id":"9bc9526b-92b5-4576-bd97-67e08eeee9c3","year":2026,"competition":"Playbacks","position":5,"created_at":"2026-11-21T12:05:13.074Z"}],
  omitted: ["award-2026-15","award-2026-14","award-2026-13","award-2026-12","award-2026-11","award-2026-10","award-2026-9","award-2026-6","award-2026-3","award-2026-8","award-2026-5","award-2026-2","award-2026-7","award-2026-4","award-2026-1"],
  insignias: {"cuadrada_1":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/9c54931e-f275-4623-8a40-6fe88265a911.png","path":"site/9c54931e-f275-4623-8a40-6fe88265a911.png","name":"1cuadrado-Photoroom.png","halo":"#e550f2"},"cuadrada_2":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/0fcb7b01-f7b5-40e8-86b1-a21121a5d781.png","path":"site/0fcb7b01-f7b5-40e8-86b1-a21121a5d781.png","name":"2cuadrado-Photoroom.png","halo":"#19ccde"},"cuadrada_3":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/6dfdacf3-eb06-4bf6-af3e-4c8c49139b30.png","path":"site/6dfdacf3-eb06-4bf6-af3e-4c8c49139b30.png","name":"3cuadrado-Photoroom.png","halo":"#f50e04"},"playback_1":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/fe1104c6-dc37-44e9-9a9f-e26f0dc91198.png","path":"site/fe1104c6-dc37-44e9-9a9f-e26f0dc91198.png","name":"1playback-Photoroom.png","halo":"#2deae7"},"playback_2":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/e915f1ac-d2d7-4fa4-aacd-ef5c6a6172a8.png","path":"site/e915f1ac-d2d7-4fa4-aacd-ef5c6a6172a8.png","name":"2plqayback-Photoroom.png","halo":"#3c74f0"},"playback_3":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/aaa51317-524e-4f60-82f2-8f9a32a26d24.png","path":"site/aaa51317-524e-4f60-82f2-8f9a32a26d24.png","name":"3playback-Photoroom.png","halo":"#1ec638"},"playback_4":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/a09411b9-21b5-46fc-b2d0-edfe74a58ea6.png","path":"site/a09411b9-21b5-46fc-b2d0-edfe74a58ea6.png","name":"4playback-Photoroom.png","halo":"#fb8709"},"playback_5":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/5ab95830-0d9e-4068-88b0-a9cff47137f2.png","path":"site/5ab95830-0d9e-4068-88b0-a9cff47137f2.png","name":"5playback-Photoroom.png","halo":"#f53ae4"},"redonda_9":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/7301d94a-df0e-43c5-a8c5-277dd3e59dd8.png","path":"site/7301d94a-df0e-43c5-a8c5-277dd3e59dd8.png","name":"9redondo-Photoroom.png","halo":"#84eb03"},"redonda_8":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/dbaa66e8-da86-4385-968e-e873cd1530ff.png","path":"site/dbaa66e8-da86-4385-968e-e873cd1530ff.png","name":"8redondo-Photoroom.png","halo":"#5992f0"},"redonda_7":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/d0295ff9-5ba9-42a5-b414-7f35abd9cc5c.png","path":"site/d0295ff9-5ba9-42a5-b414-7f35abd9cc5c.png","name":"7redondo-Photoroom.png","halo":"#faa70c"},"redonda_6":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/dbb0abc5-c23d-4218-b122-1d9f5fd669cf.png","path":"site/dbb0abc5-c23d-4218-b122-1d9f5fd669cf.png","name":"6redondo-Photoroom.png","halo":"#0bf5f4"},"redonda_5":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/3831b6e3-22b8-40ea-850f-f912ca97adc0.png","path":"site/3831b6e3-22b8-40ea-850f-f912ca97adc0.png","name":"5redondo-Photoroom.png","halo":"#f839f2"},"redonda_4":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/ec0e347a-4b57-4fed-be9c-ed19b0133d00.png","path":"site/ec0e347a-4b57-4fed-be9c-ed19b0133d00.png","name":"4redondo-Photoroom.png","halo":"#ef252b"},"redonda_3":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/5e5c85c7-98c9-43e1-85c8-b3df690be515.png","path":"site/5e5c85c7-98c9-43e1-85c8-b3df690be515.png","name":"3redondo-Photoroom.png","halo":"#ef9b44"},"redonda_2":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/c0a7e293-7f43-432c-bb00-df6c90ba73f9.png","path":"site/c0a7e293-7f43-432c-bb00-df6c90ba73f9.png","name":"2redondo-Photoroom.png","halo":"#dddcda"},"redonda_1":{"url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/6e163ae2-667c-44a1-8c32-db377a946796.png","path":"site/6e163ae2-667c-44a1-8c32-db377a946796.png","name":"1redondo-Photoroom.png","halo":"#f1d273"}},
  noAwardsImage: "https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/site/45d9f280-b75d-455a-b8a6-70364b5c8738.png",
  noAwardsScale: "100",
  photos: [{"id":"a0c8a60d-60ae-42b9-ab93-9463dbfc1176","url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/penyes/perfiles/3ba162b1-9708-4641-a2fc-5aecb1897ab8/f4a7ba56-ae30-4401-a255-be3bc2d20e2d.jpg","descripcion":"","destacada":0,"visible":1,"created_at":"2026-11-20 17:28:34.712793+00"},{"id":"fd30bccf-d7f9-4044-bb29-2ccf0c515c81","url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/penyes/perfiles/3ba162b1-9708-4641-a2fc-5aecb1897ab8/ecfbe3a8-5c7a-4662-8bc4-c8888435d25f.jpg","descripcion":"","destacada":1,"visible":1,"created_at":"2026-11-20 17:28:34.712793+00"},{"id":"73cf0aea-0e4b-4acd-ad7b-b9012506d389","url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/penyes/perfiles/3ba162b1-9708-4641-a2fc-5aecb1897ab8/30094e76-25d4-4971-a363-97c2893c538c.jpg","descripcion":"","destacada":1,"visible":1,"created_at":"2026-11-20 17:28:34.712793+00"},{"id":"2ce5c457-eba7-4da3-ae0b-453026939897","url":"https://c--659e31c1-29f1-40d5-946f-6d0473fa4f99-prod.lovable.cloud/storage/v1/object/public/penyes/penyes/perfiles/3ba162b1-9708-4641-a2fc-5aecb1897ab8/aeab0073-c92f-432a-8971-14d2a4d1b862.jpg","descripcion":"","destacada":1,"visible":1,"created_at":"2026-11-20 17:28:34.712793+00"}],
} as const;

async function restoreLegacyPenyaContent(db: D1Database): Promise<void> {
  const legacy = LEGACY_PENYA_RECOVERY;
  const existingPenya = await db.prepare("SELECT id FROM penyes WHERE id=? OR lower(nombre)=lower(?) LIMIT 1").bind(legacy.penyaId, "Enredats").first<{ id: string }>();
  const penyaId = existingPenya?.id || legacy.penyaId;
  await db.prepare("INSERT OR IGNORE INTO penyes (id,nombre,direccion,lat,lng,foto_url,tipo_musica,informacion,estado,instagram,tiene_evento,miembros_actuales) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(penyaId,"Enredats","carrer gabriel miro. 13",38.5776153936773,-0.0995807021506891,legacy.photos[0].url,"Variada","","aprobada","",0,25).run();
  await db.prepare("UPDATE penyes SET direccion=CASE WHEN direccion IS NULL OR trim(direccion)='' THEN ? ELSE direccion END,lat=COALESCE(lat,?),lng=COALESCE(lng,?),foto_url=CASE WHEN foto_url IS NULL OR trim(foto_url)='' OR foto_url='9a6b1485-3adb-4144-ab64-0b0e16312686.jpg' THEN ? ELSE foto_url END,tipo_musica=CASE WHEN tipo_musica IS NULL OR trim(tipo_musica)='' THEN 'Variada' ELSE tipo_musica END,miembros_actuales=COALESCE(miembros_actuales,25) WHERE id=?")
    .bind("carrer gabriel miro. 13",38.5776153936773,-0.0995807021506891,legacy.photos[0].url,penyaId).run();
  for (const photo of legacy.photos) {
    await db.prepare("INSERT OR IGNORE INTO penya_fotos (id,penya_id,url,descripcion,destacada,visible,created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(photo.id,penyaId,photo.url,photo.descripcion,photo.destacada,photo.visible,photo.created_at).run();
  }
  const storedRows = await db.prepare("SELECT clave,valor FROM site_content WHERE clave IN ('penyes_premios_json','penyes_premios_omitidos_json','penyes_insignias_json','premios_sin_premios_imagen_url','premios_sin_premios_imagen_scale')").all<{ clave: string; valor: string }>();
  const stored = new Map((storedRows.results ?? []).map(row => [row.clave, row.valor]));
  const parseStored = <T,>(raw: string | undefined, fallback: T): T => {
    try { return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
  };
  // Los premios son contenido editable: nunca se deben volver a sembrar desde
  // el respaldo histórico, porque una eliminación explícita debe ser definitiva.
  // Se conservan intactos los valores actuales de premios y omisiones en D1.
  const currentInsignias = parseStored<Record<string, unknown>>(stored.get("penyes_insignias_json"), {});
  const mergedInsignias = { ...legacy.insignias, ...currentInsignias };
  const content = [
    ["penyes_insignias_json", JSON.stringify(mergedInsignias)],
    ["premios_sin_premios_imagen_url", stored.get("premios_sin_premios_imagen_url") || legacy.noAwardsImage],
    ["premios_sin_premios_imagen_scale", stored.get("premios_sin_premios_imagen_scale") || legacy.noAwardsScale],
  ] as const;
  for (const [key,value] of content) {
    if (stored.get(key) !== value) {
      await db.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(key,value).run();
    }
  }
}

async function ensureOriginalPenyes(db: D1Database): Promise<void> {
  if (!publicSeedPromise) {
    publicSeedPromise = (async () => {
      // La aplicación debe poder arrancar en una D1 recién enlazada sin depender
      // de que se haya aplicado manualmente el esquema propuesto de migraciones.
      await db.prepare("CREATE TABLE IF NOT EXISTS penyes (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, direccion TEXT, lat REAL, lng REAL, foto_url TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, tipo_musica TEXT NOT NULL DEFAULT 'Variada', informacion TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT 'aprobada', instagram TEXT, email TEXT, tiene_evento INTEGER NOT NULL DEFAULT 0, acepta_visitas INTEGER NOT NULL DEFAULT 0, miembros_actuales INTEGER)").run();
      const tableInfo = await db.prepare("PRAGMA table_info(penyes)").all<{ name: string }>();
      const columns = new Set((tableInfo.results ?? []).map((column) => column.name));
      // Compatibilidad con bases D1 creadas con versiones anteriores del esquema.
      // El endpoint público y el alta inicial utilizan estas columnas; si falta una,
      // la consulta completa fallaba y dejaba sin cargar también el contenido del mapa.
      const requiredColumns: Array<[string, string]> = [
        ["instagram", "TEXT"],
        ["email", "TEXT"],
        ["tiene_evento", "INTEGER NOT NULL DEFAULT 0"],
        ["acepta_visitas", "INTEGER NOT NULL DEFAULT 0"],
        ["miembros_actuales", "INTEGER"],
      ];
      for (const [name, definition] of requiredColumns) {
        if (!columns.has(name)) {
          await db.prepare(`ALTER TABLE penyes ADD COLUMN ${name} ${definition}`).run();
          columns.add(name);
        }
      }
      await db.prepare("CREATE TABLE IF NOT EXISTS penya_fotos (id TEXT PRIMARY KEY, penya_id TEXT NOT NULL, url TEXT NOT NULL, descripcion TEXT, destacada INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_penya_fotos_penya ON penya_fotos(penya_id, visible)").run();
      for (const [id, nombre] of ORIGINAL_PENYES) {
        await db.prepare("INSERT OR IGNORE INTO penyes (id,nombre,direccion,lat,lng,foto_url,created_at,tipo_musica,informacion,estado,instagram,email,tiene_evento,acepta_visitas,miembros_actuales) VALUES (?,?,NULL,NULL,NULL,NULL,'2026-11-23 16:13:46.920613+00','Variada','','aprobada','',NULL,0,0,NULL)").bind(id, nombre).run();
      }
      await restoreLegacyPenyaContent(db);
      const defaults = [
        ["info_titulo", "Emergencias"],
        ["info_telefono", "112"],
        ["theme_accent", "#d7a6b7"],
        ["theme_background", "#f3eee6"],
      ] as const;
      for (const [clave, valor] of defaults) {
        await db.prepare("INSERT OR IGNORE INTO site_content (clave,valor) VALUES (?,?)").bind(clave, valor).run();
      }
    })().catch((error) => {
      publicSeedPromise = null;
      throw error;
    });
  }
  await publicSeedPromise;
}


async function handlePublicData(request: Request, env: CloudflareEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.pathname !== "/api/public-data") return null;
  if (!env.DB) return jsonResponse({ error: "La base de datos D1 no está enlazada al Worker." }, 503);
  try {
    // Garantiza las tablas de contenido también en la primera carga pública.
    await ensureContentTables(env.DB);
    await ensureOriginalPenyes(env.DB);
    const [penyes, actos, eventos, contenido, fotos] = await Promise.all([
      env.DB.prepare("SELECT id,nombre,direccion,lat,lng,foto_url,tipo_musica,tiene_evento,instagram,informacion,estado,miembros_actuales,acepta_visitas FROM penyes WHERE estado = 'aprobada' ORDER BY nombre").all<Record<string, unknown>>(),
      env.DB.prepare("SELECT * FROM actos WHERE publicado = 1 AND dia >= date('now') ORDER BY dia,hora").all<Record<string, unknown>>(),
      env.DB.prepare("SELECT * FROM eventos WHERE publicado = 1 AND dia >= date('now') ORDER BY dia,hora").all<Record<string, unknown>>(),
      env.DB.prepare("SELECT clave,valor FROM site_content WHERE substr(clave,1,10) != 'mapa_capa_'").all<{ clave: string; valor: string }>(),
      env.DB.prepare("SELECT id,penya_id,url,destacada,visible FROM penya_fotos WHERE visible = 1").all<Record<string, unknown>>(),
    ]);
    return jsonResponse({
      penyes: penyes.results ?? [],
      actos: actos.results ?? [],
      eventos: eventos.results ?? [],
      site_content: contenido.results ?? [],
      penya_fotos: fotos.results ?? [],
    });
  } catch (error) {
    console.error("[FestAlfàs public data] No se pudo consultar D1", error);
    return jsonResponse({ error: "No se pudieron cargar los datos públicos." }, 500);
  }
}

async function handleNewsShare(request: Request, env: CloudflareEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/noticia\/([^/]+)\/?$/);
  if (!match) return null;

  const rawId = match[1];
  if (!rawId) return new Response("Noticia no encontrada", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  let id: string;
  try { id = decodeURIComponent(rawId); } catch { return new Response("Noticia no encontrada", { status: 404 }); }
  const crawler = isSocialCrawler(request.headers.get("user-agent") ?? "");

  // Los visitantes normales llegan a la ruta hash que ya entiende la aplicación.
  if (!crawler) {
    return Response.redirect(new URL("/#noticia=" + encodeURIComponent(id), url.origin), 302);
  }

  let news: NewsRow | null = null;
  if (env.DB) {
    try {
      news = await env.DB.prepare(
        "SELECT id, titulo, resumen, imagen_url, publicado FROM noticias WHERE id = ? AND publicado = 1 LIMIT 1",
      ).bind(id).first<NewsRow>();
    } catch (error) {
      console.error("[Cloudflare share preview] No se pudo consultar D1", error);
    }
  }

  // Fallback editorial para la noticia inicial mientras se prepara la importación de datos.
  if (!news && id === "cubata-mejorales-2027") {
    news = {
      id,
      titulo: "CuBaTa se convierte en la «Mejoralía» 2027: ¡l’Alfàs ya puede ir preparándose para lo peor!",
      resumen: "La Penya Cobre Bario Tántalo toma el relevo como Mayorales 2027 con una promesa muy clara: organizar las peores fiestas de la historia.",
      imagen_url: "/mayorales-2027.svg",
      publicado: true,
    };
  }

  // Antes de conectar D1, evita que las noticias existentes acaben en un 404:
  // el despliegue actual todavía puede servirlas desde el almacenamiento legado.
  if (!news && !env.DB) {
    return Response.redirect(new URL("/#noticia=" + encodeURIComponent(id), url.origin), 302);
  }

  if (!news || news.publicado === false || news.publicado === 0) {
    return new Response("Noticia no encontrada", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  const title = escapeHtml(news.titulo);
  const description = escapeHtml(news.resumen || "Lee esta noticia en PENYERA.");
  const imagePath = news.imagen_url || "/mayorales-2027.svg";
  let imageUrl = new URL("/mayorales-2027.svg", url.origin).toString();
  try {
    const candidate = new URL(imagePath, url.origin);
    if (candidate.protocol === "https:" || candidate.protocol === "http:") imageUrl = candidate.toString();
  } catch {
    // Si una URL de imagen está dañada, se conserva la imagen segura de respaldo.
  }
  const canonical = new URL("/noticia/" + encodeURIComponent(id), url.origin).toString();
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · PENYERA</title><meta name="description" content="${description}"><link rel="canonical" href="${escapeHtml(canonical)}"><meta property="og:type" content="article"><meta property="og:site_name" content="PENYERA"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta property="og:image" content="${escapeHtml(imageUrl)}"><meta property="og:image:alt" content="${title}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${escapeHtml(imageUrl)}"></head><body><main><h1>${title}</h1><p>${description}</p><img src="${escapeHtml(imageUrl)}" alt="${title}"><p><a href="/#noticia=${encodeURIComponent(id)}">Leer noticia en PENYERA</a></p></main></body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "x-content-type-options": "nosniff",
    },
  });
}


async function ensureContentTables(db: D1Database): Promise<void> {
  await db.prepare("CREATE TABLE IF NOT EXISTS site_content (clave TEXT PRIMARY KEY, valor TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS actos (id TEXT PRIMARY KEY, dia TEXT NOT NULL, hora TEXT NOT NULL DEFAULT '', titulo TEXT NOT NULL, descripcion TEXT NOT NULL DEFAULT '', tipo TEXT NOT NULL DEFAULT 'actuacion', lugar TEXT NOT NULL DEFAULT '', lat REAL, lng REAL, imagen_url TEXT, publicado INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS eventos (id TEXT PRIMARY KEY, penya_id TEXT, titulo TEXT NOT NULL, descripcion TEXT NOT NULL DEFAULT '', dia TEXT NOT NULL, hora TEXT NOT NULL DEFAULT '', lugar TEXT NOT NULL DEFAULT '', lat REAL, lng REAL, imagen_url TEXT, publicado INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
}
async function handleContentApi(request: Request, env: CloudflareEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!["/api/admin-data", "/api/events/proposals", "/api/admin-login", "/api/admin-session", "/api/admin-logout", "/api/map-features", "/api/parking-settings", "/api/parking-notices", "/api/map-facility-settings", "/api/penya-profile", "/api/penya-settings", "/api/penya-awards", "/api/penya-proposals"].includes(url.pathname)) return null;
  if (url.pathname === "/api/admin-session") {
    const email = await getAdminSessionEmail(request, env);
    return jsonResponse(email ? { authenticated: true, email } : { authenticated: false }, 200);
  }
  if (url.pathname === "/api/admin-login") {
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!env.FESTALFAS_ADMIN_PASSWORD || !env.FESTALFAS_SESSION_SECRET) return jsonResponse({ error: "El acceso independiente del administrador aún no está configurado en Cloudflare." }, 503);
    try {
      const body = await request.json() as { email?: string; password?: string };
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!adminEmails(env).includes(email) || !password || !(await equalSecret(password, env.FESTALFAS_ADMIN_PASSWORD))) {
        return jsonResponse({ error: "Correo o contraseña incorrectos." }, 401);
      }
      const cookie = await createAdminSessionCookie(email, env);
      return new Response(JSON.stringify({ ok: true, email }), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "set-cookie": cookie } });
    } catch (error) {
      console.error("[admin login]", error);
      return jsonResponse({ error: "No se ha podido iniciar la sesión." }, 500);
    }
  }
  if (url.pathname === "/api/admin-logout") {
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "set-cookie": ADMIN_SESSION_COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" } });
  }
  if (!env.DB) return jsonResponse({ error: "La base de datos no está disponible." }, 503);
  await ensureContentTables(env.DB);
  if (url.pathname === "/api/penya-proposals") {
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    try {
      await ensureOriginalPenyes(env.DB);
      const body = await request.json() as Record<string, unknown>;
      const nombre = String(body.nombre ?? "").trim();
      const direccion = String(body.direccion ?? "").trim();
      const tipoMusica = String(body.tipo_musica ?? "Variada").trim();
      const instagram = String(body.instagram ?? "").trim().replace(/^@/, "");
      const lat = body.lat == null ? null : Number(body.lat);
      const lng = body.lng == null ? null : Number(body.lng);
      const municipio = String(body.municipio ?? "").trim().toLowerCase();
      const bounds = municipio === "la-nucia"
        ? { minLat: 38.56, maxLat: 38.64, minLng: -0.17, maxLng: -0.07 }
        : { minLat: 38.52, maxLat: 38.62, minLng: -0.15, maxLng: -0.02 };
      const fotoUrl = body.foto_url == null || body.foto_url === "" ? null : String(body.foto_url);
      if (!["alfas", "la-nucia"].includes(municipio)) return jsonResponse({ error: "Selecciona un municipio válido." }, 400);
      if (nombre.length < 2 || nombre.length > 80 || direccion.length > 200 || tipoMusica.length > 80 || instagram.length > 100) return jsonResponse({ error: "Revisa el nombre y los datos de la peña." }, 400);
      if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < bounds.minLat || lat > bounds.maxLat || lng < bounds.minLng || lng > bounds.maxLng))) return jsonResponse({ error: "La ubicación seleccionada está fuera del municipio elegido." }, 400);
      if (fotoUrl && (fotoUrl.length > 2048 || !(/^(https?:\/\/|\/media\/)/i.test(fotoUrl)))) return jsonResponse({ error: "La fotografía no tiene una dirección válida." }, 400);
      const estado = "aprobada";
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO penyes (id,nombre,direccion,lat,lng,foto_url,estado,tipo_musica,instagram,tiene_evento,informacion,miembros_actuales) VALUES (?,?,?,?,?,?,?,?,?,0,'',NULL)")
        .bind(id, nombre, direccion || null, lat, lng, fotoUrl, estado, tipoMusica || "Variada", instagram).run();
      const saved = await env.DB.prepare("SELECT id,nombre,estado,lat,lng FROM penyes WHERE id=? LIMIT 1").bind(id).first<{ id: string; nombre: string; estado: string; lat: number | null; lng: number | null }>();
      if (!saved || saved.nombre !== nombre || saved.estado !== estado || saved.lat !== lat || saved.lng !== lng) return jsonResponse({ error: "Cloudflare no ha confirmado el registro de la peña." }, 503);
      // D1 conserva el municipio en el mapa de asignación usado por el directorio
      // y por los marcadores; no añadimos una columna incompatible con bases antiguas.
      const townRow = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='admin_penyes_municipio_json' LIMIT 1").first<{ valor: string }>();
      let townMap: Record<string, string> = {};
      try { const parsed = JSON.parse(townRow?.valor || "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) townMap = parsed; } catch { townMap = {}; }
      townMap[id] = municipio;
      const townMapValue = JSON.stringify(townMap);
      // Compatibilidad con la tabla site_content histórica: algunas bases D1
      // no tienen updated_at, por lo que la asignación municipal solo escribe
      // las dos columnas garantizadas (clave y valor).
      await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES ('admin_penyes_municipio_json',?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(townMapValue).run();
      const townMapSaved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='admin_penyes_municipio_json' LIMIT 1").first<{ valor: string }>();
      if (townMapSaved?.valor !== townMapValue) return jsonResponse({ error: "La peña se ha creado, pero no se ha podido confirmar su municipio. Contacta con administración." }, 503);
      return jsonResponse({ ok: true, verified: true, id, estado, municipio }, 201);
    } catch (error) {
      console.error("[penya proposal]", error);
      return jsonResponse({ error: "No se ha podido registrar la peña. Inténtalo de nuevo." }, 500);
    }
  }
  if (url.pathname === "/api/penya-settings") {
    if (request.method !== "GET") return jsonResponse({ error: "Método no permitido." }, 405);
    try {
      await ensureOriginalPenyes(env.DB);
      const penyaId = String(url.searchParams.get("penya_id") || "");
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(penyaId)) return jsonResponse({ error: "La peña seleccionada no es válida." }, 400);
      const [settings, photos] = await Promise.all([
        env.DB.prepare("SELECT clave,valor FROM site_content WHERE clave IN ('penyes_perfiles_json','penyes_visitas_json','penyes_logos_ficha_json','penyes_miembros_actuales_json','penyas_cards_json')").all<{ clave: string; valor: string }>(),
        env.DB.prepare("SELECT id,penya_id,url,destacada,visible FROM penya_fotos WHERE penya_id=? AND visible=1").bind(penyaId).all<Record<string, unknown>>(),
      ]);
      return jsonResponse({ site_content: settings.results ?? [], penya_fotos: photos.results ?? [] });
    } catch (error) {
      console.error("[penya settings read]", error);
      return jsonResponse({ error: "No se han podido cargar los ajustes de esta peña." }, 500);
    }
  }
  if (url.pathname === "/api/penya-insignias") {
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!(await getAdminSessionEmail(request, env))) return jsonResponse({ error: "Acceso reservado a administración." }, 401);
    try {
      const body = await request.json() as { insignias?: unknown };
      if (!body.insignias || typeof body.insignias !== "object" || Array.isArray(body.insignias)) return jsonResponse({ error: "El catálogo de insignias no es válido." }, 400);
      const entries = Object.entries(body.insignias as Record<string, unknown>);
      if (entries.length > 100 || JSON.stringify(body.insignias).length > 200000) return jsonResponse({ error: "El catálogo de insignias supera el tamaño permitido." }, 413);
      for (const [key, raw] of entries) {
        if (!/^(redonda|cuadrada|playback)_\d{1,2}$/.test(key) || !raw || typeof raw !== "object") return jsonResponse({ error: "Hay una insignia no válida." }, 400);
        const item = raw as Record<string, unknown>;
        if (item.url !== undefined && (typeof item.url !== "string" || item.url.length > 2048 || !/^(https:\/\/|\/)/i.test(item.url))) return jsonResponse({ error: "La dirección de una insignia no es válida." }, 400);
        if (item.path !== undefined && (typeof item.path !== "string" || item.path.length > 500)) return jsonResponse({ error: "La ruta de una insignia no es válida." }, 400);
      }
      const value = JSON.stringify(body.insignias);
      await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES ('penyes_insignias_json',?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(value).run();
      const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='penyes_insignias_json'").first<{ valor: string }>();
      if (saved?.valor !== value) return jsonResponse({ error: "Cloudflare no ha confirmado el guardado de las insignias." }, 503);
      return jsonResponse({ ok: true, verified: true });
    } catch (error) {
      console.error("[penya insignias]", error);
      return jsonResponse({ error: "No se han podido guardar las insignias." }, 500);
    }
  }
  if (url.pathname === "/api/penya-awards") {
    const keys = ["penyes_premios_json", "penyes_premios_omitidos_json"] as const;
    if (request.method === "GET") {
      if (!(await getAdminSessionEmail(request, env))) return jsonResponse({ error: "Acceso reservado a administración." }, 401);
      const rows = await env.DB.prepare("SELECT clave,valor FROM site_content WHERE clave IN (?,?)").bind(...keys).all<{ clave: string; valor: string }>();
      return jsonResponse({ site_content: rows.results ?? [] });
    }
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!(await getAdminSessionEmail(request, env))) return jsonResponse({ error: "Acceso reservado a administración." }, 401);
    try {
      const body = await request.json() as { awards?: unknown; omitted?: unknown };
      if (!Array.isArray(body.awards) || body.awards.length > 2000 || !Array.isArray(body.omitted) || body.omitted.length > 1000) return jsonResponse({ error: "Los datos del palmarés no son válidos." }, 400);
      const awards = body.awards.filter((item: any) => item && typeof item.id === "string" && item.id.length <= 120 && typeof item.penya_id === "string" && item.penya_id.length <= 120 && Number.isInteger(Number(item.year)) && Number(item.year) >= 2026 && Number(item.year) <= 2100 && typeof item.competition === "string" && item.competition.trim().length > 0 && item.competition.length <= 100 && Number.isInteger(Number(item.position)) && Number(item.position) > 0 && Number(item.position) <= 99);
      if (awards.length !== body.awards.length) return jsonResponse({ error: "Hay premios con datos incompletos o no válidos." }, 400);
      const occupiedAwardPlaces = new Set<string>();
      for (const award of awards as any[]) {
        const competitionName = String(award.competition).normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("es").replace(/[^a-z0-9]/g, "");
        const competitionKey = competitionName.includes("desfile") || competitionName.includes("humor") ? "desfile-del-humor"
          : competitionName.includes("playback") ? "playbacks"
          : competitionName.includes("paella") && competitionName.includes("migany") ? "paellas-mig-any"
          : competitionName.includes("paella") && competitionName.includes("albir") ? "paellas-albir"
          : competitionName.includes("paella") ? "paellas-fiestas" : competitionName;
        const placeKey = [Number(award.year), competitionKey, Number(award.position)].join("|");
        if (occupiedAwardPlaces.has(placeKey)) return jsonResponse({ error: `El ${award.position}º puesto de ${award.year} en «${award.competition}» ya está asignado. No se pueden repetir puestos dentro del mismo concurso y año.` }, 409);
        occupiedAwardPlaces.add(placeKey);
      }
      const omitted = [...new Set(body.omitted.map(value => String(value)).filter(value => /^[a-zA-Z0-9_-]{1,120}$/.test(value)))];
      const values = [JSON.stringify(awards), JSON.stringify(omitted)];
      for (let index = 0; index < keys.length; index++) {
        await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(keys[index], values[index]).run();
      }
      const saved = await env.DB.prepare("SELECT clave,valor FROM site_content WHERE clave IN (?,?)").bind(...keys).all<{ clave: string; valor: string }>();
      const confirmed = new Map((saved.results ?? []).map(row => [row.clave, row.valor]));
      if (confirmed.get(keys[0]) !== values[0] || confirmed.get(keys[1]) !== values[1]) return jsonResponse({ error: "Cloudflare no ha confirmado el guardado del palmarés." }, 503);
      return jsonResponse({ ok: true, verified: true });
    } catch (error) {
      console.error("[penya awards]", error);
      return jsonResponse({ error: "No se ha podido guardar el palmarés." }, 500);
    }
  }
  if (url.pathname === "/api/penya-profile") {
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    try {
      await ensureOriginalPenyes(env.DB);
      const hasAdminCookie = Boolean(await getAdminSessionEmail(request, env));
      const authenticatedUser = hasAdminCookie ? null : await getAuthenticatedSupabaseUser(request, env);
      const isAdmin = hasAdminCookie || Boolean(authenticatedUser?.email && adminEmails(env).includes(authenticatedUser.email.toLowerCase()));
      const body = await request.json() as { penya_id?: unknown; penya?: Record<string, unknown>; settings?: Record<string, unknown>; photos?: Array<Record<string, unknown>>; remove_photo_ids?: unknown; profile_logo_url?: unknown; event_status?: unknown };
      const penyaId = String(body.penya_id ?? "");
      const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(penyaId);
      if ((!isAdmin && !validUuid) || (isAdmin && !/^[a-zA-Z0-9_-]{1,120}$/.test(penyaId))) {
        return jsonResponse({ error: "La peña seleccionada no es válida." }, 400);
      }
      if (!isAdmin) {
        const user = authenticatedUser;
        if (!user) return jsonResponse({ error: "Inicia sesión para editar tu peña." }, 401);
        const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || (() => {
          const payloadPart = (request.headers.get("authorization") ?? "").slice(7).split(".")[1] || "";
          try { const normalized = payloadPart.replace(/-/g, "+").replace(/_/g, "/"); const payload = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))) as { iss?: string }; return String(payload.iss || "").replace(/\/auth\/v1\/?$/i, ""); } catch { return ""; }
        })();
        const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || request.headers.get("apikey") || "";
        if (!supabaseUrl || !publishableKey) return jsonResponse({ error: "No se puede comprobar la pertenencia a la peña en este momento." }, 503);
        const membershipUrl = new URL(supabaseUrl.replace(/\/$/, "") + "/rest/v1/penya_miembros");
        membershipUrl.search = new URLSearchParams({ select: "id", user_id: "eq." + user.id, penya_id: "eq." + penyaId, estado: "eq.aprobado", limit: "1" }).toString();
        const membershipResponse = await fetch(membershipUrl, { headers: { apikey: publishableKey, Authorization: request.headers.get("authorization") ?? "", Accept: "application/json" } });
        if (!membershipResponse.ok) return jsonResponse({ error: "No se ha podido verificar tu pertenencia. Inténtalo de nuevo." }, 503);
        const memberships = await membershipResponse.json() as Array<{ id: string }>;
        if (!Array.isArray(memberships) || memberships.length === 0) return jsonResponse({ error: "Solo los miembros aprobados de esta peña pueden editar su ficha." }, 403);
      }
      const hasProfile = Boolean(body.penya);
      const penya = body.penya ?? {};
      const nombre = String(penya.nombre ?? "").trim();
      const direccion = String(penya.direccion ?? "").trim();
      const tipoMusica = String(penya.tipo_musica ?? "Variada").trim();
      const instagram = String(penya.instagram ?? "").trim().replace(/^@/, "");
      const informacion = String(penya.informacion ?? "").trim();
      const fotoUrl = penya.foto_url == null || penya.foto_url === "" ? null : String(penya.foto_url);
      const lat = penya.lat == null ? null : Number(penya.lat);
      const lng = penya.lng == null ? null : Number(penya.lng);
      const memberCount = penya.miembros_actuales == null ? null : Number(penya.miembros_actuales);
      const tieneEvento = penya.tiene_evento === true || penya.tiene_evento === 1 ? 1 : 0;
      if (hasProfile && (nombre.length < 2 || nombre.length > 100 || direccion.length > 200 || tipoMusica.length > 80 || instagram.length > 100 || informacion.length > 1500)) {
        return jsonResponse({ error: "Revisa el nombre y los datos de la ficha; alguno supera la longitud permitida." }, 400);
      }
      let municipality = "alfas";
      if (isAdmin) {
        const townRow = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='admin_penyes_municipio_json' LIMIT 1").first<{valor:string}>();
        try { const townMap = JSON.parse(townRow?.valor || "{}") as Record<string,string>; municipality = String(townMap[penyaId] || "alfas"); } catch { municipality = "alfas"; }
      }
      const bounds = municipality === "la-nucia"
        ? { minLat:38.56,maxLat:38.64,minLng:-0.17,maxLng:-0.07 }
        : { minLat:38.52,maxLat:38.62,minLng:-0.15,maxLng:-0.02 };
      if (hasProfile && ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < bounds.minLat || lat > bounds.maxLat || lng < bounds.minLng || lng > bounds.maxLng)))) {
        return jsonResponse({ error: "La ubicación debe estar dentro del municipio asignado a esta peña." }, 400);
      }
      if (hasProfile && memberCount !== null && (!Number.isInteger(memberCount) || memberCount < 0 || memberCount > 999999)) return jsonResponse({ error: "El número de miembros no es válido." }, 400);
      if (hasProfile && fotoUrl && (fotoUrl.length > 2048 || !(/^(https?:\/\/|\/media\/)/i.test(fotoUrl)))) return jsonResponse({ error: "La dirección de la fotografía no es válida." }, 400);
      const existing = await env.DB.prepare("SELECT id,estado FROM penyes WHERE id=? LIMIT 1").bind(penyaId).first<{ id: string; estado: string }>();
      if (!existing && !isAdmin) return jsonResponse({ error: "No se ha encontrado la ficha de esta peña en Cloudflare." }, 404);
      if (hasProfile && isAdmin) {
        const estado = ["aprobada", "pendiente", "rechazada"].includes(String(penya.estado)) ? String(penya.estado) : "aprobada";
        if (!existing) {
          await env.DB.prepare("INSERT INTO penyes (id,nombre,direccion,lat,lng,foto_url,tipo_musica,informacion,estado,instagram,tiene_evento,miembros_actuales) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
            .bind(penyaId, nombre, direccion || null, lat, lng, fotoUrl, tipoMusica || "Variada", informacion, estado, instagram, tieneEvento, memberCount).run();
        } else {
          await env.DB.prepare("UPDATE penyes SET nombre=?,direccion=?,lat=?,lng=?,foto_url=?,tipo_musica=?,informacion=?,estado=?,instagram=?,tiene_evento=?,miembros_actuales=? WHERE id=?")
            .bind(nombre, direccion || null, lat, lng, fotoUrl, tipoMusica || "Variada", informacion, estado, instagram, tieneEvento, memberCount, penyaId).run();
        }
      } else if (hasProfile) {
        await env.DB.prepare("UPDATE penyes SET nombre=?,direccion=?,lat=?,lng=?,foto_url=?,tipo_musica=?,informacion=?,instagram=?,tiene_evento=?,miembros_actuales=? WHERE id=?")
          .bind(nombre, direccion || null, lat, lng, fotoUrl, tipoMusica || "Variada", informacion, instagram, tieneEvento, memberCount, penyaId).run();
      }
      if (body.event_status !== undefined) {
        if (typeof body.event_status !== "boolean") return jsonResponse({ error: "La respuesta sobre eventos no es válida." }, 400);
        await env.DB.prepare("UPDATE penyes SET tiene_evento=? WHERE id=?").bind(body.event_status ? 1 : 0, penyaId).run();
      }
      const settings = body.settings ?? {};
      const allowedSettings = ["penyes_visitas_json", "penyes_logos_ficha_json", "penyes_miembros_actuales_json", "penyes_perfiles_json"] as const;
      for (const key of allowedSettings) {
        if (!Object.prototype.hasOwnProperty.call(settings, key)) continue;
        const value = settings[key];
        if (key === "penyes_visitas_json" && typeof value !== "boolean") return jsonResponse({ error: "La preferencia de visitas no es válida." }, 400);
        if (key === "penyes_logos_ficha_json") {
          const item = value as { zoom?: unknown; x?: unknown; y?: unknown };
          if (!item || typeof item !== "object" || !Number.isFinite(Number(item.zoom)) || !Number.isFinite(Number(item.x)) || !Number.isFinite(Number(item.y)) || Number(item.zoom) < 50 || Number(item.zoom) > 250 || Number(item.x) < 0 || Number(item.x) > 100 || Number(item.y) < 0 || Number(item.y) > 100) return jsonResponse({ error: "El ajuste del logo no es válido." }, 400);
        }
        if (key === "penyes_miembros_actuales_json" && value !== null && (!Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 999999)) return jsonResponse({ error: "El número de miembros no es válido." }, 400);
        if (key === "penyes_perfiles_json" && (!Array.isArray(value) || value.length > 500)) return jsonResponse({ error: "Los apartados personalizados no son válidos." }, 400);
        const current = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{ valor: string }>();
        let all: Record<string, unknown> = {};
        try { const parsed = JSON.parse(current?.valor || "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) all = parsed; } catch { all = {}; }
        all[penyaId] = value;
        const serialized = JSON.stringify(all);
        if (serialized.length > 1_800_000) return jsonResponse({ error: "La ficha personalizada ocupa demasiado espacio. Reduce el contenido y vuelve a guardar." }, 413);
        await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(key, serialized).run();
        const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{ valor: string }>();
        if (!saved || saved.valor !== serialized) return jsonResponse({ error: "Cloudflare no ha confirmado el guardado de " + key + "." }, 503);
      }
      if (Array.isArray(body.photos)) {
        if (body.photos.length > 500) return jsonResponse({ error: "La galería supera el máximo de 500 imágenes." }, 413);
        const featured = body.photos.filter(photo => photo.visible !== false && photo.destacada === true).length;
        if (featured > 3) return jsonResponse({ error: "Solo se pueden destacar tres fotografías." }, 400);
        for (const photo of body.photos) {
          const photoId = String(photo.id ?? "");
          const photoUrl = String(photo.url ?? "");
          if (!/^[a-zA-Z0-9_-]{1,120}$/.test(photoId) || photoUrl.length > 2048 || !(/^(https?:\/\/|\/media\/)/i.test(photoUrl))) return jsonResponse({ error: "Hay una fotografía con datos no válidos." }, 400);
          await env.DB.prepare("INSERT INTO penya_fotos (id,penya_id,url,descripcion,destacada,visible) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url,descripcion=excluded.descripcion,destacada=excluded.destacada,visible=excluded.visible WHERE penya_fotos.penya_id=excluded.penya_id")
            .bind(photoId, penyaId, photoUrl, String(photo.descripcion ?? "").slice(0, 200), photo.destacada === true ? 1 : 0, photo.visible === false ? 0 : 1).run();
        }
      }
      if (Array.isArray(body.remove_photo_ids)) {
        for (const value of body.remove_photo_ids.slice(0, 500)) {
          const photoId = String(value ?? "");
          if (/^[a-zA-Z0-9_-]{1,120}$/.test(photoId)) await env.DB.prepare("DELETE FROM penya_fotos WHERE id=? AND penya_id=?").bind(photoId, penyaId).run();
        }
      }
      if (body.profile_logo_url !== undefined) {
        const profileLogoUrl = body.profile_logo_url === null ? null : String(body.profile_logo_url);
        if (profileLogoUrl && (profileLogoUrl.length > 2048 || !(/^(https?:\/\/|\/media\/)/i.test(profileLogoUrl)))) return jsonResponse({ error: "El logo de perfil no tiene una dirección válida." }, 400);
        await env.DB.prepare("UPDATE penyes SET foto_url=? WHERE id=?").bind(profileLogoUrl, penyaId).run();
      }
      const savedPenya = await env.DB.prepare("SELECT id,nombre,lat,lng,foto_url,miembros_actuales,tiene_evento FROM penyes WHERE id=? LIMIT 1").bind(penyaId).first<{ id: string; nombre: string; lat: number | null; lng: number | null; foto_url: string | null; miembros_actuales: number | null; tiene_evento: number }>();
      if (!savedPenya || (hasProfile && (savedPenya.nombre !== nombre || savedPenya.lat !== lat || savedPenya.lng !== lng || savedPenya.foto_url !== fotoUrl)) || (body.event_status !== undefined && Number(savedPenya.tiene_evento) !== (body.event_status ? 1 : 0))) return jsonResponse({ error: "Cloudflare no ha confirmado todos los cambios de la ficha." }, 503);
      return jsonResponse({ ok: true, verified: true, penya: savedPenya });
    } catch (error) {
      console.error("[penya profile write]", error);
      return jsonResponse({ error: error instanceof Error ? error.message : "No se ha podido guardar la ficha de la peña." }, 500);
    }
  }
  if (url.pathname === "/api/parking-settings") {
    const key = "mapa_parking_settings";
    if (request.method === "GET") {
      try {
        const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{valor:string}>();
        let settings: Record<string, unknown> = {};
        try { const parsed = saved?.valor ? JSON.parse(saved.valor) : {}; settings = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { settings = {}; }
        return jsonResponse({ settings });
      } catch (error) {
        console.error("[parking settings read]", error);
        return jsonResponse({ error: "No se han podido cargar los ajustes de aparcamientos." }, 500);
      }
    }
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!(await isAuthorizedAdminUpload(request, env))) return jsonResponse({ error: "Inicia sesión con la cuenta administradora." }, 401);
    try {
      const body = await request.json() as { settings?: Record<string, unknown> };
      if (!body.settings || typeof body.settings !== "object" || Array.isArray(body.settings) || Object.keys(body.settings).length > 500) return jsonResponse({ error: "Los ajustes de aparcamiento no son válidos." }, 400);
      const settings: Record<string, { active: boolean; name?: string; plazas?: number | null; location?: string }> = {};
      for (const [id, raw] of Object.entries(body.settings)) {
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return jsonResponse({ error: "Hay un identificador de aparcamiento no válido." }, 400);
        const item = typeof raw === "boolean" ? { active: raw } : raw;
        if (!item || typeof item !== "object" || Array.isArray(item)) return jsonResponse({ error: "Los datos de un aparcamiento no son válidos." }, 400);
        const value = item as Record<string, unknown>;
        if (typeof value.active !== "boolean" || (value.name !== undefined && (typeof value.name !== "string" || value.name.length > 120)) || (value.location !== undefined && (typeof value.location !== "string" || value.location.length > 240)) || (value.plazas !== undefined && value.plazas !== null && value.plazas !== "" && (!Number.isInteger(value.plazas) || Number(value.plazas) < 0 || Number(value.plazas) > 100000))) return jsonResponse({ error: "Revisa el nombre, ubicación y número de plazas." }, 400);
        settings[id] = { active: value.active, ...(typeof value.name === "string" ? { name: value.name.trim() } : {}), ...(value.plazas === null || value.plazas === "" ? { plazas: null } : Number.isInteger(value.plazas) ? { plazas: value.plazas as number } : {}), ...(typeof value.location === "string" ? { location: value.location.trim() } : {}) };
      }
      const value = JSON.stringify(settings);
      await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(key, value).run();
      const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{valor:string}>();
      if (saved?.valor !== value) return jsonResponse({ error: "Cloudflare no ha confirmado los ajustes." }, 503);
      return jsonResponse({ ok: true, settings });
    } catch (error) {
      console.error("[parking settings write]", error);
      return jsonResponse({ error: "No se han podido guardar los ajustes de aparcamientos." }, 500);
    }
  }
  if (url.pathname === "/api/map-facility-settings") {
    const key = "mapa_servicios_banos_settings";
    if (request.method === "GET") {
      try { const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{valor:string}>(); let settings: Record<string, unknown> = {}; try { const parsed = saved?.valor ? JSON.parse(saved.valor) : {}; settings = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { settings = {}; } return jsonResponse({ settings }); }
      catch (error) { console.error("[map facility settings read]", error); return jsonResponse({ error: "No se han podido cargar baños y servicios." }, 500); }
    }
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!(await isAuthorizedAdminUpload(request, env))) return jsonResponse({ error: "Inicia sesión con la cuenta administradora." }, 401);
    try {
      const body = await request.json() as { settings?: Record<string, unknown> };
      if (!body.settings || typeof body.settings !== "object" || Array.isArray(body.settings) || Object.keys(body.settings).length > 100) return jsonResponse({ error: "Los ajustes de baños y servicios no son válidos." }, 400);
      const settings: Record<string, { active: boolean; name: string; description: string }> = {};
      for (const [id, raw] of Object.entries(body.settings)) {
        if (!/^(bathroom|service)-[a-zA-Z0-9_-]{1,40}$/.test(id) || !raw || typeof raw !== "object" || Array.isArray(raw)) return jsonResponse({ error: "Hay un elemento no válido." }, 400);
        const item = raw as Record<string, unknown>;
        if (typeof item.active !== "boolean" || typeof item.name !== "string" || item.name.length > 120 || typeof item.description !== "string" || item.description.length > 500) return jsonResponse({ error: "Revisa nombre, descripción y estado." }, 400);
        settings[id] = { active: item.active, name: item.name.trim(), description: item.description.trim() };
      }
      const value = JSON.stringify(settings);
      await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(key, value).run();
      const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{valor:string}>();
      if (saved?.valor !== value) return jsonResponse({ error: "Cloudflare no ha confirmado los cambios." }, 503);
      return jsonResponse({ ok: true, settings });
    } catch (error) { console.error("[map facility settings write]", error); return jsonResponse({ error: "No se han podido guardar baños y servicios." }, 500); }
  }
  if (url.pathname === "/api/parking-notices") {
    const key = "mapa_parking_notices";
    if (request.method === "GET") {
      try {
        const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{valor:string}>();
        let notices: Record<string, unknown> = {};
        try { const parsed = saved?.valor ? JSON.parse(saved.valor) : {}; notices = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { notices = {}; }
        return jsonResponse({ notices });
      } catch (error) { console.error("[parking notices read]", error); return jsonResponse({ error: "No se han podido cargar los avisos de aparcamiento." }, 500); }
    }
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!(await isAuthorizedAdminUpload(request, env))) return jsonResponse({ error: "Inicia sesión con la cuenta administradora." }, 401);
    try {
      const body = await request.json() as { notices?: Record<string, unknown> };
      if (!body.notices || typeof body.notices !== "object" || Array.isArray(body.notices) || Object.keys(body.notices).length > 500) return jsonResponse({ error: "Los avisos no son válidos." }, 400);
      const notices: Record<string, unknown> = {};
      for (const [parkingId, rawList] of Object.entries(body.notices)) {
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(parkingId)) return jsonResponse({ error: "La lista de avisos de un aparcamiento no es válida." }, 400);
        // Compatibilidad con avisos de texto creados antes de incorporar fechas.
        if (typeof rawList === "string" && rawList.length <= 400) { if (rawList.trim()) notices[parkingId] = rawList.trim(); continue; }
        if (!Array.isArray(rawList) || rawList.length > 30) return jsonResponse({ error: "La lista de avisos de un aparcamiento no es válida." }, 400);
        const validated: Array<{ id: string; text: string; startDate: string; endDate: string; active: boolean }> = [];
        for (const raw of rawList) {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) return jsonResponse({ error: "Hay un aviso no válido." }, 400);
          const item = raw as Record<string, unknown>;
          const dateOk = (value: unknown) => typeof value === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + "T00:00:00Z"));
          if (typeof item.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id) || typeof item.text !== "string" || !item.text.trim() || item.text.length > 400 || !dateOk(item.startDate) || !dateOk(item.endDate) || String(item.endDate) < String(item.startDate) || typeof item.active !== "boolean") return jsonResponse({ error: "Cada aviso necesita texto, fechas válidas y estado activo." }, 400);
          validated.push({ id: item.id, text: item.text.trim(), startDate: String(item.startDate), endDate: String(item.endDate), active: item.active });
        }
        notices[parkingId] = validated;
      }
      const value = JSON.stringify(notices);
      await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(key, value).run();
      const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(key).first<{valor:string}>();
      if (saved?.valor !== value) return jsonResponse({ error: "Cloudflare no ha confirmado los avisos." }, 503);
      return jsonResponse({ ok: true, notices });
    } catch (error) { console.error("[parking notices write]", error); return jsonResponse({ error: "No se han podido guardar los avisos de aparcamiento." }, 500); }
  }
  if (url.pathname === "/api/map-features") {
    if (request.method === "GET") {
      try {
        const active = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='mapa_capas_active' LIMIT 1").first<{valor:string}>();
        const prefix = active?.valor ? "mapa_capa_" + active.valor + "_" : "";
        const rows = prefix ? await env.DB.prepare("SELECT clave,valor FROM site_content WHERE substr(clave,1,?)=? ORDER BY clave").bind(prefix.length,prefix).all<{clave:string;valor:string}>() : { results: [] as Array<{clave:string;valor:string}> };
        const features: unknown[] = [];
        for (const row of rows.results ?? []) {
          try {
            const parsed = JSON.parse(row.valor);
            if (parsed?.type === "FeatureCollection" && Array.isArray(parsed.features)) features.push(...parsed.features);
          } catch { /* Una capa dañada no debe impedir cargar las demás. */ }
        }
        return jsonResponse({ type: "FeatureCollection", features, managed: Boolean(active?.valor) });
      } catch (error) {
        console.error("[map features read]", error);
        return jsonResponse({ error: "No se han podido cargar las capas editables." }, 500);
      }
    }
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    if (!(await isAuthorizedAdminUpload(request, env))) return jsonResponse({ error: "Inicia sesión con la cuenta administradora." }, 401);
    try {
      const raw = await request.text();
      if (raw.length > 8_000_000) return jsonResponse({ error: "El mapa editable supera el tamaño máximo de 8 MB." }, 413);
      const collection = JSON.parse(raw) as { type?: string; features?: Array<{type?:string;id?:unknown;geometry?:{type?:string;coordinates?:unknown};properties?:Record<string,unknown>}> };
      if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features) || collection.features.length > 12000) return jsonResponse({ error: "La colección GeoJSON no es válida (máximo 3.000 elementos)." }, 400);
      const allowedTypes = new Set(["arbol","pino","palmera","frondoso","cipres","parking","zona_verde","edificio","deportivo","agua","cultivo","servicio"]);
      const inBounds = (coordinates: unknown): boolean => {
        if (!Array.isArray(coordinates)) return false;
        if (typeof coordinates[0] === "number" && typeof coordinates[1] === "number") {
          const lng = coordinates[0], lat = coordinates[1];
          return Number.isFinite(lng) && Number.isFinite(lat) && lng >= -0.12 && lng <= -0.08 && lat >= 38.56 && lat <= 38.60;
        }
        return coordinates.length > 0 && coordinates.every(inBounds);
      };
      for (const feature of collection.features) {
        const geometry = feature?.geometry;
        const properties = feature?.properties ?? {};
        if (feature?.type !== "Feature" || !geometry || !["Point","LineString","Polygon","MultiPolygon"].includes(String(geometry.type)) || !inBounds(geometry.coordinates)) return jsonResponse({ error: "Hay un elemento con geometría o coordenadas fuera del municipio." }, 400);
        if (!allowedTypes.has(String(properties.tipo ?? ""))) return jsonResponse({ error: "Hay un elemento con una categoría no permitida." }, 400);
        if (String(properties.nombre ?? "").length > 120 || String(properties.descripcion ?? "").length > 500) return jsonResponse({ error: "El nombre o la descripción de un elemento es demasiado largo." }, 400);
      }
      const byType = new Map<string, typeof collection.features>();
      for (const feature of collection.features) {
        const type = String(feature.properties?.tipo ?? "");
        const group = byType.get(type) ?? [];
        group.push(feature);
        byType.set(type, group);
      }
      const types = ["pino","palmera","frondoso","cipres","servicio","parking","zona_verde","edificio","deportivo","agua","cultivo","arbol"];
      const previousVersion = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='mapa_capas_active' LIMIT 1").first<{valor:string}>();
      const version = crypto.randomUUID().replace(/-/g, "");
      for (const type of types) {
        const sourceFeatures = byType.get(type) ?? [];
        const chunks: typeof collection.features[] = [];
        let current: typeof collection.features = [];
        for (const feature of sourceFeatures) {
          const candidate = [...current, feature];
          const candidateSize = JSON.stringify({ type: "FeatureCollection", features: candidate }).length;
          if (candidateSize > 1_600_000 && current.length) {
            chunks.push(current);
            current = [feature];
          } else {
            current = candidate;
          }
          if (JSON.stringify({ type: "FeatureCollection", features: current }).length > 1_600_000) {
            return jsonResponse({ error: "Un elemento de la capa «"+type+"» ocupa demasiado para guardarse. Simplifica esa geometría en QGIS." }, 413);
          }
        }
        if (current.length) chunks.push(current);
        for (let index = 0; index < chunks.length; index++) {
          const layerKey = "mapa_capa_" + version + "_" + type + "_" + String(index).padStart(3, "0");
          const value = JSON.stringify({ type: "FeatureCollection", features: chunks[index] });
          await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(layerKey, value).run();
          const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(layerKey).first<{valor:string}>();
          if (!saved || saved.valor !== value) return jsonResponse({ error: "Cloudflare no ha confirmado el guardado de la capa «"+type+"»." }, 503);
        }
      }
      await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES ('mapa_capas_active',?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(version).run();
      const activeCheck = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='mapa_capas_active' LIMIT 1").first<{valor:string}>();
      if (!activeCheck || activeCheck.valor !== version) return jsonResponse({ error: "Cloudflare no ha confirmado la publicación de las capas del mapa." }, 503);
      if (previousVersion?.valor && previousVersion.valor !== version) {
        const oldPrefix = "mapa_capa_" + previousVersion.valor + "_";
        try {
          await env.DB.prepare("DELETE FROM site_content WHERE substr(clave,1,?)=?").bind(oldPrefix.length,oldPrefix).run();
        } catch (cleanupError) {
          console.warn("[map features cleanup] No se pudieron retirar versiones antiguas", cleanupError);
        }
      }
      return jsonResponse({ ok: true, verified: true, count: collection.features.length });
    } catch (error) {
      console.error("[map features write]", error);
      return jsonResponse({ error: "No se han podido guardar las capas del mapa." }, 500);
    }
  }
  if (url.pathname === "/api/events/proposals") {
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
    if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
    try {
      const body = await request.json() as Record<string, unknown>;
      const titulo = String(body.titulo ?? "").trim(), dia = String(body.dia ?? ""), hora = String(body.hora ?? ""), lugar = String(body.lugar ?? "").trim();
      const descripcion = String(body.descripcion ?? "").trim();
      if (!titulo || titulo.length > 120 || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora) || !lugar || lugar.length > 200 || descripcion.length > 1000) return jsonResponse({ error: "Revisa el nombre, fecha, hora, lugar y descripción." }, 400);
      const penyaId = body.penya_id ? String(body.penya_id) : "";
      const imagenUrl = body.imagen_url ? String(body.imagen_url) : null;
      if (!penyaId) return jsonResponse({ error: "Los eventos generales solo puede crearlos la administración de la web." }, 403);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(penyaId)) return jsonResponse({ error: "La peña seleccionada no es válida." }, 400);
      if (imagenUrl && (!/^https?:\/\//i.test(imagenUrl) || imagenUrl.length > 2048)) return jsonResponse({ error: "La imagen del evento no es válida." }, 400);
      const user = await getAuthenticatedSupabaseUser(request, env);
      if (!user) return jsonResponse({ error: "Inicia sesión para publicar un evento de tu peña." }, 401);
      const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || (() => {
        const payloadPart = (request.headers.get("authorization") ?? "").slice(7).split(".")[1] || "";
        try { const normalized=payloadPart.replace(/-/g,"+").replace(/_/g,"/"); const payload=JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length/4)*4,"="))) as {iss?:string}; return String(payload.iss||"").replace(/\/auth\/v1\/?$/i,""); } catch { return ""; }
      })();
      const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || request.headers.get("apikey") || "";
      if (!supabaseUrl || !publishableKey) return jsonResponse({ error: "No se puede comprobar la pertenencia a la peña en este momento." }, 503);
      const membershipUrl = new URL(supabaseUrl.replace(/\/$/, "") + "/rest/v1/penya_miembros");
      membershipUrl.search = new URLSearchParams({ select:"id", user_id:"eq."+user.id, penya_id:"eq."+penyaId, estado:"eq.aprobado", limit:"1" }).toString();
      const membershipResponse = await fetch(membershipUrl, { headers:{ apikey:publishableKey, Authorization:request.headers.get("authorization") ?? "", Accept:"application/json" } });
      if (!membershipResponse.ok) {
        console.error("[event proposal] No se pudo verificar la membresía", membershipResponse.status);
        return jsonResponse({ error: "No se ha podido verificar tu pertenencia. Inténtalo de nuevo." }, 503);
      }
      const memberships = await membershipResponse.json() as Array<{id:string}>;
      if (!Array.isArray(memberships) || memberships.length === 0) return jsonResponse({ error: "Solo los miembros aprobados de esa peña pueden publicar eventos en su nombre." }, 403);
      const penya = await env.DB.prepare("SELECT id FROM penyes WHERE id=? AND estado='aprobada' LIMIT 1").bind(penyaId).first<{id:string}>();
      if (!penya) return jsonResponse({error:"La peña seleccionada no está disponible."},404);
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO eventos (id,penya_id,titulo,descripcion,dia,hora,lugar,imagen_url,publicado) VALUES (?,?,?,?,?,?,?,?,1)")
        .bind(id,penyaId,titulo,descripcion,dia,hora,lugar,imagenUrl).run();
      await env.DB.prepare("UPDATE penyes SET tiene_evento=1 WHERE id=?").bind(penyaId).run();
      return jsonResponse({ ok: true, id, publicado:true }, 201);
    } catch (error) {
      console.error("[event proposal]", error);
      return jsonResponse({ error: "No se ha podido guardar la propuesta. Inténtalo de nuevo." }, 500);
    }
  }
  if (request.method === "GET") {
    if (!(await isAuthorizedAdminUpload(request, env))) return jsonResponse({ error: "No tienes permiso para consultar estos datos." }, 401);
    try {
      const [penyes,actos,eventos,content] = await Promise.all([
        env.DB.prepare("SELECT * FROM penyes ORDER BY nombre").all<Record<string,unknown>>(),
        env.DB.prepare("SELECT * FROM actos ORDER BY dia,hora").all<Record<string,unknown>>(),
        env.DB.prepare("SELECT * FROM eventos ORDER BY dia,hora").all<Record<string,unknown>>(),
        env.DB.prepare("SELECT clave,valor FROM site_content WHERE substr(clave,1,10) != 'mapa_capa_'").all<{clave:string;valor:string}>(),
      ]);
      return jsonResponse({ penyes:penyes.results??[], actos:actos.results??[], eventos:eventos.results??[], site_content:content.results??[] });
    } catch (error) { console.error("[admin data]",error); return jsonResponse({error:"No se pudieron cargar los datos de gestión."},500); }
  }
  if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405);
  if (request.headers.get("origin") !== url.origin) return jsonResponse({ error: "Solicitud no permitida." }, 403);
  if (!(await isAuthorizedAdminUpload(request, env))) return jsonResponse({ error: "Inicia sesión con la cuenta administradora." }, 401);
  try {
    const body = await request.json() as { action?:string; item?:Record<string,unknown>; id?:string; values?:Array<{clave:string;valor:string}> };
    const action = body.action ?? "";
    if (action === "save-penya") {
      const item = body.item ?? {};
      const id = String(item.id ?? crypto.randomUUID());
      const nombre = String(item.nombre ?? "").trim();
      const direccion = String(item.direccion ?? "").trim();
      const tipoMusica = String(item.tipo_musica ?? "Variada").trim();
      const instagram = String(item.instagram ?? "").trim().replace(/^@/, "");
      const informacion = String(item.informacion ?? "").trim();
      const fotoUrl = item.foto_url == null || item.foto_url === "" ? null : String(item.foto_url);
      const lat = item.lat == null ? null : Number(item.lat);
      const lng = item.lng == null ? null : Number(item.lng);
      const memberCount = item.miembros_actuales == null || item.miembros_actuales === "" ? null : Number(item.miembros_actuales);
      const estado = ["aprobada","pendiente","rechazada"].includes(String(item.estado)) ? String(item.estado) : "aprobada";
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(id) || nombre.length < 2 || nombre.length > 100 || direccion.length > 200 || tipoMusica.length > 80 || instagram.length > 100 || informacion.length > 1500) return jsonResponse({error:"Revisa los datos de la peña."},400);
      if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 38.52 || lat > 38.64 || lng < -0.17 || lng > -0.02))) return jsonResponse({error:"La ubicación debe estar dentro de uno de los municipios disponibles."},400);
      if (fotoUrl && (fotoUrl.length > 2048 || !(/^(https?:\/\/|\/media\/)/i.test(fotoUrl)))) return jsonResponse({error:"La fotografía no tiene una dirección válida."},400);
      if (memberCount !== null && (!Number.isInteger(memberCount) || memberCount < 0 || memberCount > 999999)) return jsonResponse({error:"El número de miembros no es válido."},400);
      await env.DB.prepare("INSERT INTO penyes (id,nombre,direccion,lat,lng,foto_url,tipo_musica,informacion,estado,instagram,tiene_evento,miembros_actuales,acepta_visitas) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET nombre=excluded.nombre,direccion=excluded.direccion,lat=excluded.lat,lng=excluded.lng,foto_url=excluded.foto_url,tipo_musica=excluded.tipo_musica,informacion=excluded.informacion,estado=excluded.estado,instagram=excluded.instagram,tiene_evento=excluded.tiene_evento,miembros_actuales=excluded.miembros_actuales,acepta_visitas=excluded.acepta_visitas")
        .bind(id,nombre,direccion||null,lat,lng,fotoUrl,tipoMusica||"Variada",informacion,estado,instagram,item.tiene_evento?1:0,memberCount,item.acepta_visitas?1:0).run();
      const saved = await env.DB.prepare("SELECT id,nombre,direccion,lat,lng,foto_url,tipo_musica,informacion,estado,instagram,tiene_evento,miembros_actuales,acepta_visitas FROM penyes WHERE id=? LIMIT 1").bind(id).first<Record<string,unknown>>();
      if (!saved || saved.nombre !== nombre || saved.direccion !== (direccion||null) || saved.foto_url !== fotoUrl || saved.estado !== estado) return jsonResponse({error:"Cloudflare no ha confirmado el guardado de la peña."},503);
      const municipality = String(item.municipio ?? "").trim().toLowerCase();
      if (municipality === "alfas" || municipality === "la-nucia") {
        const townRow = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='admin_penyes_municipio_json' LIMIT 1").first<{valor:string}>();
        let townMap: Record<string,string> = {};
        try { const parsed = JSON.parse(townRow?.valor || "{}"); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) townMap = parsed; } catch { townMap = {}; }
        townMap[id] = municipality;
        const serialized = JSON.stringify(townMap);
        await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES ('admin_penyes_municipio_json',?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(serialized).run();
        const townSaved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave='admin_penyes_municipio_json' LIMIT 1").first<{valor:string}>();
        if (townSaved?.valor !== serialized) return jsonResponse({error:"La peña se ha guardado, pero no se ha podido confirmar su municipio."},503);
      }
      return jsonResponse({ok:true,verified:true,item:saved});
    }
    if (action === "delete-penya" || action === "approve-penya") {
      const id = String(body.id ?? "");
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(id)) return jsonResponse({error:"La peña seleccionada no es válida."},400);
      if (action === "approve-penya") {
        const estado = String(body.estado ?? "aprobada");
        if (!["aprobada","pendiente","rechazada"].includes(estado)) return jsonResponse({error:"El estado no es válido."},400);
        await env.DB.prepare("UPDATE penyes SET estado=? WHERE id=?").bind(estado,id).run();
        const saved = await env.DB.prepare("SELECT estado FROM penyes WHERE id=? LIMIT 1").bind(id).first<{estado:string}>();
        if (!saved || saved.estado !== estado) return jsonResponse({error:"Cloudflare no ha confirmado el cambio de estado."},503);
      } else {
        await env.DB.prepare("DELETE FROM penyes WHERE id=?").bind(id).run();
        const remaining = await env.DB.prepare("SELECT id FROM penyes WHERE id=? LIMIT 1").bind(id).first<{id:string}>();
        if (remaining) return jsonResponse({error:"Cloudflare no ha confirmado la eliminación de la peña."},503);
      }
      return jsonResponse({ok:true,verified:true});
    }
    if (action === "save-content") {
      if (!Array.isArray(body.values) || body.values.length > 100) return jsonResponse({error:"Contenido no válido."},400);
      for (const value of body.values) {
        if (!value || typeof value.clave !== "string" || typeof value.valor !== "string" || value.clave.length > 120 || value.valor.length > 2_000_000) return jsonResponse({error:"Hay un ajuste no válido."},400);
        await env.DB.prepare("INSERT INTO site_content (clave,valor) VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").bind(value.clave,value.valor).run();
      }
      // No confirmar una escritura hasta leer de nuevo cada valor desde D1.
      for (const value of body.values) {
        const saved = await env.DB.prepare("SELECT valor FROM site_content WHERE clave=? LIMIT 1").bind(value.clave).first<{valor:string}>();
        if (!saved || saved.valor !== value.valor) {
          console.error("[admin content write] Read-after-write verification failed", value.clave);
          return jsonResponse({error:"Cloudflare no ha confirmado el guardado de «"+value.clave+"». Vuelve a intentarlo."},503);
        }
      }
      return jsonResponse({ok:true,verified:true,count:body.values.length});
    }
    if (action === "save-event" || action === "save-act") {
      const item = body.item ?? {};
      const table = action === "save-event" ? "eventos" : "actos";
      const id = String(item.id ?? crypto.randomUUID());
      const required = ["dia","titulo"];
      if (required.some(key=>!String(item[key]??"").trim()) || !/^\d{4}-\d{2}-\d{2}$/.test(String(item.dia)) || String(item.titulo).length > 160) return jsonResponse({error:"Faltan datos obligatorios del evento."},400);
      const values = table === "eventos"
        ? [id,item.penya_id||null,String(item.titulo),String(item.descripcion??""),String(item.dia),String(item.hora??""),String(item.lugar??""),item.lat??null,item.lng??null,item.imagen_url??null,item.publicado?1:0]
        : [id,String(item.dia),String(item.hora??""),String(item.titulo),String(item.descripcion??""),String(item.tipo??"actuacion"),String(item.lugar??""),item.lat??null,item.lng??null,item.imagen_url??null,item.publicado?1:0];
      const sql = table === "eventos"
        ? "INSERT INTO eventos (id,penya_id,titulo,descripcion,dia,hora,lugar,lat,lng,imagen_url,publicado) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET penya_id=excluded.penya_id,titulo=excluded.titulo,descripcion=excluded.descripcion,dia=excluded.dia,hora=excluded.hora,lugar=excluded.lugar,lat=excluded.lat,lng=excluded.lng,imagen_url=excluded.imagen_url,publicado=excluded.publicado"
        : "INSERT INTO actos (id,dia,hora,titulo,descripcion,tipo,lugar,lat,lng,imagen_url,publicado) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET dia=excluded.dia,hora=excluded.hora,titulo=excluded.titulo,descripcion=excluded.descripcion,tipo=excluded.tipo,lugar=excluded.lugar,lat=excluded.lat,lng=excluded.lng,imagen_url=excluded.imagen_url,publicado=excluded.publicado";
      await env.DB.prepare(sql).bind(...values).run();
      const saved = await env.DB.prepare("SELECT id,titulo,dia,hora,descripcion,publicado FROM "+table+" WHERE id=? LIMIT 1").bind(id).first<{id:string;titulo:string;dia:string;hora:string;descripcion:string;publicado:number}>();
      if (!saved || saved.titulo !== String(item.titulo) || saved.dia !== String(item.dia) || saved.hora !== String(item.hora??"") || saved.descripcion !== String(item.descripcion??"") || Number(saved.publicado) !== (item.publicado?1:0)) {
        console.error("[admin event write] Read-after-write verification failed", table, id);
        return jsonResponse({error:"Cloudflare no ha confirmado el guardado del evento. Vuelve a intentarlo."},503);
      }
      return jsonResponse({ok:true,verified:true,id});
    }
    if (action === "delete-event" || action === "delete-act" || action === "approve-event") {
      const id = String(body.id ?? "");
      if (!id) return jsonResponse({error:"Falta el identificador."},400);
      const table = action === "delete-act" ? "actos" : "eventos";
      if (action === "approve-event") {
        await env.DB.prepare("UPDATE eventos SET publicado=1 WHERE id=?").bind(id).run();
        const approved = await env.DB.prepare("SELECT publicado FROM eventos WHERE id=? LIMIT 1").bind(id).first<{publicado:number}>();
        if (!approved || Number(approved.publicado) !== 1) return jsonResponse({error:"Cloudflare no ha confirmado la publicación del evento."},503);
      } else {
        await env.DB.prepare("DELETE FROM " + table + " WHERE id=?").bind(id).run();
        const remaining = await env.DB.prepare("SELECT id FROM " + table + " WHERE id=? LIMIT 1").bind(id).first<{id:string}>();
        if (remaining) return jsonResponse({error:"Cloudflare no ha confirmado la eliminación."},503);
      }
      return jsonResponse({ok:true,verified:true});
    }
    return jsonResponse({error:"Operación no reconocida."},400);
  } catch (error) {
    console.error("[admin content write]",error);
    return jsonResponse({error:error instanceof Error?error.message:"No se pudo guardar el contenido."},500);
  }
}

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const requestRuntime = request as Request & { runtime?: { cloudflare?: { env?: CloudflareEnv } } };
      // Nitro expone los bindings en request.runtime.cloudflare.env.
      // El segundo argumento solo existe en el Worker nativo sin el adaptador de Nitro.
      const runtimeEnv = { ...(requestRuntime.runtime?.cloudflare?.env ?? {}), ...((env as CloudflareEnv | undefined) ?? {}) } as CloudflareEnv;
      const publicDataResponse = await handlePublicData(request, runtimeEnv);
      if (publicDataResponse) return publicDataResponse;
      const contentResponse = await handleContentApi(request, runtimeEnv);
      if (contentResponse) return contentResponse;
      const mediaResponse = await handleB2Request(request, runtimeEnv);
      if (mediaResponse) return mediaResponse;
      const shareResponse = await handleNewsShare(request, runtimeEnv);
      if (shareResponse) return shareResponse;
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};

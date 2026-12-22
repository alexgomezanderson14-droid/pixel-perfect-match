import type { PenyaAward } from "@/components/PenyaAwards";
export type PenyaInsigniaKind = "redonda" | "cuadrada" | "playback";
export type PenyaInsignia = { url?: string; path?: string; name?: string; halo?: string };
export type PenyaInsigniaMap = Record<string, PenyaInsignia>;
export const PENYA_INSIGNIA_KEY = "penyes_insignias_json";
let cached: Promise<PenyaInsigniaMap> | null = null;
export function insigniaId(kind: PenyaInsigniaKind, position: number) { return kind + "_" + position; }
export function loadPenyaInsignias(): Promise<PenyaInsigniaMap> {
 if (!cached) cached = fetch("/api/public-data", { cache: "no-store" })
  .then(async response => {
   if (!response.ok) throw new Error("No se pudieron cargar las insignias.");
   const payload = await response.json() as { site_content?: Array<{ clave: string; valor: string }> };
   const row = (payload.site_content || []).find(item => item.clave === PENYA_INSIGNIA_KEY);
   const parsed = JSON.parse(row?.valor || "{}");
   return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as PenyaInsigniaMap : {};
  })
  .catch((): PenyaInsigniaMap => ({}));
 return cached;
}
export async function savePenyaInsignias(value: PenyaInsigniaMap) {
 const response = await fetch("/api/penya-insignias", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ insignias: value }),
 });
 const result = await response.json() as { error?: string; verified?: boolean };
 if (!response.ok || !result.verified) throw new Error(result.error || "No se han podido guardar las insignias.");
 cached = Promise.resolve(value);
}

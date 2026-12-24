import { lazy, Suspense, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { z } from "zod";
import { uploadMediaFile } from "@/lib/media-upload";
import { supabase } from "@/integrations/supabase/client";

const FestMap = lazy(() => import("@/components/FestMap"));

const TIPOS = ["image/jpeg", "image/png", "image/webp"];
const schema = z.object({
  nombre: z.string().trim().min(2, "El nombre debe tener al menos 2 caracteres").max(80, "Máximo 80 caracteres"),
  direccion: z.string().trim().max(200, "Máximo 200 caracteres"),
  tipo_musica: z.string().trim().max(80),
  instagram: z.string().trim().max(100),
});

export default function AddPenyaForm({ onClose, onSaved, initialName = "", municipality = "alfas" }: { onClose: () => void; onSaved: () => void; initialName?: string; municipality?: "alfas" | "la-nucia" }) {
  const [selectedMunicipality, setSelectedMunicipality] = useState<"alfas" | "la-nucia">(municipality);
  const [nombre, setNombre] = useState(initialName);
  const [direccion, setDireccion] = useState("");
  const [tipoMusica, setTipoMusica] = useState("Variada");
  const [instagram, setInstagram] = useState("");
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [foto, setFoto] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const buscar = async () => {
    setError("");
    if (!direccion.trim()) return setError("Escribe una calle o dirección para buscarla.");
    setBusy(true);
    try {
      const townName = selectedMunicipality === "la-nucia" ? "La Nucía" : "l'Alfàs del Pi";
      const queries = [direccion.trim() + ", " + townName + ", Alicante, España"];
      let found: { lat: string; lon: string } | undefined;
      for (const query of queries) {
        const params = new URLSearchParams({
          format: "jsonv2",
          limit: "1",
          countrycodes: "es",
          q: query,
          viewbox: selectedMunicipality === "la-nucia" ? "-0.16,38.64,-0.07,38.56" : "-0.16,38.62,-0.06,38.54",
          bounded: "1",
        });
        const response = await fetch("https://nominatim.openstreetmap.org/search?" + params.toString(), {
          headers: { Accept: "application/json" },
        });
        if (!response.ok) continue;
        const results = await response.json();
        if (results?.[0]) { found = results[0]; break; }
      }
      if (!found) {
        setError("No hemos podido localizar esa calle automáticamente. Acércate al mapa y marca el punto exacto; también puedes dejar la dirección escrita.");
        return;
      }
      setPos({ lat: Number(found.lat), lng: Number(found.lon) });
    } catch {
      setError("No se pudo consultar el buscador de calles. Marca el punto directamente en el mapa.");
    } finally {
      setBusy(false);
    }
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const v = schema.safeParse({ nombre, direccion, tipo_musica: tipoMusica, instagram });
    if (!v.success) return setError(v.error.issues[0]?.message ?? "Revisa los datos.");
    const outsideTown = pos && (selectedMunicipality === "la-nucia"
      ? (pos.lat < 38.56 || pos.lat > 38.64 || pos.lng < -0.17 || pos.lng > -0.07)
      : (pos.lat < 38.52 || pos.lat > 38.62 || pos.lng < -0.15 || pos.lng > -0.02));
    if (outsideTown) {
      return setError("La ubicación seleccionada parece estar fuera de " + (selectedMunicipality === "la-nucia" ? "La Nucía" : "l’Alfàs del Pi") + ". Acércate al municipio en el mapa y vuelve a marcarla.");
    }
    if (foto && !TIPOS.includes(foto.type)) return setError("La foto debe ser JPG, PNG o WEBP.");
    if (foto && foto.size > 5 * 1024 * 1024) return setError("La foto no puede superar los 5 MB.");

    setBusy(true);
    try {
      let fotoPath: string | null = null;
      if (foto) fotoPath = (await uploadMediaFile(foto, "penyes", false)).url;
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const response = await fetch("/api/penya-proposals", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(accessToken ? { authorization: "Bearer " + accessToken } : {}),
        },
        credentials: "same-origin",
        body: JSON.stringify({
          nombre: v.data.nombre,
          direccion: v.data.direccion || null,
          lat: pos?.lat ?? null,
          lng: pos?.lng ?? null,
          foto_url: fotoPath,
          auto_approve: true,
          tipo_musica: v.data.tipo_musica || "Variada",
          instagram: v.data.instagram.replace(/^@/, ""),
          municipio: selectedMunicipality,
        }),
      });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error || "No se ha podido enviar la solicitud de la peña.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la peña. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[2147483200] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <form onSubmit={enviar} onClick={(e) => e.stopPropagation()} className="max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-1rem)] w-full max-w-lg space-y-4 overflow-y-auto overscroll-contain rounded-[2rem] border border-border bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-foreground shadow-2xl sm:p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-2xl font-bold text-primary">Añadir peña</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="glass-btn h-9 w-9">✕</button>
        </div>
        <label className="block space-y-1 text-sm font-bold">
          <span>Pueblo *</span>
          <select value={selectedMunicipality} onChange={(e) => setSelectedMunicipality(e.target.value as "alfas" | "la-nucia")} className="w-full rounded-full border border-input bg-glass px-4 py-2.5 font-normal">
            <option value="alfas">l’Alfàs del Pi</option>
            <option value="la-nucia">La Nucía</option>
          </select>
        </label>
        <label className="block space-y-1 text-sm font-bold">
          <span>Nombre de la peña *</span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} className="w-full rounded-full border border-input bg-glass px-4 py-2.5 font-normal outline-none focus:ring-2 focus:ring-ring" />
        </label>
        <div className="space-y-1 text-sm font-bold">
          <span>Ubicación (opcional)</span>
          <div className="flex gap-2">
            <input value={direccion} onChange={(e) => setDireccion(e.target.value)} maxLength={200} placeholder="Dirección (ej. Calle Mayor, 5)" className="min-w-0 flex-1 rounded-full border border-input bg-glass px-4 py-2.5 font-normal outline-none focus:ring-2 focus:ring-ring" />
            <button type="button" onClick={buscar} disabled={busy} className="glass-btn shrink-0 px-4 py-2">{busy ? "Buscando…" : "Buscar"}</button>
          </div>
          <p className="font-normal text-muted-foreground">Escribe la dirección. Si quieres, busca la calle o marca el punto exacto en el mapa. También puedes enviar la solicitud sin coordenadas y añadirlas más adelante.</p>
          <div className="h-56 overflow-hidden rounded-2xl">
            <ClientOnly fallback={<div className="h-full animate-pulse bg-muted" />}>
              <Suspense fallback={<div className="h-full animate-pulse bg-muted" />}>
                <FestMap municipality={selectedMunicipality} lugares={[]} pick={pos} onPick={(lat, lng) => setPos({ lat, lng })} />
              </Suspense>
            </ClientOnly>
          </div>
        </div>
        <label className="block space-y-1 text-sm font-bold">
          <span>Tipo de música</span>
          <select value={tipoMusica} onChange={(e) => setTipoMusica(e.target.value)} className="w-full rounded-full border border-input bg-glass px-4 py-2.5 font-normal"><option>Variada</option><option>Reggaetón</option><option>Pop / comercial</option><option>Rock</option><option>Electrónica</option><option>Remember</option><option>Otra</option></select>
        </label>
        <label className="block space-y-1 text-sm font-bold"><span>Instagram (opcional)</span><input value={instagram} onChange={(e) => setInstagram(e.target.value)} maxLength={100} placeholder="@nombredepenya" className="w-full rounded-full border border-input bg-glass px-4 py-2.5 font-normal" /></label>
        <div className="space-y-2 text-sm font-bold">
          <span>Fotografía de la peña (opcional · JPG, PNG o WEBP, máx. 5 MB)</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-primary/20 bg-background px-3 py-2 text-center text-xs font-bold text-primary">▧ Elegir de la galería<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} className="sr-only" /></label>
            <label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-primary/20 bg-background px-3 py-2 text-center text-xs font-bold text-primary">◎ Hacer una foto<input type="file" accept="image/*" capture="environment" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} className="sr-only" /></label>
          </div>
          {foto && <p className="text-xs font-normal text-muted-foreground">Imagen seleccionada: {foto.name}</p>}
        </div>
        {error && <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">La peña se guardará directamente y aparecerá publicada en el pueblo que has seleccionado. La foto y la ubicación exacta son opcionales.</p>
        <button disabled={busy} className="w-full rounded-full bg-pink px-6 py-3 font-bold text-brown disabled:opacity-60">{busy ? "Guardando…" : "Añadir peña"}</button>
      </form>
    </div>
  );
}

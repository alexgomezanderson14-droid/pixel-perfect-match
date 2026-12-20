import { useState } from "react";
import { uploadMediaFile } from "@/lib/media-upload";
import { supabase } from "@/integrations/supabase/client";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function AddPenyaEventForm({ penyaId, penyaName, onClose, onSaved }: {
  penyaId: string; penyaName: string; onClose: () => void; onSaved: (organizaEvento: boolean) => void;
}) {
  const [organizaEvento, setOrganizaEvento] = useState<"si" | "no">("si");
  const [dia, setDia] = useState("");
  const [hora, setHora] = useState("");
  const [titulo, setTitulo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [lugar, setLugar] = useState("");
  const [imagen, setImagen] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (organizaEvento === "si") {
      if (!titulo.trim() || !dia || !hora.trim() || !lugar.trim() || !imagen) {
        setError("Indica el nombre, fecha, hora, lugar y una imagen del evento.");
        return;
      }
      if (!IMAGE_TYPES.includes(imagen.type)) {
        setError("La imagen debe ser JPG, PNG o WEBP.");
        return;
      }
      if (imagen.size > 5 * 1024 * 1024) {
        setError("La imagen no puede superar los 5 MB.");
        return;
      }
    }

    setBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.access_token) throw new Error("Inicia sesión para actualizar la información de tu peña.");
      const headers = { "content-type": "application/json", "authorization": "Bearer " + sessionData.session.access_token, "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY };
      if (organizaEvento === "no") {
        const response = await fetch("/api/penya-profile", { method: "POST", headers, credentials: "same-origin", body: JSON.stringify({ penya_id: penyaId, event_status: false }) });
        const result = await response.json().catch(() => null) as { error?: string } | null;
        if (!response.ok) throw new Error(result?.error || "No se pudo guardar la respuesta.");
        onSaved(false);
        return;
      }

      const imageUrl = (await uploadMediaFile(imagen!, "penyes", false)).url;
      const response = await fetch("/api/events/proposals", { method:"POST", headers, credentials:"same-origin", body:JSON.stringify({ penya_id:penyaId, titulo:titulo.trim(), descripcion:descripcion.trim(), dia, hora:hora.trim(), lugar:lugar.trim(), imagen_url:imageUrl }) });
      const result = await response.json().catch(()=>null) as {error?:string}|null;
      if (!response.ok) throw new Error(result?.error || "No se ha podido enviar el evento.");

      onSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el evento. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[2100] flex items-end justify-center bg-brown/70 p-3 sm:items-center" onClick={onClose}>
      <form onSubmit={enviar} onClick={(e) => e.stopPropagation()} className="glass max-h-[92vh] w-full max-w-xl space-y-4 overflow-auto rounded-[2rem] bg-background p-6">
        <div className="flex items-start justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Colabora con la agenda</p><h2 className="mt-1 text-2xl font-bold text-primary">Evento · {penyaName}</h2></div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="glass-btn h-9 w-9 shrink-0">✕</button>
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-bold">¿Vais a organizar algún evento durante las fiestas?</legend>
          <div className="flex gap-3">
            <label className="flex flex-1 items-center gap-2 rounded-xl border border-input p-3"><input type="radio" name="organiza-evento" value="si" checked={organizaEvento === "si"} onChange={() => setOrganizaEvento("si")} /> Sí</label>
            <label className="flex flex-1 items-center gap-2 rounded-xl border border-input p-3"><input type="radio" name="organiza-evento" value="no" checked={organizaEvento === "no"} onChange={() => setOrganizaEvento("no")} /> No</label>
          </div>
        </fieldset>
        {organizaEvento === "si" && <>
          <label className="block space-y-1 text-sm font-bold">Nombre del evento *<input required maxLength={120} value={titulo} onChange={(e) => setTitulo(e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 font-normal" /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm font-bold">Fecha *<input required type="date" value={dia} onChange={(e) => setDia(e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 font-normal" /></label>
            <label className="block space-y-1 text-sm font-bold">Hora *<input required type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 font-normal" /></label>
          </div>
          <label className="block space-y-1 text-sm font-bold">Lugar *<input required maxLength={200} placeholder="Calle, plaza o dirección" value={lugar} onChange={(e) => setLugar(e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 font-normal" /></label>
          <label className="block space-y-1 text-sm font-bold">Imagen del evento *<input required type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setImagen(e.target.files?.[0] ?? null)} className="w-full text-sm font-normal" /><span className="text-xs font-normal text-muted-foreground">JPG, PNG o WEBP · máximo 5 MB</span></label>
          <label className="block space-y-1 text-sm font-bold">Descripción (opcional)<textarea maxLength={1000} rows={3} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="w-full rounded-xl border border-input bg-background px-3 py-2 font-normal" /></label>
          <p className="text-xs text-muted-foreground">El evento se publicará directamente en la sección «Eventos de peñas» y aparecerá asociado a {penyaName}.</p>
        </>}
        {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <button disabled={busy} className="w-full rounded-full bg-pink px-6 py-3 font-bold text-brown disabled:opacity-60">{busy ? "Guardando…" : organizaEvento === "si" ? "Enviar evento" : "Guardar: no organizamos evento"}</button>
      </form>
    </div>
  );
}

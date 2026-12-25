import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { uploadMediaFile } from "@/lib/media-upload";
import FestMap from "@/components/FestMap";
import { getPenyaPhotoImageStyle } from "@/lib/penya-photo";

const field = "w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
function resolveMediaUrl(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/^(https?:|data:|blob:)/i.test(raw) || raw.startsWith("/")) return raw;
  const path = raw.replace(/^\/+/, "");
  if (/^(penyes|eventos|actuaciones|noticias|site)\//i.test(path)) return "/media/" + path.split("/").map(encodeURIComponent).join("/");
  return "/media/penyes/" + path.split("/").map(encodeURIComponent).join("/");
}


const PREDEFINED_PENYA_TAGS = ["Charanga","DJ","Rock","Pop","Electrónica","Música variada","Ambiente familiar","Juvenil","Tradicional","Festera","Marchosa","Tranquila","Disfraces","Temática","Comparsa","Amigos","Abierta a todos","Infantil"];

export default function AdminPenyaEditor({ penya, onSaved, onCancel }: { penya: any; onSaved: () => void; onCancel: () => void }) {
  const [form, setForm] = useState({
    nombre: penya.nombre ?? "",
    direccion: penya.direccion ?? "",
    tipo_musica: penya.tipo_musica ?? "Variada",
    instagram: penya.instagram ?? "",
    informacion: penya.informacion ?? "",
    estado: penya.estado ?? "aprobada",
    tiene_evento: Boolean(penya.tiene_evento),
    miembros_actuales: penya.miembros_actuales == null ? "" : String(penya.miembros_actuales),
  });
  const [mapPick, setMapPick] = useState<{ lat: number; lng: number } | null>(penya.lat != null && penya.lng != null ? { lat: Number(penya.lat), lng: Number(penya.lng) } : null);
  const [foto, setFoto] = useState<File | null>(null);
  const [fotoPreview,setFotoPreview]=useState("");
  useEffect(()=>{if(!foto){setFotoPreview("");return;}const url=URL.createObjectURL(foto);setFotoPreview(url);return()=>URL.revokeObjectURL(url);},[foto]);
  const [quitarFoto, setQuitarFoto] = useState(false);
  const [logoZoom,setLogoZoom]=useState(100);
  const [logoX,setLogoX]=useState(50);
  const [logoY,setLogoY]=useState(50);
  const imageDrag = useRef<{ pointerId: number; startX: number; startY: number; posX: number; posY: number; overflowX: number; overflowY: number; kind: "logo" | "block"; blockId?: string } | null>(null);
  const beginImageDrag = (event: React.PointerEvent<HTMLDivElement>, kind: "logo" | "block", blockId?: string) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const image = event.currentTarget.querySelector("img");
    if (!image || !image.naturalWidth || !image.naturalHeight) return;
    const block = kind === "block" ? blocks.find(item => item.id === blockId) : undefined;
    const zoom = (kind === "logo" ? logoZoom : block?.zoom ?? 100) / 100;
    const coverScale = Math.max(rect.width / image.naturalWidth, rect.height / image.naturalHeight) * zoom;
    const overflowX = Math.max(0, image.naturalWidth * coverScale - rect.width);
    const overflowY = Math.max(0, image.naturalHeight * coverScale - rect.height);
    imageDrag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, posX: kind === "logo" ? logoX : block?.positionX ?? 50, posY: kind === "logo" ? logoY : block?.positionY ?? 50, overflowX, overflowY, kind, ...(blockId !== undefined ? { blockId } : {}) };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveImageDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = imageDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const x = drag.overflowX > 0 ? Math.max(0, Math.min(100, drag.posX - (event.clientX - drag.startX) / drag.overflowX * 100)) : drag.posX;
    const y = drag.overflowY > 0 ? Math.max(0, Math.min(100, drag.posY - (event.clientY - drag.startY) / drag.overflowY * 100)) : drag.posY;
    if (drag.kind === "logo") { setLogoX(x); setLogoY(y); }
    else if (drag.blockId) setBlocks(old => old.map(block => block.id === drag.blockId ? { ...block, positionX: x, positionY: y } : block));
  };
  const endImageDrag = (event: React.PointerEvent<HTMLDivElement>) => { if (imageDrag.current?.pointerId === event.pointerId) imageDrag.current = null; };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  type ProfileBlock = { id: string; type: "text" | "photo" | "banner" | "video" | "link" | "highlight" | "list" | "tag"; title: string; content: string; url: string; featured?: boolean; zoom?: number; positionX?: number; positionY?: number; height?: number; colorStart?: string; colorEnd?: string; bannerMode?: "gradient" | "image" };
  const [blocks, setBlocks] = useState<ProfileBlock[]>([]);

  const [aceptaVisitas, setAceptaVisitas] = useState(false);
  const [visitasLoading, setVisitasLoading] = useState(true);
  const [blocksLoading, setBlocksLoading] = useState(true);
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  const [blocksMessage, setBlocksMessage] = useState("");
  useEffect(() => {
    let active = true;
    const loadProfileSettings = async () => {
      try {
        const response = await fetch("/api/penya-settings?penya_id=" + encodeURIComponent(penya.id), { cache: "no-store" });
        if (!response.ok) throw new Error("No se pudo consultar la ficha en Cloudflare.");
        const payload = await response.json() as { site_content?: Array<{ clave: string; valor: string }> };
        const content = Object.fromEntries((payload.site_content ?? []).map(row => [row.clave, row.valor]));
        const readSettings = (key: string) => {
          try {
            const parsed = JSON.parse(content[key] || "{}");
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
          } catch { return {}; }
        };
        const logo = readSettings("penyes_logos_ficha_json")[penya.id] || {};
        const memberSettings = readSettings("penyes_miembros_actuales_json");
        const visits = readSettings("penyes_visitas_json");
        const profileBlocks = readSettings("penyes_perfiles_json");
        if (!active) return;
        setLogoZoom(Math.max(50, Math.min(250, Number(logo.zoom) || 100)));
        setLogoX(Math.max(0, Math.min(100, Number(logo.x) || 50)));
        setLogoY(Math.max(0, Math.min(100, Number(logo.y) || 50)));
        if (Object.prototype.hasOwnProperty.call(memberSettings, penya.id)) {
          const value = memberSettings[penya.id];
          setForm(old => ({ ...old, miembros_actuales: value == null ? "" : String(value) }));
        }
        setAceptaVisitas(visits[penya.id] === true);
        const saved = profileBlocks[penya.id];
        setBlocks(Array.isArray(saved) ? saved : []);
      } catch (error) {
        if (active) setBlocksMessage("No se han podido cargar todos los ajustes de la peña: " + (error instanceof Error ? error.message : String(error)));
      } finally {
        if (active) { setVisitasLoading(false); setBlocksLoading(false); }
      }
    };
    void loadProfileSettings();
    return () => { active = false; };
  }, [penya.id]);
  const addBlock = (type: ProfileBlock["type"]) => setBlocks(old => { if(type==="tag" && old.filter(block=>block.type==="tag").length>=4) return old; return [...old, { id: crypto.randomUUID(), type, title: type === "text" ? "Nuestra historia" : type === "photo" ? "Un momento especial" : type === "banner" ? "Banner de la peña" : type === "tag" ? "Etiqueta nueva" : type === "video" ? "Vídeo de la peña" : type === "link" ? "Síguenos" : type === "list" ? "Lo que nos gusta" : "Lo que nos hace únicos", content: "", url: "", ...(type === "banner" ? { colorStart: "#173f52", colorEnd: "#c6a24b", height: 370, bannerMode: "gradient" as const, zoom: 100, positionX: 50, positionY: 50 } : {}) }]; });
  const normalizePenyaTag = (value:string)=>value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/^musica\s+/,"").replace(/[^a-z0-9]+/g," ").trim();
  const addPredefinedTag = (title: string) => setBlocks(old => { const existing=old.filter(block=>block.type==="tag"); if(existing.length>=4 || existing.some(block=>normalizePenyaTag(block.title)===normalizePenyaTag(title))) return old; return [...old,{id:crypto.randomUUID(),type:"tag",title,content:"",url:""}]; });
  const updateBlock = (id: string, key: keyof ProfileBlock, value: string | boolean | number) => setBlocks(old => old.map(block => block.id === id ? { ...block, [key]: value } : block));
  const featuredPhotoCount = blocks.filter(block => block.type === "photo" && block.featured && /^https?:\/\//i.test(block.url)).length;
  const featuredPhotos = blocks.filter(block => block.type === "photo" && block.featured && /^https?:\/\//i.test(block.url)).slice(0, 3).map(block => block.url);
  const moveBlock = (index: number, offset: number) => setBlocks(old => { const next = [...old]; const target = index + offset; if (target < 0 || target >= next.length) return old; const a = next[index]; const b = next[target]; if (!a || !b) return old; next[index] = b; next[target] = a; return next; });
  const uploadBannerImage = async (blockId: string, file: File | null) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) { setBlocksMessage("La imagen debe ser JPG, PNG o WEBP y no superar 5 MB."); return; }
    setUploadingBlockId(blockId); setBlocksMessage("");
    try {
      const uploaded = await uploadMediaFile(file, "penyes", false);
      setBlocks(old => old.map(block => block.id === blockId ? { ...block, url: uploaded.url, bannerMode: "image", zoom: block.zoom ?? 100, positionX: block.positionX ?? 50, positionY: block.positionY ?? 50 } : block));
      setBlocksMessage("Imagen de cabecera subida. Guarda los apartados para publicarla en la ficha.");
    } catch (err) { setBlocksMessage("No se ha podido subir la imagen: " + (err instanceof Error ? err.message : String(err))); }
    finally { setUploadingBlockId(null); }
  };
  const uploadBlockPhotos = async (blockId: string, files: FileList | null) => {
    const selected = Array.from(files ?? []);
    if (!selected.length) return;
    if (selected.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
      setBlocksMessage("Cada fotografía debe ser JPG, PNG o WEBP y no superar 5 MB.");
      return;
    }
    setUploadingBlockId(blockId); setBlocksMessage("");
    try {
      const urls: string[] = [];
      for (const file of selected) {
        const uploaded = await uploadMediaFile(file, "penyes/perfiles/" + penya.id);
        urls.push(uploaded.url);
      }
      setBlocks(old => {
        const index = old.findIndex(block => block.id === blockId);
        if (index < 0) return old;
        const current = old[index]!;
        const next = [...old];
        const currentHasPhoto = Boolean(current.url.trim());
        const firstNewPhoto = currentHasPhoto ? 0 : 1;
        if (!currentHasPhoto && urls[0]) next[index] = { ...current, url: urls[0], featured: false };
        const extraBlocks = urls.slice(firstNewPhoto).map((url, offset) => ({
          ...current,
          id: crypto.randomUUID(),
          title: current.title + " " + (offset + (currentHasPhoto ? 1 : 2)),
          url,
          featured: false,
        }));
        next.splice(index + 1, 0, ...extraBlocks);
        return next;
      });
      setBlocksMessage(selected.length > 1
        ? selected.length + " fotografías subidas. Guarda los apartados para publicarlas en la ficha."
        : "Fotografía subida. Guarda los apartados para publicarla en la ficha.");
    } catch (err) { setBlocksMessage("No se ha podido subir la fotografía: " + (err instanceof Error ? err.message : String(err))); }
    finally { setUploadingBlockId(null); }
  };
  const change = (key: string, value: string | boolean) => setForm(old => ({ ...old, [key]: value }));


  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (form.nombre.trim().length < 2) return setError("El nombre debe tener al menos 2 caracteres.");
    if (foto && (!["image/jpeg", "image/png", "image/webp"].includes(foto.type) || foto.size > 5 * 1024 * 1024)) {
      return setError("La foto debe ser JPG, PNG o WEBP y no superar 5 MB.");
    }
    const memberCountText = form.miembros_actuales.trim();
    const memberCount = memberCountText === "" ? null : Number(memberCountText);
    if (memberCount !== null && (!Number.isInteger(memberCount) || memberCount < 0 || memberCount > 999999)) {
      return setError("El número de miembros debe ser un número entero entre 0 y 999999.");
    }
    // La ubicación se selecciona directamente en el mapa; si no hay marcador, queda sin ubicación.
    const lat = mapPick?.lat ?? null;
    const lng = mapPick?.lng ?? null;
    setBusy(true);
    try {
      let foto_url = quitarFoto ? null : resolveMediaUrl(penya.foto_url) || null;
      if (foto) {
        const uploaded = await uploadMediaFile(foto, "penyes", false);
        foto_url = uploaded.url;
      }
      const penyaUpdate = {
        nombre: form.nombre.trim(),
        direccion: form.direccion.trim() || null,
        lat, lng,
        tipo_musica: form.tipo_musica,
        instagram: form.instagram.trim().replace(/^@/, ""),
        informacion: form.informacion.trim(),
        estado: form.estado,
        tiene_evento: form.tiene_evento,
        foto_url,
        miembros_actuales: memberCount,
      };
      const normalizedBlocks = blocks.map(block => {
        const featured = block.type === "photo" && block.featured === true && /^https?:\/\//i.test(block.url);
        return { ...block, featured, title: block.title.trim().slice(0, 100), content: block.content.trim().slice(0, 5000), url: block.url.trim().slice(0, 1000) };
      });
      let accessToken = "";
      try { const { data: sessionData } = await supabase.auth.getSession(); accessToken = sessionData.session?.access_token || ""; } catch { /* La cookie de administración de Cloudflare puede autorizar sin sesión de usuario. */ }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (accessToken) headers.Authorization = "Bearer " + accessToken;
      const response = await fetch("/api/penya-profile", {
        method: "POST",
        headers,
        body: JSON.stringify({
          penya_id: penya.id,
          penya: penyaUpdate,
          settings: {
            penyes_visitas_json: aceptaVisitas,
            penyes_logos_ficha_json: { zoom: logoZoom, x: logoX, y: logoY },
            penyes_miembros_actuales_json: memberCount,
            penyes_perfiles_json: normalizedBlocks,
          },
        }),
      });
      const result = await response.json() as { error?: string; verified?: boolean };
      if (!response.ok || !result.verified) throw new Error(result.error || "Cloudflare no ha confirmado el guardado de la peña.");
      setBlocks(normalizedBlocks);
      setBlocksMessage("Ficha y apartados personalizados guardados.");
      onSaved();
    } catch (err) {
      const detail = err && typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message)
        : err instanceof Error ? err.message : String(err);
      setError(detail || "No se pudo guardar la ficha.");
    } finally {
      setBusy(false);
    }
  };

  const fotoUrl = resolveMediaUrl(penya.foto_url);

  return <form onSubmit={save} className="admin-penya-editor glass space-y-4 rounded-[1.6rem] border border-primary/15 p-4 shadow-sm sm:p-6">
    <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-muted-foreground">Ficha de peña</p><h3 className="text-lg font-bold">Editar {penya.nombre}</h3></div><button type="button" onClick={onCancel} className="glass-btn rounded-full px-4 py-2 text-xs font-bold">Cancelar</button></div>
    <label className="block space-y-1 text-sm font-semibold">Nombre de la peña<input className={field} maxLength={80} value={form.nombre} onChange={e=>change("nombre",e.target.value)} required /></label>
    <section className="rounded-2xl border border-primary/20 bg-primary/[.035] p-3 sm:p-4"><div className="flex items-center gap-3"><div className="h-20 w-20 shrink-0 touch-none overflow-hidden rounded-full border-2 border-white bg-white shadow-sm" onPointerDown={e=>beginImageDrag(e,"logo")} onPointerMove={moveImageDrag} onPointerUp={endImageDrag} onPointerCancel={endImageDrag} onLostPointerCapture={endImageDrag}>{(fotoPreview||(!quitarFoto&&fotoUrl))?<img draggable={false} src={fotoPreview||fotoUrl} alt={"Foto de perfil de "+penya.nombre} style={getPenyaPhotoImageStyle({zoom:logoZoom,x:logoX,y:logoY})} className="h-full w-full select-none object-cover"/>:<span className="grid h-full w-full place-items-center text-2xl font-black text-primary">{form.nombre.trim().slice(0,1).toUpperCase()||"＋"}</span>}</div><div className="min-w-0 flex-1"><p className="text-sm font-extrabold text-primary">Foto de perfil de la peña</p><p className="mt-0.5 text-xs text-muted-foreground">Es el logotipo o imagen que identifica a la peña en las tarjetas y el mapa.</p><div className="mt-2 flex flex-wrap gap-2"><label className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-full bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground">＋ {fotoPreview||fotoUrl?"Cambiar foto":"Añadir foto"}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{setFoto(e.target.files?.[0]??null);setQuitarFoto(false);}}/></label><label className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-full border border-primary/25 bg-background px-4 py-2 text-xs font-bold text-primary">◎ Hacer foto<input className="sr-only" type="file" accept="image/*" capture="environment" onChange={e=>{setFoto(e.target.files?.[0]??null);setQuitarFoto(false);}}/></label></div>{foto&&<p className="mt-1 truncate text-[10px] text-muted-foreground">{foto.name}</p>}{fotoUrl&&<label className="mt-2 flex items-center gap-2 text-xs text-destructive"><input type="checkbox" checked={quitarFoto} onChange={e=>setQuitarFoto(e.target.checked)}/> Quitar foto actual</label>}</div></div><details className="mt-3 rounded-xl border border-border bg-background px-3 py-2"><summary className="cursor-pointer text-xs font-bold text-muted-foreground">Ajustar encuadre (opcional)</summary><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="block space-y-1 text-xs font-semibold">Escala · {logoZoom}%<input type="range" min="25" max="400" value={logoZoom} onChange={e=>setLogoZoom(Number(e.target.value))} className="w-full accent-primary"/></label><p className="self-center text-xs text-muted-foreground">También puedes arrastrar la imagen dentro del círculo para recolocarla.</p><button type="button" onClick={()=>{setLogoZoom(100);setLogoX(50);setLogoY(50);}} className="rounded-full border px-3 py-2 text-xs font-bold sm:col-span-2">Restablecer encuadre</button></div></details><p className="mt-2 text-[10px] text-muted-foreground">JPG, PNG o WEBP · máximo 5 MB. Se aplica al guardar la ficha.</p></section>
    <label className="block space-y-1 text-sm font-semibold">Dirección / ubicación<input className={field} maxLength={200} value={form.direccion} onChange={e=>change("direccion",e.target.value)} /></label>
    <label className="block space-y-1 text-sm font-semibold">Número de miembros (opcional)<input className={field} type="number" inputMode="numeric" min="0" max="999999" step="1" placeholder="Dejar vacío para no mostrarlo" value={form.miembros_actuales} onChange={e=>change("miembros_actuales",e.target.value)} /><span className="block text-xs font-normal text-muted-foreground">Si lo rellenas, aparecerá como etiqueta en la ficha pública de la peña.</span></label>
    <details className="rounded-2xl border border-border/70 bg-background px-3 py-2"><summary className="cursor-pointer text-sm font-bold">Ubicación en el mapa <span className="text-xs font-normal text-muted-foreground">(opcional)</span></summary><div className="mt-3"><section className="space-y-2 rounded-2xl border border-border/70 bg-background p-3"><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-bold">Ubicación en el mapa</p><p className="text-xs text-muted-foreground">Pulsa sobre el mapa para colocar el marcador o arrástralo para ajustar el punto.</p></div><button type="button" onClick={()=>setMapPick(null)} disabled={!mapPick} className="shrink-0 rounded-full border px-3 py-2 text-xs font-bold disabled:opacity-40">Quitar ubicación</button></div><div className="h-64 overflow-hidden rounded-xl border border-border sm:h-80"><FestMap lugares={[]} pick={mapPick} onPick={(lat,lng)=>setMapPick({lat,lng})}/></div><p className="text-xs text-muted-foreground">{mapPick ? `Ubicación seleccionada: ${mapPick.lat.toFixed(6)}, ${mapPick.lng.toFixed(6)}` : "Esta peña no tiene ubicación. Selecciona un punto en el mapa si quieres que aparezca en él."}</p></section></div></details>
    <details className="rounded-2xl border border-border/70 bg-white/45 px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold"><span>Más información y visibilidad</span><span className="text-xs text-muted-foreground">Opcional ⌄</span></summary>
      <div className="mt-4 space-y-4">
    <label className="block space-y-1 text-sm font-semibold">Tipo de música<input className={field} maxLength={80} value={form.tipo_musica} onChange={e=>change("tipo_musica",e.target.value)} /></label>
    <label className="block space-y-1 text-sm font-semibold">Instagram<input className={field} maxLength={100} value={form.instagram} onChange={e=>change("instagram",e.target.value)} placeholder="@cuenta" /></label>
    <label className="block space-y-1 text-sm font-semibold">Descripción personalizada (opcional)<textarea className={field} rows={3} maxLength={1000} value={form.informacion} onChange={e=>change("informacion",e.target.value)} placeholder="Cada peña puede escribir aquí su propia descripción." /></label>
    <div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={form.tiene_evento} onChange={e=>change("tiene_evento",e.target.checked)} /> Organiza evento</label></div>
    <section className="rounded-xl border border-border/70 bg-muted/35 p-3"><label className="flex items-start gap-3 text-sm font-semibold"><input type="checkbox" className="mt-0.5" checked={aceptaVisitas} disabled={visitasLoading} onChange={e=>setAceptaVisitas(e.target.checked)} /><span><span className="block font-bold">Aceptamos visitas</span><span className="mt-0.5 block text-xs font-normal text-muted-foreground">Indica si la peña está abierta a recibir visitas.</span></span></label></section>
    <label className="block space-y-1 text-sm font-semibold">Estado<select className={field} value={form.estado} onChange={e=>change("estado",e.target.value)}><option value="aprobada">Visible en la web</option><option value="pendiente">Pendiente / ocultar</option><option value="rechazada">Rechazada / ocultar</option></select></label>
      </div>
    </details>

      <section className="rounded-xl border border-primary/15 bg-primary/[.035] p-3"><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-extrabold text-primary">Etiquetas de estilo</p><p className="mt-0.5 text-[11px] text-muted-foreground">Elige hasta 4 para resumir cómo es vuestra peña.</p></div><span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-primary">{blocks.filter(block=>block.type==="tag").length}/4</span></div><div className="mt-3 flex flex-wrap gap-2">{PREDEFINED_PENYA_TAGS.map(tag=>{const selected=blocks.some(block=>block.type==="tag"&&normalizePenyaTag(block.title)===normalizePenyaTag(tag));const full=blocks.filter(block=>block.type==="tag").length>=4;return <button key={tag} type="button" disabled={!selected&&full} onClick={()=>selected?setBlocks(old=>old.filter(block=>!(block.type==="tag"&&block.title.trim().toLocaleLowerCase("es")===tag.toLocaleLowerCase("es")))):addPredefinedTag(tag)} className={"rounded-full border px-3 py-1.5 text-[11px] font-semibold transition "+(selected?"border-primary bg-primary text-primary-foreground": "border-border bg-white text-foreground hover:border-primary/40")+" disabled:cursor-not-allowed disabled:opacity-35"}>{selected?"✓ ":"＋ "}{tag}</button>})}</div><p className="mt-2 text-[10px] text-muted-foreground">También puedes añadir una etiqueta propia desde «Más tipos de contenido».</p></section>
    <details className="rounded-2xl border border-border/70 bg-white/55 p-4 sm:p-5"><summary className="cursor-pointer text-sm font-extrabold text-primary">Contenido de la ficha y apartados adicionales · {blocks.length}</summary><section className="mt-4 space-y-4">
      <div><h4 className="text-base font-extrabold">Contenido de la ficha</h4><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Añade solo lo que quieras mostrar. Los apartados se pueden abrir para editarlos y se publican en el mismo orden.</p></div>
      {blocksLoading ? <p className="text-sm text-muted-foreground">Cargando apartados…</p> : <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([{type:"text",label:"＋ Texto"},{type:"photo",label:"＋ Fotos"},{type:"banner",label:"＋ Banner"},{type:"link",label:"＋ Enlace"}] as const).map(item=><button key={item.type} type="button" onClick={()=>addBlock(item.type)} className="min-h-11 rounded-xl border border-primary/20 bg-background px-3 py-2 text-xs font-bold text-primary hover:bg-primary/5">{item.label}</button>)}
        </div>
        <details className="rounded-xl border border-border bg-background px-3 py-2">
          <summary className="cursor-pointer text-xs font-bold text-muted-foreground">Más tipos de contenido</summary>
          <div className="mt-2 flex flex-wrap gap-2">{([{type:"tag",label:"Etiqueta"},{type:"video",label:"Vídeo"},{type:"highlight",label:"Destacado"},{type:"list",label:"Lista"}] as const).map(item=><button key={item.type} type="button" onClick={()=>addBlock(item.type)} className="rounded-lg border px-3 py-2 text-xs font-semibold">{item.label}</button>)}</div>
        </details>
        {blocks.length===0&&<p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Todavía no hay apartados adicionales. Añade una historia, fotos, vídeos, enlaces o cualquier otro contenido.</p>}
        <div className="space-y-3">
          {blocks.map((block,index)=><details key={block.id} className="rounded-xl border border-border bg-background p-3"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold"><span>{({text:"Texto",photo:"Fotografía",banner:"Banner",tag:"Etiqueta",video:"Vídeo",link:"Enlace",highlight:"Destacado",list:"Lista"} as Record<string,string>)[block.type]} · {block.title||"Sin título"}</span><span className="text-xs text-muted-foreground">Editar⌄</span></summary><article className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-extrabold uppercase tracking-wide text-primary">{({text:"Texto",photo:"Fotografía",banner:"Banner principal",tag:"Etiqueta",video:"Vídeo",link:"Enlace",highlight:"Destacado",list:"Lista"} as Record<string,string>)[block.type]} · Apartado {index+1}</span><div className="flex gap-1"><button type="button" disabled={index===0} onClick={()=>moveBlock(index,-1)} className="rounded-lg border px-2 py-1 text-xs disabled:opacity-30" aria-label="Mover arriba">↑</button><button type="button" disabled={index===blocks.length-1} onClick={()=>moveBlock(index,1)} className="rounded-lg border px-2 py-1 text-xs disabled:opacity-30" aria-label="Mover abajo">↓</button><button type="button" onClick={()=>setBlocks(old=>old.filter(item=>item.id!==block.id))} className="rounded-lg border border-destructive/30 px-2 py-1 text-xs font-bold text-destructive">Eliminar</button></div></div>
            <label className="block space-y-1 text-xs font-semibold">Título<input className={field} maxLength={100} value={block.title} onChange={e=>updateBlock(block.id,"title",e.target.value)} placeholder="Título del apartado"/></label>
            {(block.type==="text"||block.type==="highlight"||block.type==="list")&&<label className="block space-y-1 text-xs font-semibold">{block.type==="list"?"Elementos (uno por línea)":"Contenido"}<textarea className={field} rows={block.type==="list"?4:5} maxLength={5000} value={block.content} onChange={e=>updateBlock(block.id,"content",e.target.value)} placeholder={block.type==="list"?"Convivencia\nMúsica\nDisfraces":"Escribe aquí lo que quieras contar…"} /></label>}
            {(block.type==="photo"||block.type==="banner"||block.type==="video"||block.type==="link")&&<div className="space-y-3">{block.type==="banner"?<div className="space-y-3 rounded-xl border border-primary/15 bg-primary/[.035] p-3"><p className="text-xs font-bold text-primary">Diseño del banner de cabecera</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>updateBlock(block.id,"bannerMode","gradient")} className={"rounded-lg border px-3 py-2 text-xs font-bold "+((block.bannerMode||"gradient")==="gradient"?"border-primary bg-primary/10 text-primary":"border-border")}>Degradado de dos colores</button><button type="button" onClick={()=>updateBlock(block.id,"bannerMode","image")} className={"rounded-lg border px-3 py-2 text-xs font-bold "+(block.bannerMode==="image"?"border-primary bg-primary/10 text-primary":"border-border")}>Imagen de cabecera</button></div>{(block.bannerMode||"gradient")==="gradient"?<><div className="grid grid-cols-2 gap-3"><label className="flex flex-col gap-2 text-xs font-semibold">Color izquierdo<input type="color" value={block.colorStart||"#173f52"} onChange={e=>updateBlock(block.id,"colorStart",e.target.value)} className="h-11 w-full cursor-pointer rounded-lg border border-input bg-background p-1"/></label><label className="flex flex-col gap-2 text-xs font-semibold">Color derecho<input type="color" value={block.colorEnd||"#c6a24b"} onChange={e=>updateBlock(block.id,"colorEnd",e.target.value)} className="h-11 w-full cursor-pointer rounded-lg border border-input bg-background p-1"/></label></div><div className="h-20 rounded-xl border border-black/10" style={{background:`linear-gradient(90deg,${block.colorStart||"#173f52"},${block.colorEnd||"#c6a24b"})`}}/></>:<><label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-primary/20 bg-white px-3 py-2 text-center text-xs font-bold text-primary">▧ {block.url?"Cambiar imagen de cabecera":"Subir imagen de cabecera"}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingBlockId===block.id} onChange={e=>{void uploadBannerImage(block.id,e.currentTarget.files?.[0]||null);e.currentTarget.value="";}}/></label><p className="text-[10px] leading-relaxed text-muted-foreground">JPG, PNG o WEBP · Máx. 5 MB. La imagen se guarda en el almacenamiento de la web.</p>{uploadingBlockId===block.id&&<p className="text-xs font-bold text-primary">Subiendo imagen…</p>}{block.url&&<div className="space-y-2"><div onPointerDown={e=>beginImageDrag(e,"block",block.id)} onPointerMove={moveImageDrag} onPointerUp={endImageDrag} onPointerCancel={endImageDrag} onLostPointerCapture={endImageDrag} className="touch-none cursor-grab overflow-hidden rounded-lg bg-muted active:cursor-grabbing" style={{aspectRatio:"16 / 5"}}><img draggable={false} src={block.url} alt="Vista previa de la imagen de cabecera" className="h-full w-full select-none object-cover" style={{objectPosition:`${block.positionX??50}% ${block.positionY??50}%`,transform:`scale(${(block.zoom??100)/100})`,transformOrigin:`${block.positionX??50}% ${block.positionY??50}%`}}/></div><label className="block space-y-1 text-xs font-semibold">Zoom · {block.zoom??100}%<input type="range" min="25" max="300" value={block.zoom??100} onChange={e=>updateBlock(block.id,"zoom",Number(e.target.value))} className="w-full accent-primary"/></label><p className="text-[10px] text-muted-foreground">Puedes arrastrar la imagen para ajustar el encuadre.</p><button type="button" onClick={()=>setBlocks(old=>old.map(item=>item.id===block.id?{...item,url:"",bannerMode:"image",zoom:100,positionX:50,positionY:50}:item))} className="rounded-full border border-destructive/30 px-3 py-2 text-xs font-bold text-destructive">Quitar imagen</button></div>}</>}</div>:<><label className="block space-y-1 text-xs font-semibold">{block.type==="photo"?"Dirección de la fotografía (URL opcional)":block.type==="video"?"Enlace de YouTube, Vimeo o vídeo MP4":"Dirección del enlace"}<input className={field} type="url" maxLength={1000} value={block.url} onChange={e=>updateBlock(block.id,"url",e.target.value)} placeholder="Pega aquí un enlace si lo tienes"/></label>{block.type==="photo"&&<div className="rounded-xl border border-primary/15 bg-primary/[.035] p-3"><p className="mb-2 text-xs font-bold text-primary">Añadir imagen desde el móvil o el ordenador</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-primary/20 bg-white px-3 py-2 text-center text-xs font-bold text-primary transition hover:bg-primary/5">▧ Elegir de la galería<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploadingBlockId===block.id} onChange={e=>{void uploadBlockPhotos(block.id,e.currentTarget.files);e.currentTarget.value="";}}/></label><label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-primary/20 bg-white px-3 py-2 text-center text-xs font-bold text-primary transition hover:bg-primary/5">◎ Hacer una foto<input className="sr-only" type="file" accept="image/*" capture="environment" disabled={uploadingBlockId===block.id} onChange={e=>{void uploadBlockPhotos(block.id,e.currentTarget.files);e.currentTarget.value="";}}/></label></div><p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">Puedes seleccionar varias fotos a la vez; cada una se añadirá como un apartado independiente. JPG, PNG o WEBP · Máx. 5 MB por imagen.</p>{uploadingBlockId===block.id&&<p role="status" className="mt-2 text-xs font-bold text-primary">Subiendo imagen…</p>}</div>}</>}</div>}
            {block.type==="link"&&<label className="block space-y-1 text-xs font-semibold">Texto del enlace<input className={field} maxLength={300} value={block.content} onChange={e=>updateBlock(block.id,"content",e.target.value)} placeholder="Visita nuestra página"/></label>}
            {block.type==="photo"&&<label className="block space-y-1 text-xs font-semibold">Descripción de la foto<input className={field} maxLength={300} value={block.content} onChange={e=>updateBlock(block.id,"content",e.target.value)} placeholder="Nuestra peña en las fiestas…"/></label>}
            {block.type==="photo"&&block.url.trim()&&<div className="grid gap-3 rounded-xl border border-primary/15 bg-white/80 p-3 sm:grid-cols-2"><div className="sm:col-span-2"><p className="text-xs font-extrabold text-primary">{(block.type as string)==="banner"?"Encuadre del banner panorámico":"Encuadre de esta fotografía"}</p><p className="mt-1 text-[10px] text-muted-foreground">Ajustes independientes para esta imagen; se guardan con el apartado.</p><div onPointerDown={e=>beginImageDrag(e,"block",block.id)} onPointerMove={moveImageDrag} onPointerUp={endImageDrag} onPointerCancel={endImageDrag} onLostPointerCapture={endImageDrag} className="mt-2 touch-none select-none cursor-grab overflow-hidden rounded-lg bg-muted active:cursor-grabbing" style={{aspectRatio:(block.type as string)==="banner"?"16 / 5":"4 / 3"}}><img draggable={false} src={block.url} alt="Vista previa del encuadre; arrastra para mover la imagen" className={"h-full w-full select-none "+"object-cover"} style={{objectPosition:`${block.positionX??50}% ${block.positionY??50}%`,transform:`scale(${(block.zoom??100)/100})`,transformOrigin:`${block.positionX??50}% ${block.positionY??50}%`}}/></div><p className="mt-1 text-[10px] text-muted-foreground">Arrastra la imagen con el ratón o el dedo para ajustar su encuadre.</p></div><label className="block space-y-1 text-xs font-semibold">Zoom · {block.zoom??100}%<input type="range" min="25" max="400" value={block.zoom??100} onChange={e=>updateBlock(block.id,"zoom",Number(e.target.value))} className="w-full accent-primary"/></label><p className="self-center text-xs text-muted-foreground">Arrastra la imagen en la vista previa para ajustar su posición horizontal y vertical.</p>{(block.type as string)==="banner"&&<label className="block space-y-1 text-xs font-semibold">Altura del banner · {block.height??370} px<input type="range" min="220" max="520" step="10" value={block.height??370} onChange={e=>updateBlock(block.id,"height",Number(e.target.value))} className="w-full accent-primary"/></label>}<button type="button" onClick={()=>setBlocks(old=>old.map(item=>item.id===block.id?{...item,zoom:100,positionX:50,positionY:50,height:370}:item))} className="self-end rounded-full border px-3 py-2 text-xs font-bold">Restablecer encuadre</button></div>}
            {block.type==="photo"&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary/[0.045] p-3"><label className="flex items-start gap-2 text-xs font-semibold text-primary"><input type="checkbox" className="mt-0.5" checked={Boolean(block.featured)} disabled={!block.featured&&featuredPhotoCount>=3} onChange={e=>updateBlock(block.id,"featured",e.target.checked)}/><span><span className="block">Destacar entre las 3 fotos principales</span><span className="mt-0.5 block font-normal text-muted-foreground">Estas aparecerán primero en el mapa y en la ficha pública.</span></span></label><span className="text-[10px] font-bold text-muted-foreground">{featuredPhotoCount}/3 destacadas</span></div>}
          </article></details>)}
        </div>
        <p className="text-xs text-muted-foreground">Los cambios se guardan todos juntos al final.</p>
        {blocksMessage&&<p role="status" className="rounded-xl bg-muted p-3 text-xs leading-relaxed">{blocksMessage}</p>}
      </>}
    </section></details>
    {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    <button disabled={busy||blocksLoading} className="glass-btn w-full rounded-full bg-primary px-5 py-3 text-sm font-extrabold text-primary-foreground disabled:opacity-50">{blocksLoading?"Cargando ficha…":busy ? "Guardando ficha…" : "Guardar ficha completa"}</button>
  </form>;
}

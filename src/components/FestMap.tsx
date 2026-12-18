import { useEffect, useRef, useState } from "react";
import type { Lugar } from "@/content/fiestas";
import { getPenyaPhotoInlineStyle } from "@/lib/penya-photo";

type MapLibreApi = {
  Map: new (options: any) => any;
  Marker: new (options?: any) => any;
  Popup: new (options?: any) => any;
  NavigationControl: new (options?: any) => any;
};
declare global {
  interface Window { maplibregl?: MapLibreApi; }
}

let mapLibreLoader: Promise<MapLibreApi> | null = null;
function loadMapLibre(): Promise<MapLibreApi> {
  if (typeof window !== "undefined" && window.maplibregl) return Promise.resolve(window.maplibregl);
  if (!mapLibreLoader) {
    const pending = new Promise<MapLibreApi>((resolve, reject) => {
      const cssId = "festalfas-maplibre-css";
      if (!document.getElementById(cssId)) {
        const link = document.createElement("link");
        link.id = cssId;
        link.rel = "stylesheet";
        link.href = "https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.css";
        document.head.appendChild(link);
      }
      const existing = document.querySelector<HTMLScriptElement>('script[data-festalfas-maplibre="true"]');
      if (existing) {
        existing.addEventListener("load", () => window.maplibregl ? resolve(window.maplibregl) : reject(new Error("MapLibre no disponible")));
        existing.addEventListener("error", () => reject(new Error("No se pudo cargar MapLibre")));
        return;
      }
      const script = document.createElement("script");
      script.src = "https://unpkg.com/maplibre-gl@5.6.1/dist/maplibre-gl.js";
      script.async = true;
      script.dataset["festalfasMaplibre"] = "true";
      script.onload = () => window.maplibregl ? resolve(window.maplibregl) : reject(new Error("MapLibre no disponible"));
      script.onerror = () => reject(new Error("No se pudo cargar MapLibre"));
      document.head.appendChild(script);
    });
    mapLibreLoader = pending.catch((error) => { document.querySelector('script[data-festalfas-maplibre="true"]')?.remove(); mapLibreLoader = null; throw error; });
  }
  return mapLibreLoader;
}

const icons: Record<string, string> = { penya: "★", actuacion: "♪", evento: "●", recinto: "◆", servicio: "+" };
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);


function addOfficialCv05Layers(map: any) {
  // Datos oficiales CV05, recortados a Alfaz del Pi y Albir.
  const base = "/map-data/";
  const before = map.getStyle().layers.find((layer: any) => layer.type === "symbol")?.id;
  const add = (id: string, file: string) => {
    if (!map.getSource(id)) {
      map.addSource(id, { type: "geojson", data: base + file, tolerance: 0.55, buffer: 48, maxzoom: 16 });
    }
  };
  add("penyera-cv05-buildings", "buildings.geojson");
  add("penyera-cv05-roads", "roads.geojson");
  add("penyera-cv05-trees", "trees.geojson");
  add("penyera-cv05-cultivated", "cultivated.geojson");

  const addLayer = (layer: any) => {
    if (!map.getLayer(layer.id)) map.addLayer(layer, before);
  };
  addLayer({
    id: "penyera-cv05-cultivated-fill",
    type: "fill",
    source: "penyera-cv05-cultivated",
    paint: { "fill-color": "#e6e5c9", "fill-opacity": 0.42, "fill-outline-color": "#d4d2b5" },
  });
  addLayer({
    id: "penyera-cv05-buildings-shadow",
    type: "fill",
    source: "penyera-cv05-buildings",
    paint: { "fill-color": "#b9a58e", "fill-translate": [2, 3], "fill-translate-anchor": "viewport", "fill-opacity": 0.42 },
  });
  addLayer({
    id: "penyera-cv05-buildings-fill",
    type: "fill",
    source: "penyera-cv05-buildings",
    paint: { "fill-color": "#f0e5d5", "fill-outline-color": "#ddcdb9", "fill-opacity": 0.94 },
  });
  addLayer({
    id: "penyera-cv05-trees-fill",
    type: "fill",
    source: "penyera-cv05-trees",
    paint: { "fill-color": "#bcd6a9", "fill-outline-color": "#a9c797", "fill-opacity": 0.82 },
  });
  addLayer({
    id: "penyera-cv05-roads-casing",
    type: "line",
    source: "penyera-cv05-roads",
    paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 13.5, 1.2, 17, 4.5], "line-opacity": 0.92 },
  });
  addLayer({
    id: "penyera-cv05-roads-line",
    type: "line",
    source: "penyera-cv05-roads",
    paint: { "line-color": "#e8e1d7", "line-width": ["interpolate", ["linear"], ["zoom"], 13.5, 0.65, 17, 3], "line-opacity": 0.96 },
  });
}

function addCloudBoundary(map: any) {
  // Textura generada en canvas: evita depender de SVG externos que MapLibre
  // puede no rasterizar como patrón en todos los navegadores.
  if (!map.hasImage("penyera-cloud-cover")) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const sky = ctx.createLinearGradient(0, 0, 0, 512);
      sky.addColorStop(0, "#45a4df");
      sky.addColorStop(1, "#79c5ed");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, 512, 512);
      const clouds = [
        [12, 38, 1.18], [158, 12, 1.32], [370, 35, 1.1],
        [492, 170, 1.2], [12, 280, 1.28], [170, 490, 1.2],
        [350, 330, 1.12], [505, 490, 1.05], [260, 205, .72],
      ];
      clouds.forEach(([x, y, scale]) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale, scale);
        ctx.shadowColor = "rgba(91,145,177,.42)";
        ctx.shadowBlur = 9;
        ctx.shadowOffsetY = 7;
        ctx.fillStyle = "#fff";
        [[0,0,38],[28,-10,28],[58,-2,34],[82,9,23],[48,17,34],[-20,12,25],[8,-22,24]].forEach(([cx,cy,r]) => {
          ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2); ctx.fill();
        });
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "rgba(205,230,244,.8)";
        [[-9,18,18],[22,20,19],[51,21,18],[76,18,14]].forEach(([cx,cy,r]) => {
          ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2); ctx.fill();
        });
        ctx.restore();
      });
      map.addImage("penyera-cloud-cover", canvas, { pixelRatio: 1 });
    }
  }
  if (!map.getSource("penyera-cloud-boundary")) {
    map.addSource("penyera-cloud-boundary", {
      type: "geojson",
      data: "/map-data/cloud-boundary-mask.geojson",
    });
  }
  if (!map.getLayer("penyera-cloud-boundary-fill")) {
    map.addLayer({
      id: "penyera-cloud-boundary-fill",
      type: "fill",
      source: "penyera-cloud-boundary",
      paint: { "fill-pattern": "penyera-cloud-cover", "fill-opacity": 1 },
    });
  }
  if (!map.getLayer("penyera-cloud-boundary-soft-edge")) {
    map.addLayer({
      id: "penyera-cloud-boundary-soft-edge",
      type: "line",
      source: "penyera-cloud-boundary",
      paint: {
        "line-color": "#f8fcff",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 18, 17, 30],
        "line-blur": 7,
        "line-opacity": 0.78,
      },
    });
  }
}

function addOfficialStreetLabels(map: any) {
  const labels = [
    ["Avinguda dels Músics",-0.064872,38.574222],
    ["Passeig de la Mitja Llegua",-0.098939,38.572263],
    ["Carretera de l'Albir",-0.067009,38.578879],
    ["Camí de la Mar",-0.098676,38.578798],
    ["Camí de les Coves",-0.106383,38.578054],
    ["Camí de l'Aljub",-0.090576,38.584089],
    ["Camí del Sarandó",-0.071574,38.582603],
    ["Camí del Far",-0.049910,38.563438],
    ["Camí de l'Alfàs",-0.100975,38.564114],
    ["Camí del Barranquet",-0.096347,38.582636],
    ["Camí Vell d'Altea",-0.087554,38.587320],
    ["Camí dels Arcs",-0.068249,38.594736],
    ["Camí dels Racons",-0.075401,38.595842],
    ["Camí de Montagut",-0.084082,38.605201],
    ["Camí del Pinar",-0.104703,38.596159],
    ["Carretera de Carbonera CV-751",-0.089727,38.607056],
    ["Carretera de la Nucia a Altea",-0.098606,38.610300],
    ["Camí de la Serreta",-0.119536,38.601798],
    ["Camí del Romeral",-0.128848,38.567820],
    ["Camí de la Foieta de l'Avi",-0.117052,38.572323],
    ["Camí de la Cantera",-0.064276,38.560814],
    ["Camí de l'Ermita",-0.092986,38.560694],
    ["Assagador de la Torreta",-0.120361,38.561678],
    ["Camí Volador dels Corbs",-0.066468,38.585913],
  ].map(([name,lng,lat]) => ({
    type: "Feature",
    properties: { name },
    geometry: { type: "Point", coordinates: [lng,lat] },
  }));
  if (!map.getSource("penyera-official-street-labels")) {
    map.addSource("penyera-official-street-labels", {
      type: "geojson",
      data: { type: "FeatureCollection", features: labels },
    });
  }
  if (!map.getLayer("penyera-official-street-labels-text")) {
    map.addLayer({
      id: "penyera-official-street-labels-text",
      type: "symbol",
      source: "penyera-official-street-labels",
      minzoom: 13.8,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Open Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.8, 9, 16, 11, 18, 13],
        "text-max-width": 9,
        "text-allow-overlap": false,
        "text-ignore-placement": false,
      },
      paint: {
        "text-color": "#53616a",
        "text-halo-color": "#fffdf8",
        "text-halo-width": 2,
        "text-halo-blur": 0.5,
      },
    });
  }
}

function applyFestAlfasCartography(map: any) {
  // Ajustes suaves sobre las capas vectoriales existentes de CARTO.
  const styleLayers = map.getStyle().layers;
  // CARTO antiguo (OpenMapTiles v1) usa "building"; Protomaps v2 usa "buildings".
  const buildingLayers = styleLayers.filter((layer: any) =>
    layer.type === "fill" &&
    (layer["source-layer"] === "building" || layer["source-layer"] === "buildings") &&
    typeof layer.source === "string"
  );

  map.getStyle().layers.forEach((layer: any) => {
    if (layer["source-layer"] === "transportation" && layer.type === "line") {
      const filter = JSON.stringify(layer.filter || []);
      if (filter.includes('"trunk"') && !filter.includes('"motorway"')) {
        map.setPaintProperty(layer.id, "line-color", "#e8e4dc");
      }
    }
    if (layer.type !== "fill") return;
    const sourceLayer = layer["source-layer"];
    const filterText = JSON.stringify(layer.filter || []);
    if (sourceLayer === "landcover" || sourceLayer === "natural") {
      if (!filterText || /wood|forest|grass|scrub|park|garden|meadow|heath|wetland/i.test(filterText)) {
        map.setPaintProperty(layer.id, "fill-color", "#cfe3bf");
      }
    } else if (sourceLayer === "park") {
      map.setPaintProperty(layer.id, "fill-color", "#c5dfb2");
    } else if (sourceLayer === "landuse" && /grass|recreation_ground|park|garden|forest|meadow|village_green|orchard/i.test(filterText)) {
      map.setPaintProperty(layer.id, "fill-color", "#cfe3bf");
    }
  });

  // Las huellas vectoriales de edificios se convierten en piezas color crema.
  // Una copia ligeramente desplazada debajo de cada capa crea una sombra
  // gráfica discreta que da sensación de altura sin usar extrusión 3D.
  buildingLayers.forEach((layer: any) => {
    const shadowId = `festalfas-building-shadow-${layer.id}`;
    if (!map.getLayer(shadowId)) {
      map.addLayer({
        id: shadowId,
        type: "fill",
        source: layer.source,
        "source-layer": layer["source-layer"],
        ...(layer.filter ? { filter: layer.filter } : {}),
        ...(layer.minzoom !== undefined ? { minzoom: layer.minzoom } : {}),
        ...(layer.maxzoom !== undefined ? { maxzoom: layer.maxzoom } : {}),
        paint: {
          "fill-color": "#b9a58e",
          "fill-translate": [2, 3],
          "fill-translate-anchor": "viewport",
          "fill-opacity": 0.48,
        },
      }, layer.id);
    }
    map.setPaintProperty(layer.id, "fill-color", "#f0e5d5");
    map.setPaintProperty(layer.id, "fill-outline-color", "#ddcdb9");
    map.setPaintProperty(layer.id, "fill-opacity", ["interpolate", ["linear"], ["zoom"], 14.0, 0.25, 14.8, 0.92, 15.5, 1]);
  });
}


export default function FestMap({
  lugares,
  focusId,
  onPick,
  pick,
  onPenyaClick,
  onItemClick,
}: {
  lugares: Lugar[];
  focusId?: string | null;
  onPick?: (lat: number, lng: number) => void;
  pick?: { lat: number; lng: number } | null;
  onPenyaClick?: (id: string) => void;
  onItemClick?: (id: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [mapReady, setMapReady] = useState(false);
  const map = useRef<any>(null);
  const mapApi = useRef<MapLibreApi | null>(null);
  const markers = useRef<Record<string, any>>({});
  const markerSignatures = useRef<Record<string, string>>({});
  const lastFocusedId = useRef<string | null>(null);
  const pickMarker = useRef<any>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const penyaClickRef = useRef(onPenyaClick);
  penyaClickRef.current = onPenyaClick;
  const itemClickRef = useRef(onItemClick);
  itemClickRef.current = onItemClick;

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let resizeFrame = 0;
    const startMap = () => loadMapLibre().then((api) => {
      if (cancelled || !el.current || map.current) return;
      mapApi.current = api;
      const instance = new api.Map({
        container: el.current,
        // Estilo local vacío: evita descargar teselas externas que quedarían ocultas
        // bajo las nubes. Solo se dibujan los datos CV05 de la zona disponible.
        style: {
          version: 8,
          glyphs: "https://fonts.openmaptiles.org/{fontstack}/{range}.pbf",
          sources: {},
          layers: [{ id: "map-background", type: "background", paint: { "background-color": "#f4f3ee" } }],
        },
        center: [-0.103, 38.580],
        zoom: window.matchMedia("(max-width: 639px)").matches ? 14.7 : 15.0,
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        minZoom: 13.6,
        maxZoom: 19,
        maxBounds: [[-0.138, 38.536], [-0.024, 38.616]],
        maxBoundsViscosity: 1,
        trackResize: false,
        renderWorldCopies: false,
        antialias: window.innerWidth > 700 && (window.devicePixelRatio || 1) <= 1.5,
        attributionControl: { compact: true },
        canvasContextAttributes: { antialias: window.innerWidth > 700 && (window.devicePixelRatio || 1) <= 1.5 },
      });
      map.current = instance;
      instance.addControl(new api.NavigationControl({ visualizePitch: false }), "top-right");
      instance.on("load", () => {
        if (cancelled || !map.current) return;
        // Cartografía plana, más verde y con volumen gráfico; no toca coordenadas ni marcadores.
        applyFestAlfasCartography(instance);
        addOfficialCv05Layers(instance);
        addOfficialStreetLabels(instance);
        addCloudBoundary(instance);
        setMapReady(true);
      });
      instance.on("click", (event: any) => pickRef.current?.(event.lngLat.lat, event.lngLat.lng));
      resizeObserver = new ResizeObserver(() => {
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; map.current?.resize(); });
      });
      resizeObserver.observe(el.current);
    }).catch((error) => {
      console.error("No se pudo iniciar el mapa de FestAlfàs", error);
      if (el.current && !cancelled) el.current.innerHTML = '<div class="flex h-full items-center justify-center rounded-2xl bg-[#eaf0ef] p-5 text-center text-sm font-semibold text-[#52666b]">No se ha podido cargar el mapa. Comprueba tu conexión e inténtalo de nuevo.</div>';
    });
    const mapObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        mapObserver.disconnect();
        startMap();
      }
    }, { rootMargin: "320px 0px" });
    if (el.current) mapObserver.observe(el.current);
    return () => {
      cancelled = true;
      mapObserver.disconnect();
      resizeObserver?.disconnect();
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      map.current?.remove();
      map.current = null;
      mapApi.current = null;
      markers.current = {};
      markerSignatures.current = {};
      pickMarker.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    const incomingIds = new Set(lugares.map((l) => l.id));
    Object.keys(markers.current).forEach((id) => {
      if (!incomingIds.has(id)) {
        markers.current[id].remove();
        delete markers.current[id];
        delete markerSignatures.current[id];
      }
    });
    lugares.forEach((l) => {
      const signature = JSON.stringify([l.lng,l.lat,l.categoria,l.foto,l.fotoZoom,l.fotoX,l.fotoY,l.esMayorales,l.nombre,l.descripcion,l.dia,l.hora,l.detalleId]);
      if (markers.current[l.id] && markerSignatures.current[l.id] === signature) return;
      markers.current[l.id]?.remove();
      delete markers.current[l.id];
      const normalizedPenyaName = l.nombre.toLocaleLowerCase("es").normalize("NFD").replace(/[^a-z0-9]/g, "");
      const isCuBaTa = l.categoria === "penya" && (normalizedPenyaName.includes("cubata") || normalizedPenyaName.includes("cobrebariotantalo") || (normalizedPenyaName.includes("cobre") && normalizedPenyaName.includes("bario") && normalizedPenyaName.includes("tantal")));
      const isMayorales = l.categoria === "penya" && l.esMayorales === true;
      const showCrown = isMayorales || isCuBaTa;
      const profilePhotoStyle = getPenyaPhotoInlineStyle({ zoom: l.fotoZoom, x: l.fotoX, y: l.fotoY });
      const initial = esc((l.nombre.trim().charAt(0) || "•").toLocaleUpperCase("es"));
      const markerHtml = l.categoria === "penya"
        ? showCrown
          ? `<div style="position:relative;width:56px;height:56px;display:flex;align-items:center;justify-content:center;border:3px solid #D4AF37;border-radius:50%;padding:2px;box-sizing:border-box;background:#D4AF37;box-shadow:0 2px 8px rgba(0,0,0,.38);"><div style="width:46px;height:46px;box-sizing:border-box;overflow:hidden;display:flex;align-items:center;justify-content:center;border:3px solid #fff;border-radius:50%;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;">${l.foto ? `<img src="${esc(l.foto)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" />` : initial}</div><span aria-hidden="true" style="position:absolute;top:-2px;right:-3px;width:23px;height:23px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:2px solid #fff;border-radius:50%;background:#D4AF37;color:#3B2A0A;font-size:14px;font-weight:900;line-height:1;box-shadow:0 2px 5px #0005;">♛</span></div>`
          : l.foto
            ? `<div style="width:50px;height:50px;box-sizing:border-box;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.35);padding:0;display:block;"><img src="${esc(l.foto)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" /></div>`
            : `<div style="width:50px;height:50px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;box-shadow:0 2px 8px rgba(0,0,0,.35);">${initial}</div>`
        : `<div class="fest-pin fest-pin-${esc(l.categoria)}">${icons[l.categoria] || "•"}</div>`;
      const element = document.createElement("div");
      element.className = "festalfas-map-marker";
      element.innerHTML = markerHtml;
      const marker = new api.Marker({ element, anchor: "center" }).setLngLat([l.lng, l.lat]).addTo(instance);
      if (l.categoria === "penya") {
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          penyaClickRef.current?.(l.id);
        });
        element.addEventListener("mouseenter", () => { marker.setOffset([0, -2]); element.style.zIndex = "20"; element.style.filter = "drop-shadow(0 5px 8px rgba(0,0,0,.35))"; });
        element.addEventListener("mouseleave", () => { marker.setOffset([0, 0]); element.style.zIndex = ""; element.style.filter = ""; });
      } else {
        const categoryLabel: Record<string, string> = { actuacion: "Actuación", evento: "Evento", recinto: "Recinto", servicio: "Servicio" };
        const popupHtml = `${l.foto ? `<img src="${esc(l.foto)}" alt="" style="width:180px;height:110px;object-fit:cover;border-radius:10px;margin-bottom:6px"/>` : ""}<small>${categoryLabel[l.categoria] || "Punto de interés"}</small><br/><strong>${esc(l.nombre)}</strong>${l.descripcion ? `<br/><span>${esc(l.descripcion)}</span>` : ""}${l.dia ? `<br/><small>${esc(l.dia)}${l.hora ? " · " + esc(l.hora) : ""}</small>` : ""}${l.detalleId ? `<br/><button type="button" data-detail-id="${esc(l.detalleId)}" class="fest-popup-detail">Ver actividad</button>` : ""}`;
        const popup = new api.Popup({ offset: 18, closeButton: true, maxWidth: "280px" }).setHTML(popupHtml);
        marker.setPopup(popup);
        popup.on("open", () => {
          const button = popup.getElement()?.querySelector("[data-detail-id]") as HTMLButtonElement | null;
          button?.addEventListener("click", () => itemClickRef.current?.(l.detalleId!));
        });
      }
      markers.current[l.id] = marker;
      markerSignatures.current[l.id] = signature;
    });
  }, [lugares, mapReady]);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    if (!pick) {
      pickMarker.current?.remove();
      pickMarker.current = null;
      return;
    }
    if (!pickMarker.current) {
      const element = document.createElement("div");
      element.innerHTML = '<div class="fest-pin fest-pin-penya">★</div>';
      pickMarker.current = new api.Marker({ element, anchor: "center", draggable: true }).setLngLat([pick.lng, pick.lat]).addTo(instance);
      pickMarker.current.on("dragend", () => {
        const position = pickMarker.current?.getLngLat();
        if (position) pickRef.current?.(position.lat, position.lng);
      });
    } else pickMarker.current.setLngLat([pick.lng, pick.lat]);
    instance.easeTo({ center: [pick.lng, pick.lat], duration: 450 });
  }, [pick, mapReady]);

  useEffect(() => {
    const instance = map.current;
    if (!focusId) {
      lastFocusedId.current = null;
      return;
    }
    if (!mapReady || !instance || lastFocusedId.current === focusId) return;
    const marker = markers.current[focusId];
    if (!marker) return;
    lastFocusedId.current = focusId;
    instance.stop();
    instance.easeTo({ center: marker.getLngLat(), zoom: 17, pitch: 0, duration: 650 });
    marker.togglePopup?.();
  }, [focusId, lugares, mapReady]);

  return <div ref={el} className="h-full w-full" />;
}

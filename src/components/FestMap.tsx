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

const icons: Record<string, string> = { penya: "★", actuacion: "♪", evento: "●", recinto: "◆", servicio: "+", bano: "WC", emergencia: "✚", agua: "💧", parking: "P", accesibilidad: "♿", informacion: "i", personalizado: "•" };
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const normalizeParkingName = (value: unknown) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const getServicePointType = (name: unknown, category?: unknown): "health" | "police" | "other" | null => {
  const normalized = normalizeParkingName(name);
  const normalizedCategory = normalizeParkingName(category);
  if ((normalized.includes("centro") && normalized.includes("salud")) || normalized.includes("consultorio")) return "health";
  if (normalized.includes("policia") || normalized.includes("comisaria")) return "police";
  return normalizedCategory.includes("servicio") ? "other" : null;
};
const officialParkingCapacities: Array<{ match: string[]; spaces: number }> = [
{match:['marina baixa','frente al ayuntamiento'],spaces:30},{match:['casa de cultura'],spaces:60},{match:['les coves'],spaces:80},{match:['els xipres','xipres'],spaces:60},{match:['gabriel miro'],spaces:30},{match:['patacos','ferreria'],spaces:280},{match:['constitucio','ies l arabi'],spaces:120},{match:['camí de la mar','pau gasol'],spaces:80},{match:['corts valencianes'],spaces:100},{match:['polideportivo','la bolleta'],spaces:150},{match:['isaac albeniz','mercadillo'],spaces:400},{match:['camí del faro'],spaces:100},{match:['tras consum','zona comercial'],spaces:195},{match:['andres segovia'],spaces:560},{match:['sant miquel','centro social'],spaces:40},{match:['sant pere','centro de salud'],spaces:30}
];
const getOfficialParkingCapacity = (name: string) => { const n=normalizeParkingName(name); return officialParkingCapacities.find(x=>x.match.some(m=>n.includes(normalizeParkingName(m))))?.spaces ?? null; };



function addOfficialCv05Layers(map: any, adminData?: any, parkingSettings: Record<string, any> = {}, municipality: "alfas" | "la-nucia" = "alfas") {
  const isLaNucia = municipality === "la-nucia";
  const base = "/map-data/";
  // Mantiene URLs estables para que el navegador reutilice la caché HTTP
  // y valide cambios mediante ETag cuando se publiquen nuevos GeoJSON.
  const mapDataUrl = (file: string) => `${base}${file}`;
  const styleLayers = map.getStyle().layers;
  const buildingLayer = styleLayers.find((layer: any) => layer.type === "fill" &&
    (layer["source-layer"] === "building" || layer["source-layer"] === "buildings") &&
    typeof layer.source === "string");
  const firstSymbol = styleLayers.find((layer: any) => layer.type === "symbol");
  const beforeBuildings = buildingLayer?.id || firstSymbol?.id;
  const add = (id: string, file: string) => {
    if (!map.getSource(id)) map.addSource(id, {
      type: "geojson", data: mapDataUrl(file), tolerance: 0.15, buffer: 64, maxzoom: 18,
    });
  };
  // Los ocho GeoJSON oficiales subidos a public/map-data son la única
  // cartografía local de referencia. Se cargan siempre, incluso si la API
  // devuelve datos administrados, para que una colección antigua no los oculte.
  const files = isLaNucia ? {
    roads: "la-nucia-roads.geojson", buildings: "la-nucia-buildings.geojson",
    cultivated: "la-nucia-cultivated.geojson", green: "la-nucia-green-areas.geojson",
    water: "la-nucia-water-areas.geojson", sports: "la-nucia-sports-facilities.geojson",
    bathrooms: null, services: null, parking: null, trees: null,
  } : {
    roads: "roads.geojson", buildings: "alfas-buildings.geojson", cultivated: "cultivated.geojson",
    green: "green-areas-classified.geojson", water: "water-areas-classified.geojson",
    sports: "sports-facilities.geojson", bathrooms: "Baños.geojson",
    services: "Servicios.alfas.geojson", parking: "parking.geojson", trees: "trees-manual.geojson",
  };
  const emptyCollection = { type: "FeatureCollection", features: [] };
  add("penyera-cv05-roads", files.roads);
  add("penyera-cv05-buildings", files.buildings);
  add("penyera-cv05-cultivated", files.cultivated);
  add("penyera-cv05-green", files.green);
  add("penyera-cv05-water", files.water);
  add("penyera-cv05-sports", files.sports);
  if (files.bathrooms) add("festalfas-public-bathrooms", files.bathrooms);
  else if (!map.getSource("festalfas-public-bathrooms")) map.addSource("festalfas-public-bathrooms", { type: "geojson", data: emptyCollection });
  if (files.services) add("festalfas-public-services", files.services);
  else if (!map.getSource("festalfas-public-services")) map.addSource("festalfas-public-services", { type: "geojson", data: emptyCollection });

  // Los polígonos de aparcamiento son pequeños; una tolerancia de simplificación
  // alta elimina sus contornos y puede hacer que desaparezcan al teselar el GeoJSON.
  if (files.parking && !map.getSource("penyera-cv05-parking")) map.addSource("penyera-cv05-parking", {
    type: "geojson", data: mapDataUrl(files.parking), generateId: true, tolerance: 0, buffer: 128, maxzoom: 22,
  });
  else if (!files.parking && !map.getSource("penyera-cv05-parking")) map.addSource("penyera-cv05-parking", { type: "geojson", data: emptyCollection, generateId: true });
  // Parking se dibuja antes que las zonas verdes y los edificios para que
  // quede como una capa cartográfica de fondo, sin tapar esos elementos.
  if (files.trees) add("penyera-manual-trees", files.trees);
  else if (!map.getSource("penyera-manual-trees")) map.addSource("penyera-manual-trees", { type: "geojson", data: emptyCollection });
  if (!map.getSource("penyera-admin-map-features")) {
    map.addSource("penyera-admin-map-features", { type: "geojson", data: adminData || "/api/map-features", tolerance: 0.1, buffer: 64 });
  } else if (adminData) {
    map.getSource("penyera-admin-map-features").setData(adminData);
  }

  const addLayer = (layer: any, before?: string) => {
    if (!map.getLayer(layer.id)) map.addLayer(layer, before);
  };

  // Red viaria dibujada directamente desde roads.geojson; se usan sus
  // propiedades originales para clasificar cada tipo de vía.
  // IMPORTANTE: las expresiones de zoom deben ser la expresión raíz de
  // line-width en MapLibre; no se anidan dentro de match/+ porque eso invalida
  // el estilo y puede impedir que se dibujen las carreteras.
  // Jerarquía real por tipo de vía: autopistas > avenidas > calles > caminos.
  // El ancho varía por nivel y aumenta progresivamente con el zoom, evitando
  // que calles pequeñas se conviertan en trazos gruesos al acercarse.
  // Carreteras con cuerpo pastel y un borde oscuro muy fino.
  // Se conservan los grosores anteriores, diferenciando cada jerarquía.
  const roadLineWidth = ["interpolate", ["linear"], ["zoom"],
    13, ["match", ["get", "clase_cas"], "Autopista", 2.8, "Carretera convencional", 2.3, "Urbano", 1.9, "Camino", 1.4, 1.9],
    14, ["match", ["get", "clase_cas"], "Autopista", 3.5, "Carretera convencional", 2.9, "Urbano", 2.3, "Camino", 1.7, 2.3],
    15, ["match", ["get", "clase_cas"], "Autopista", 4.3, "Carretera convencional", 3.4, "Urbano", 2.7, "Camino", 2.0, 2.7],
    16, ["match", ["get", "clase_cas"], "Autopista", 5.1, "Carretera convencional", 4.0, "Urbano", 3.1, "Camino", 2.3, 3.1],
    18, ["match", ["get", "clase_cas"], "Autopista", 6.2, "Carretera convencional", 4.9, "Urbano", 3.8, "Camino", 2.8, 3.8],
    19, ["match", ["get", "clase_cas"], "Autopista", 7.0, "Carretera convencional", 5.6, "Urbano", 4.3, "Camino", 3.2, 4.3],
    20, ["match", ["get", "clase_cas"], "Autopista", 7.8, "Carretera convencional", 6.2, "Urbano", 4.8, "Camino", 3.6, 4.8],
    22, ["match", ["get", "clase_cas"], "Autopista", 9.2, "Carretera convencional", 7.2, "Urbano", 5.6, "Camino", 4.2, 5.6]];
  const roadCasingWidth = ["interpolate", ["linear"], ["zoom"],
    13, ["match", ["get", "clase_cas"], "Autopista", 3.5, "Carretera convencional", 3.0, "Urbano", 2.5, "Camino", 2.0, 2.5],
    14, ["match", ["get", "clase_cas"], "Autopista", 4.2, "Carretera convencional", 3.6, "Urbano", 2.9, "Camino", 2.3, 2.9],
    15, ["match", ["get", "clase_cas"], "Autopista", 5.0, "Carretera convencional", 4.0, "Urbano", 3.3, "Camino", 2.5, 3.3],
    16, ["match", ["get", "clase_cas"], "Autopista", 5.8, "Carretera convencional", 4.7, "Urbano", 3.8, "Camino", 2.9, 3.8],
    18, ["match", ["get", "clase_cas"], "Autopista", 6.9, "Carretera convencional", 5.6, "Urbano", 4.5, "Camino", 3.4, 4.5],
    19, ["match", ["get", "clase_cas"], "Autopista", 7.7, "Carretera convencional", 6.3, "Urbano", 5.0, "Camino", 3.8, 5.0],
    20, ["match", ["get", "clase_cas"], "Autopista", 8.6, "Carretera convencional", 7.0, "Urbano", 5.5, "Camino", 4.2, 5.5],
    22, ["match", ["get", "clase_cas"], "Autopista", 10.0, "Carretera convencional", 8.0, "Urbano", 6.3, "Camino", 4.9, 6.3]];
  const roadColorByLevel = ["match", ["get", "clase_cas"],
    "Autopista", "#d9d5ca",
    "Carretera convencional", "#dedbd1",
    "Urbano", "#e2e3d9",
    "Camino", "#eee9d8",
    "#e2e3d9"];
  addLayer({ id: "festalfas-road-network-casing", type: "line", source: "penyera-cv05-roads",
    filter: ["!=", ["get", "clase_cas"], "Camino"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#aaa397", "line-width": roadCasingWidth, "line-opacity": 0.92 } });
  addLayer({ id: "festalfas-road-network", type: "line", source: "penyera-cv05-roads",
    filter: ["!=", ["get", "clase_cas"], "Camino"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": roadColorByLevel, "line-width": roadLineWidth, "line-opacity": 1 } });
  // Los caminos se representan con trazo discontinuo y sin capa de contorno,
  // para diferenciarlos claramente de calles y carreteras.
  addLayer({ id: "festalfas-path-network", type: "line", source: "penyera-cv05-roads",
    filter: ["==", ["get", "clase_cas"], "Camino"],
    layout: { "line-join": "round", "line-cap": "butt", "line-dasharray": [2, 2] },
    paint: { "line-color": "#b9ad91", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.15, 15, 1.55, 18, 2.1, 20, 2.7, 22, 3.2], "line-opacity": 0.95 } });

  // Estas capas se dibujan siempre desde los GeoJSON recién subidos.
  // Los datos de administración quedan como anotaciones independientes y
  // nunca sustituyen ni ocultan la cartografía oficial.
  // Terreno y vegetación en 2D, por debajo de las huellas de edificios.
  // Aparcamientos permanentes: relleno translúcido y, al activar el filtro,
  // resaltado ámbar. Se insertan antes de las zonas verdes y los edificios.
  addLayer({ id: "penyera-parking-fill", type: "fill", source: "penyera-cv05-parking", minzoom: 13,
    filter: ["==", ["geometry-type"], "Polygon"],
    paint: { "fill-color": "#d7d2c4", "fill-opacity": 0.40, "fill-antialias": true } }, beforeBuildings);
  addLayer({ id: "penyera-parking-highlight", type: "line", source: "penyera-cv05-parking", minzoom: 13,
    filter: ["==", ["geometry-type"], "Polygon"],
    layout: { visibility: "none" },
    paint: { "line-color": "#d69a36", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.4, 17, 2.8, 20, 3.5],
      "line-opacity": 0.95, "line-join": "round" } }, beforeBuildings);
  addLayer({ id: "penyera-cv05-cultivated-fill", type: "fill", source: "penyera-cv05-cultivated",
    paint: { "fill-color": "#ddd9b8", "fill-opacity": 0.38, "fill-outline-color": "#c9c5a5" } }, beforeBuildings);
  addLayer({ id: "penyera-cv05-water-fill", type: "fill", source: "penyera-cv05-water",
    paint: { "fill-color": "#75bddd", "fill-opacity": 0.94, "fill-outline-color": "#5aa8cb" } }, beforeBuildings);
  addLayer({ id: "penyera-cv05-green-shadow", type: "fill", source: "penyera-cv05-green",
    paint: { "fill-color": "#607e5d", "fill-translate": [0, 2], "fill-translate-anchor": "viewport", "fill-opacity": 0.16 } }, beforeBuildings);
  addLayer({ id: "penyera-cv05-green-fill", type: "fill", source: "penyera-cv05-green",
    paint: { "fill-color": "#a9c99c", "fill-opacity": 0.88, "fill-outline-color": "#91b887" } }, beforeBuildings);

  // Edificios procedentes exclusivamente de alfas-buildings.geojson.
  addLayer({ id: "penyera-cv05-buildings-shadow", type: "fill", source: "penyera-cv05-buildings",
    minzoom: 14.2,
    paint: { "fill-color": "#8f8172", "fill-translate": [2, 2], "fill-translate-anchor": "viewport", "fill-opacity": 0.24 } }, firstSymbol?.id);
  addLayer({ id: "penyera-cv05-buildings-fill", type: "fill", source: "penyera-cv05-buildings",
    minzoom: 14.2,
    paint: { "fill-color": "#f0e5d5", "fill-outline-color": "#ddcdb9", "fill-opacity": 1 } }, firstSymbol?.id);

  // Baños y servicios: solo relleno, sin contorno, y siempre por encima
  // de la cartografía y de las capas añadidas posteriormente.
  addLayer({ id: "festalfas-public-bathrooms-fill", type: "fill", source: "festalfas-public-bathrooms", minzoom: 14, filter: ["!=", ["get", "active"], false],
    paint: { "fill-color": "#4bb9c7", "fill-opacity": 0.82 } });
  addLayer({ id: "festalfas-public-services-fill", type: "fill", source: "festalfas-public-services", minzoom: 14, filter: ["!=", ["get", "active"], false],
    paint: { "fill-color": "#e6ad4e", "fill-opacity": 0.82 } }); 
  addLayer({ id: "festalfas-public-bathrooms-symbols", type: "symbol", source: "festalfas-public-bathrooms", minzoom: 14,
    filter: ["!=", ["get", "active"], false],
    layout: { "icon-image": "penyera-public-wc-icon", "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.72, 17, 0.98, 20, 1.18],
      "icon-anchor": "center", "icon-allow-overlap": true, "icon-ignore-placement": true, "visibility": "none" } });
  // En Servicios.alfas.geojson: fid 1 corresponde al Centro de Salud y fid 2 a Policía Local.
  addLayer({ id: "festalfas-public-services-symbols", type: "symbol", source: "festalfas-public-services", minzoom: 14,
    filter: ["!=", ["get", "active"], false],
    layout: { "icon-image": ["match", ["get", "fid"], 1, "penyera-public-health-icon", "penyera-public-police-icon"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.72, 17, 0.98, 20, 1.18],
      "icon-anchor": "center", "icon-allow-overlap": true, "icon-ignore-placement": true, "visibility": "none" } });

  // Instalaciones deportivas del GeoJSON actualizado.
  addLayer({ id: "penyera-sports-fill", type: "fill", source: "penyera-cv05-sports",
    minzoom: isLaNucia ? 13.2 : 14.8,
    paint: { "fill-color": ["match", ["get", "kind"], "track", "#c7a18e", "field", "#78aa76", "court", "#78b8c8", "pool", "#58add5", "building", "#e7d8c5", "#b8c9bd"], "fill-opacity": 0.96 } });
  addLayer({ id: "penyera-sports-outline", type: "line", source: "penyera-cv05-sports",
    paint: { "line-color": "#f8f5ed", "line-width": 2.2, "line-opacity": 1, "line-join": "round" } });
  addLayer({ id: "penyera-sports-labels", type: "symbol", source: "penyera-cv05-sports",
    layout: { "text-field": ["get", "name"], "text-size": 11, "text-font": ["Open Sans Semibold"], "text-offset": [0, 0], "text-anchor": "center", "text-allow-overlap": true },
    paint: { "text-color": "#244653", "text-halo-color": "#fffdf7", "text-halo-width": 1.8 } });

  // Capas cartográficas creadas desde el editor integrado de administración.
  addLayer({ id: "penyera-admin-polygons-shadow", type: "fill", source: "penyera-admin-map-features",
    filter: ["in", ["get", "tipo"], ["literal", ["parking","zona_verde","edificio","deportivo","agua","cultivo"]]],
    paint: { "fill-color": "#536b70", "fill-translate": [1,2], "fill-opacity": 0.18 } });
  addLayer({ id: "penyera-admin-polygons-fill", type: "fill", source: "penyera-admin-map-features",
    filter: ["in", ["get", "tipo"], ["literal", ["parking","zona_verde","edificio","deportivo","agua","cultivo"]]],
    paint: { "fill-color": ["match", ["get","tipo"], "parking","#c5cece", "zona_verde","#a9c99c", "edificio","#f0e5d5", "deportivo","#78b8c8", "agua","#75bddd", "cultivo","#ddd9b8", "#b8c9bd"], "fill-opacity": 0.86, "fill-outline-color": "#45636a" } });
  addLayer({ id: "penyera-admin-polygons-outline", type: "line", source: "penyera-admin-map-features",
    filter: ["in", ["get", "tipo"], ["literal", ["parking","zona_verde","edificio","deportivo","agua","cultivo"]]],
    paint: { "line-color": "#9eacad", "line-width": 1.4, "line-opacity": 0.9, "line-join": "round" } });
  addLayer({ id: "penyera-admin-map-points", type: "circle", source: "penyera-admin-map-features",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 7, "circle-color": "#d49a55", "circle-stroke-color": "#fffdf7", "circle-stroke-width": 2 } });

  // Calles nuevas o modificadas desde el editor: mismo acabado cálido que
  // la red viaria personalizada, por encima de las capas base.
  addLayer({ id: "penyera-admin-roads-casing", type: "line", source: "penyera-admin-map-features",
    filter: ["==", ["get", "tipo"], "calle"],
    paint: { "line-color": "#c8c0b3", "line-width": ["interpolate", ["linear"], ["zoom"], 12.5, 1.1, 15, 2.6, 18, 5.2],
      "line-opacity": 0.98, "line-join": "round", "line-cap": "round" } });
  addLayer({ id: "penyera-admin-roads-fill", type: "line", source: "penyera-admin-map-features",
    filter: ["==", ["get", "tipo"], "calle"],
    paint: { "line-color": "#fffdf7", "line-width": ["interpolate", ["linear"], ["zoom"], 12.5, 0.55, 15, 1.45, 18, 3.2],
      "line-opacity": 1, "line-join": "round", "line-cap": "round" } });

  // Iconos PNG cenitales de árboles, con transparencia, para la cartografía.
  // El ciprés conserva provisionalmente el icono frondoso hasta disponer de uno propio.
  const treeIconByKind: Record<string, string> = {
    palmera: "arbol-palmera",
    pino: "arbol-pino-mediterraneo",
    cipres: "arbol-frondoso",
    frondoso: "arbol-frondoso",
  };
  const treeIconFiles: Record<string, string> = {
    "arbol-palmera": "/map-icons/arbol-palmera.png",
    "arbol-pino-mediterraneo": "/map-icons/arbol-pino-mediterraneo.png",
    "arbol-frondoso": "/map-icons/arbol-frondoso.png",
  };
  const loadTreeIcons = async () => {
    await Promise.all(Object.entries(treeIconFiles).map(([id, url]) => new Promise<void>((resolve) => {
      if (map.hasImage(id)) { resolve(); return; }
      const image = new Image();
      image.onload = () => {
        try {
          if (!map.hasImage(id)) {
            // Mantener los PNG originales, pero llevar sus colores a una paleta
            // pastel cálida. Se mezcla cada píxel con un verde marfil claro,
            // conservando intacta la transparencia del archivo.
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("No se pudo preparar el icono de árbol");
            context.drawImage(image, 0, 0);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
            const pastel = [235, 239, 218];
            for (let i = 0; i < pixels.data.length; i += 4) {
              if (pixels.data[i + 3] === 0) continue;
              pixels.data[i] = Math.round(pixels.data[i] * 0.50 + pastel[0] * 0.50);
              pixels.data[i + 1] = Math.round(pixels.data[i + 1] * 0.50 + pastel[1] * 0.50);
              pixels.data[i + 2] = Math.round(pixels.data[i + 2] * 0.50 + pastel[2] * 0.50);
            }
            context.putImageData(pixels, 0, 0);
            map.addImage(id, context.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: 2 });
          }
        } catch (error) {
          console.warn("No se pudo registrar el icono de árbol", id, error);
        }
        resolve();
      };
      image.onerror = () => { console.warn("No se pudo cargar el icono de árbol", url); resolve(); };
      image.src = url;
    })));
    if (!map.getLayer("penyera-trees-icons") &&
        Object.keys(treeIconFiles).every((id) => map.hasImage(id))) {
      addLayer({
        id: "penyera-trees-icons",
        type: "symbol",
        source: "penyera-manual-trees",
        minzoom: 14.5,
        layout: {
          "icon-image": ["match", ["get", "tipo"],
            "palmera", treeIconByKind.palmera,
            "pino", treeIconByKind.pino,
            "cipres", treeIconByKind.cipres,
            "frondoso", treeIconByKind.frondoso,
            "arbol-frondoso"],
          // Árboles claramente visibles, proporcionados al nivel de zoom del mapa.
          "icon-size": ["interpolate", ["linear"], ["zoom"], 14.5, 0.024, 16, 0.042, 18, 0.09, 20, 0.145],
          "icon-pitch-alignment": "viewport",
          "icon-anchor": "center",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      });
      if (map.getLayer("penyera-trees-icons")) map.moveLayer("penyera-trees-icons");
    }
  };
  void loadTreeIcons();

  // Las capas de calles se declaran al principio para registrar su fuente,
  // pero deben moverse al final: las capas de terreno, edificios y zonas
  // verdes se añaden después y, si no, las tapan por completo.
  if (map.getLayer("festalfas-road-network-casing")) map.moveLayer("festalfas-road-network-casing");
  if (map.getLayer("festalfas-road-network")) map.moveLayer("festalfas-road-network");

  // Icono de aparcamiento: solo se muestra al activar el filtro.
  if (!map.hasImage("festalfas-parking-icon")) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d");
    if (context) {
      context.shadowColor = "rgba(18,45,58,.28)";
      context.shadowBlur = 7;
      context.shadowOffsetY = 3;
      context.fillStyle = "#176b91";
      context.beginPath();
      context.roundRect(7, 7, 50, 50, 15);
      context.fill();
      context.shadowColor = "transparent";
      context.strokeStyle = "#ffffff";
      context.lineWidth = 3;
      context.stroke();
      context.fillStyle = "#ffffff";
      context.font = "900 39px Arial, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText("P", 32, 33);
      map.addImage("festalfas-parking-icon", context.getImageData(0, 0, 64, 64), { pixelRatio: 2 });
    }
  }
  // Iconos de instalaciones públicas: WC, centro de salud y Policía Local.
  // Se dibujan como distintivos compactos y legibles sobre sus polígonos.
  const drawFacilityIcon = (imageId: string, kind: "wc" | "health" | "police") => {
    if (map.hasImage(imageId)) return;
    const canvas = document.createElement("canvas");
    canvas.width = 64; canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.shadowColor = "rgba(18,45,58,.28)"; ctx.shadowBlur = 7; ctx.shadowOffsetY = 3;
    ctx.fillStyle = kind === "wc" ? "#168da0" : kind === "health" ? "#d94c55" : "#245b83";
    ctx.beginPath(); ctx.arc(32, 30, 25, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = "transparent"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if (kind === "wc") {
      ctx.font = "900 22px Arial, sans-serif"; ctx.fillText("WC", 32, 31);
    } else if (kind === "health") {
      ctx.fillRect(27, 14, 10, 32); ctx.fillRect(16, 25, 32, 10);
    } else {
      ctx.beginPath(); ctx.moveTo(32, 12); ctx.lineTo(48, 18); ctx.lineTo(45, 37);
      ctx.quadraticCurveTo(41, 47, 32, 51); ctx.quadraticCurveTo(23, 47, 19, 37);
      ctx.lineTo(16, 18); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#245b83"; ctx.font = "900 23px Arial, sans-serif"; ctx.fillText("★", 32, 31);
    }
    map.addImage(imageId, ctx.getImageData(0, 0, 64, 64), { pixelRatio: 2 });
  };
  drawFacilityIcon("penyera-public-wc-icon", "wc");
  drawFacilityIcon("penyera-public-health-icon", "health");
  drawFacilityIcon("penyera-public-police-icon", "police");

  const disabledParkingIds = Object.entries(parkingSettings).filter(([, value]) => value === false || (value && typeof value === "object" && (value as any).active === false)).map(([id]) => id);
  // En el GeoJSON hay polígonos sin fid. MapLibre genera IDs estables por índice;
  // reservamos el rango 1.000.000+ para que nunca colisione con los fid existentes.
  const parkingFeatureKey: any = ["to-string", ["coalesce", ["get", "fid"], ["+", 1000000, ["id"]]]];
  const activeParkingFilter: any = disabledParkingIds.length
    ? ["!", ["in", parkingFeatureKey, ["literal", disabledParkingIds]]]
    : ["==", ["geometry-type"], "Polygon"];
  // Reaplicar el filtro también a las capas ya creadas: los ajustes llegan
  // después de la primera carga y, si no se actualiza este relleno, los
  // aparcamientos desactivados conservan el resaltado ámbar aunque pierdan la P.
  if (map.getLayer("penyera-parking-highlight")) map.setFilter("penyera-parking-highlight", activeParkingFilter);
  addLayer({ id: "penyera-parking-active-highlight", type: "fill", source: "penyera-cv05-parking", minzoom: 13,
    filter: activeParkingFilter,
    layout: { visibility: "none" },
    paint: { "fill-color": "#e5ad4b", "fill-opacity": 0.42, "fill-antialias": true } }, beforeBuildings);
  if (map.getLayer("penyera-parking-active-highlight")) map.setFilter("penyera-parking-active-highlight", activeParkingFilter);
  addLayer({
    id: "penyera-parking-symbols",
    type: "symbol",
    source: "penyera-cv05-parking",
    minzoom: 13,
    filter: ["==", ["geometry-type"], "Polygon"],
    layout: {
      "icon-image": "festalfas-parking-icon",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.72, 16, 0.92, 19, 1.08],
      "icon-anchor": "center",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "visibility": "none"
    }
  });
  if (map.getLayer("penyera-parking-symbols")) map.setFilter("penyera-parking-symbols", activeParkingFilter);

  // Recolocar al final para que el relleno destaque sobre edificios, árboles,
  // etiquetas y cualquier otra capa del estilo. No se dibuja ningún borde.
  ["festalfas-public-bathrooms-fill", "festalfas-public-services-fill"].forEach((id) => {
    if (map.getLayer(id)) map.moveLayer(id);
  });
}

async function addOfficialStreetLabels(map: any, municipality: "alfas" | "la-nucia" = "alfas") {
  if (!map.getSource("penyera-official-street-labels")) {
    const labelsUrl = `/map-data/${municipality === "la-nucia" ? "la-nucia-street-names.geojson" : "street-names.geojson"}?v=${Date.now()}`;
    let labels: any = null;
    if (municipality === "la-nucia") {
      const [labelsResponse, roadsResponse] = await Promise.all([
        fetch(labelsUrl), fetch(`/map-data/la-nucia-roads.geojson?v=${Date.now()}`)
      ]);
      if (!labelsResponse.ok || !roadsResponse.ok) throw new Error("No se pudieron cargar los nombres oficiales de las vías.");
      const [labelData, roadData] = await Promise.all([labelsResponse.json(), roadsResponse.json()]);
      const roadClassById = new Map<string, string>();
      for (const feature of roadData.features || []) {
        const id = String(feature.properties?.id_vial || "");
        const roadClass = String(feature.properties?.clase_cas || "");
        if (id && roadClass && !roadClassById.has(id)) roadClassById.set(id, roadClass);
      }
      labels = {
        ...labelData,
        features: (labelData.features || []).map((feature: any) => {
          const rawName = String(feature.properties?.texto || "").trim();
          const sentenceCase = rawName.toLocaleLowerCase("es").replace(/^\p{L}/u, (letter: string) => letter.toLocaleUpperCase("es"));
          const roadClass = roadClassById.get(String(feature.properties?.id_vial || ""));
          const prefix = roadClass === "Camino" ? "Camí" : roadClass === "Urbano" ? "Carrer" : roadClass === "Carretera convencional" ? "Carretera" : "";
          return { ...feature, properties: { ...feature.properties, texto: prefix ? prefix + " " + sentenceCase : sentenceCase } };
        })
      };
    } else {
      const response = await fetch(labelsUrl);
      if (!response.ok) throw new Error("No se pudieron cargar los nombres oficiales de las vías.");
      labels = await response.json();
    }
    map.addSource("penyera-official-street-labels", { type: "geojson", data: labels, tolerance: 0.3 });
  }
  if (!map.getLayer("penyera-official-street-labels-text")) {
    map.addLayer({
      id: "penyera-official-street-labels-text", type: "symbol", source: "penyera-official-street-labels",
      minzoom: 13.5,
      layout: {
        "symbol-placement": "line",
        "text-field": ["get", "texto"],
        "text-font": ["Open Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.5, 11, 15, 12, 17, 14, 19, 16],
        "text-max-angle": 40, "text-padding": 3, "symbol-spacing": 220,
        "text-keep-upright": true, "text-allow-overlap": false, "text-ignore-placement": false,
      },
      paint: { "text-color": "#344a57", "text-halo-color": "#fffdf8", "text-halo-width": 3, "text-halo-blur": 0.35 },
    });
  }
}

function applyFestAlfasCartography(map: any) {
  // El fondo propio de PENYERA sustituye el terreno genérico del estilo base.
  // Así no aparecen ríos, canales, lagos u otras geometrías OSM que no forman
  // parte de la cartografía local verificada.
  const baseLayers = map.getStyle().layers.slice();
  const firstLayerId = baseLayers[0]?.id;
  const background = baseLayers.find((layer: any) => layer.type === "background");
  if (background) {
    map.setPaintProperty(background.id, "background-color", "#f3f0e8");
  } else {
    map.addLayer({ id: "penyera-neutral-background", type: "background", paint: { "background-color": "#f3f0e8" } }, firstLayerId);
  }

  // La cartografía local (roads.geojson, edificios y zonas clasificadas) es
  // la única fuente de geometría visible. Se ocultan las capas base de agua,
  // hidrografía, transporte y edificios; no se modifican los GeoJSON propios.
  baseLayers.forEach((layer: any) => {
    const sourceLayer = String(layer["source-layer"] || "").toLowerCase();
    const layerId = String(layer.id || "").toLowerCase();
    const isBaseBuilding = ["building", "buildings"].includes(sourceLayer) ||
      /^building(?:-|$)/i.test(layerId);
    const isWaterGeometry = layer.type !== "symbol" &&
      /water|waterway|river|stream|canal|lake|reservoir|wetland|ocean|sea|flood/.test(sourceLayer + " " + layerId);
    const isTransportSource = /transport|road|highway|street|bridge|tunnel|ferry|rail|path|cycleway|pedestrian/.test(sourceLayer);
    const isTransportLayer = /(^|[-_])(road|roads|highway|street|streets|transport|bridge|tunnel|ferry|rail|path|cycleway|pedestrian)([-_]|$)/.test(layerId);
    if (layer.type === "fill-extrusion" || isBaseBuilding || isWaterGeometry) {
      map.setLayoutProperty(layer.id, "visibility", "none");
      return;
    }
    const isBaseRoadGeometry = layer.type !== "symbol" && (isTransportSource || isTransportLayer);
    if (isBaseRoadGeometry) {
      map.setLayoutProperty(layer.id, "visibility", "none");
      return;
    }
    if (layer.type === "fill") {
      if (sourceLayer === "landcover") map.setPaintProperty(layer.id, "fill-color", "#cfe3bf");
      if (sourceLayer === "park") map.setPaintProperty(layer.id, "fill-color", "#c5dfb2");
    }
  });
}

// Prioridad visual: calles y cartografía base abajo; carpas encima;
// edificios locales y etiquetas por encima. Se mueve cada grupo al final
// explícitamente para que el orden no dependa de la posición original del estilo.
function restoreCarpaLayerOrder(map: any) {
  const layers = map.getStyle().layers || [];
  const ids = layers.map((layer: any) => layer.id);
  const haloIds = ids.filter((id: string) => /^penyera-carpa-(?:.*-)?halo-/.test(id));
  const bodyIds = ids.filter((id: string) => /^penyera-carpa-/.test(id) && !haloIds.includes(id));
  // Orden: terreno < edificios < halo luminoso < carpa < símbolos decorativos.
  ["penyera-cv05-buildings-shadow", "penyera-cv05-buildings-fill"].forEach((id) => {
    if (map.getLayer(id)) map.moveLayer(id);
  });
  // Las capas de edificios se recolocan aquí, por lo que las calles deben
  // moverse justo después para que no queden tapadas por sus rellenos.
  // Recolocar primero las calles sobre todos los rellenos y después
  // recuperar los símbolos (nombres) por encima de ellas.
  ["festalfas-road-network-casing", "festalfas-road-network", "festalfas-path-network"].forEach((id) => {
    if (map.getLayer(id)) map.moveLayer(id);
  });
  haloIds.forEach((id: string) => { if (map.getLayer(id)) map.moveLayer(id); });
  bodyIds.forEach((id: string) => { if (map.getLayer(id)) map.moveLayer(id); });
  layers.filter((layer: any) => layer.type === "symbol").forEach((layer: any) => {
    if (map.getLayer(layer.id)) map.moveLayer(layer.id);
  });
  // Todos los tipos de árboles manuales quedan sobre la cartografía como símbolos decorativos.
  ["palmera", "pino", "cipres", "frondoso"].forEach((kind) => {
    const id = "penyera-trees-" + kind;
    if (map.getLayer(id)) map.moveLayer(id);
  });
}

export default function FestMap({
  lugares,
  municipality = "alfas",
  focusId,
  onPick,
  pick,
  onPenyaClick,
  onItemClick,
  carpaEnabled = false,
  carpaConfig,
  carpaEditMode = false,
  onCarpaConfigChange,
  initialCenter,
  initialZoom,
  carpaUpcomingEvent,
  carpaMurciaEnabled = false,
  hideBuildings = false,
  selectedCategory = null,
  focusPrimaryRecinto = false,
  primaryRecinto,
  carpaMurciaConfig,
  carpaMurciaEditMode = false,
  onCarpaMurciaConfigChange,
  editPointId = null,
  onPointMove,
  mapEditingEnabled = false,
  focusCoordinate,
  onParkingPick,
  selectedParkingId,
  onFacilityPick,
  selectedFacilityId,
}: {
  lugares: Lugar[];
  municipality?: "alfas" | "la-nucia";
  focusId?: string | null;
  onPick?: (lat: number, lng: number) => void;
  pick?: { lat: number; lng: number } | null;
  onPenyaClick?: (id: string) => void;
  onItemClick?: (id: string) => void;
  carpaEnabled?: boolean;
  carpaConfig?: { lat?: number; lng?: number; rotation?: number; width?: number; length?: number };
  carpaEditMode?: boolean;
  onCarpaConfigChange?: (next: { lat: number; lng: number; rotation: number }) => void;
  initialCenter?: [number, number];
  initialZoom?: number;
  carpaUpcomingEvent?: { title: string; dia?: string; hora?: string; lugar?: string; descripcion?: string; detalleId?: string } | null;
  carpaMurciaEnabled?: boolean;
  hideBuildings?: boolean;
  selectedCategory?: string | null;
  focusPrimaryRecinto?: boolean;
  primaryRecinto?: { lat: number; lng: number };
  carpaMurciaConfig?: { lat?: number | null; lng?: number | null; rotation?: number; width?: number; length?: number };
  carpaMurciaEditMode?: boolean;
  onCarpaMurciaConfigChange?: (next: { lat: number; lng: number; rotation: number }) => void;
  editPointId?: string | null;
  onPointMove?: (id: string, lat: number, lng: number) => void;
  mapEditingEnabled?: boolean;
  focusCoordinate?: { lat: number; lng: number } | null;
  onParkingPick?: (parking: { id: string; name: string; plazas?: string | number | null; type?: string }) => void;
  selectedParkingId?: string | null;
  onFacilityPick?: (facility: { id: string; kind: "bathroom" | "service"; name: string }) => void;
  selectedFacilityId?: string | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [mapReady, setMapReady] = useState(false);
  const [viewportVersion, setViewportVersion] = useState(0);
  const map = useRef<any>(null);
  const mapApi = useRef<MapLibreApi | null>(null);
  const markers = useRef<Record<string, any>>({});
  const markerSignatures = useRef<Record<string, string>>({});
  const lastFocusedId = useRef<string | null>(null);
  const primaryRecintoFocused = useRef(false);
  const pickMarker = useRef<any>(null);
  const carpaControlMarkers = useRef<any[]>([]);
  const carpaMurciaControlMarkers = useRef<any[]>([]);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const parkingPickRef = useRef(onParkingPick);
  parkingPickRef.current = onParkingPick;
  const selectedParkingIdRef = useRef(selectedParkingId);
  selectedParkingIdRef.current = selectedParkingId;
  const facilityPickRef = useRef(onFacilityPick);
  facilityPickRef.current = onFacilityPick;
  // El mapa se crea una sola vez; mantener el modo de edición en un ref
  // evita que el listener de clics conserve el valor inicial (false).
  const mapEditingRef = useRef(mapEditingEnabled);
  mapEditingRef.current = mapEditingEnabled;
  const penyaClickRef = useRef(onPenyaClick);
  penyaClickRef.current = onPenyaClick;
  const itemClickRef = useRef(onItemClick);
  itemClickRef.current = onItemClick;
  const carpaEventRef = useRef(carpaUpcomingEvent);
  carpaEventRef.current = carpaUpcomingEvent;
  const pointMoveRef = useRef(onPointMove);
  pointMoveRef.current = onPointMove;
  const selectedCategoryRef = useRef(selectedCategory);
  selectedCategoryRef.current = selectedCategory;

  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapReady || !instance.getLayer("festalfas-admin-parking-selected")) return;
    const value = selectedParkingId ? String(selectedParkingId) : "__none__";
    const featureKey: any = ["to-string", ["coalesce", ["get", "fid"], ["+", 1000000, ["id"]]]];
    try { instance.setFilter("festalfas-admin-parking-selected", ["==", featureKey, value]); } catch { /* La capa puede no estar lista durante el primer render. */ }
    if (selectedParkingId && instance.getLayer("festalfas-admin-parking-selected")) {
      instance.moveLayer("festalfas-admin-parking-selected");
    }
  }, [selectedParkingId, mapReady]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapReady) return;
    for (const [kind, layerId] of [["bathroom","festalfas-admin-bathroom-selected"],["service","festalfas-admin-service-selected"]] as const) {
      if (!instance.getLayer(layerId)) continue;
      const fid = selectedFacilityId?.startsWith(kind + "-") ? selectedFacilityId.slice(kind.length + 1) : "__none__";
      try { instance.setFilter(layerId, ["==", ["to-string", ["get","fid"]], fid]); if (fid !== "__none__") instance.moveLayer(layerId); } catch { /* La capa puede no estar lista durante el primer render. */ }
    }
  }, [selectedFacilityId, mapReady]);

  useEffect(() => {
    if (!focusCoordinate || !map.current || !mapReady) return;
    map.current.flyTo({ center: [focusCoordinate.lng, focusCoordinate.lat], zoom: 18.3, duration: 750, essential: true });
  }, [focusCoordinate, mapReady]);

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let resizeFrame: number | null = null;
    let outsidePopupPointerHandler: ((event: PointerEvent) => void) | null = null;
    const startMap = () => loadMapLibre().then((api) => {
      if (cancelled || !el.current || map.current) return;
      mapApi.current = api;
      const instance = new api.Map({
        container: el.current,
        style: "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
        // Cartografía plana 2D, manteniendo el encuadre urbano acotado aprobado.
        center: initialCenter || (municipality === "la-nucia" ? [-0.1270, 38.6135] : [-0.10229998737249646, 38.57998426262741]),
        zoom: initialZoom ?? (window.matchMedia("(max-width: 639px)").matches ? (municipality === "la-nucia" ? 15.0 : 15.8) : (municipality === "la-nucia" ? 15.3 : 16.0)),
        // En La Nucía mantenemos el encuadre sobre el casco urbano y evitamos
        // alejar la cámara hasta el nivel en que desaparecen las huellas de edificios.
        minZoom: municipality === "la-nucia" ? 14.6 : 15.5,
        maxZoom: 19,
        // Límites independientes; la Ciudad Deportiva queda fuera del encuadre de La Nucía.
        maxBounds: municipality === "la-nucia" ? [[-0.139, 38.604], [-0.116, 38.623]] : [[-0.113, 38.571], [-0.088, 38.589]],
        maxBoundsViscosity: 1.0,
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        trackResize: false,
        renderWorldCopies: false,
        antialias: false,
        attributionControl: { compact: true },
        canvasContextAttributes: { antialias: false },
      });
      map.current = instance;
      // Cierra cualquier ficha del mapa al pulsar fuera de ella, incluso si
      // el clic ocurre en otra zona de la página. Los clics dentro de la ficha
      // no la cierran; al pulsar otro marcador, se cierra la anterior y se abre la nueva.
      outsidePopupPointerHandler = (event: PointerEvent) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest(".maplibregl-popup")) return;
        const container = instance.getContainer();
        container.querySelectorAll<HTMLElement>(".maplibregl-popup").forEach((popupElement) => {
          popupElement.querySelector<HTMLButtonElement>(".maplibregl-popup-close-button")?.click();
        });
      };
      document.addEventListener("pointerdown", outsidePopupPointerHandler, true);
      // Reaplicar los límites tras crear el mapa evita que un estilo o una
      // inicialización posterior deje la cámara sin el área geográfica acotada.
      instance.setMaxBounds(municipality === "la-nucia" ? [[-0.139, 38.604], [-0.116, 38.623]] : [[-0.113, 38.571], [-0.088, 38.589]]);
      instance.setMinZoom(municipality === "la-nucia" ? 14.6 : 15.5);
      // moveend también cubre los zooms; un solo listener evita recalcular dos veces.
      instance.on("moveend", () => setViewportVersion((version) => version + 1));
      instance.addControl(new api.NavigationControl({ visualizePitch: false }), "top-right");
      instance.on("load", async () => {
        if (cancelled || !map.current) return;
        try { applyFestAlfasCartography(instance); }
        catch (error) { console.warn("No se pudieron aplicar algunos estilos del mapa; se mantienen los marcadores.", error); }
        let collection: any = { type: "FeatureCollection", features: [] };
        let parkingSettings: Record<string, any> = {};
        let parkingNotices: Record<string, any> = {};
        let facilitySettings: Record<string, any> = {};

        // Dibuja primero la cartografía local: no esperamos a las APIs de ajustes.
        // Así edificios, calles y aparcamientos empiezan a descargarse en paralelo.
        try { addOfficialCv05Layers(instance, collection, parkingSettings, municipality); }
        catch (error) { console.warn("No se pudieron iniciar las capas cartográficas locales.", error); }

        // Las cuatro APIs son independientes; consultarlas en paralelo evita
        // sumar sus latencias antes de mostrar la cartografía.
        const [facilityResult, featuresResult, parkingResult, noticesResult] = municipality === "la-nucia" ? [null, null, null, null] : await Promise.all([
          fetch("/api/map-facility-settings", { cache: "no-store" }).then(async (response) => response.ok ? response.json() : null).catch(() => null),
          fetch("/api/map-features", { cache: "no-store" }).then(async (response) => response.ok ? response.json() : null).catch(() => null),
          fetch("/api/parking-settings", { cache: "no-store" }).then(async (response) => response.ok ? response.json() : null).catch(() => null),
          fetch("/api/parking-notices", { cache: "no-store" }).then(async (response) => response.ok ? response.json() : null).catch(() => null),
        ]);
        if (facilityResult?.settings && typeof facilityResult.settings === "object") facilitySettings = facilityResult.settings;
        if (featuresResult?.features || featuresResult?.type === "FeatureCollection") collection = featuresResult;
        if (parkingResult?.settings && typeof parkingResult.settings === "object") parkingSettings = parkingResult.settings;
        if (noticesResult?.notices && typeof noticesResult.notices === "object") parkingNotices = noticesResult.notices;
        if (cancelled || !map.current) return;

        // Actualiza únicamente los datos dinámicos una vez recibidos los ajustes.
        try { addOfficialCv05Layers(instance, collection, parkingSettings, municipality); }
        catch (error) { console.warn("No se pudieron actualizar los ajustes cartográficos.", error); }
        try {
          for (const [kind, file, source] of (municipality === "la-nucia" ? [] : [["bathroom","Baños.geojson","festalfas-public-bathrooms"],["service","Servicios.alfas.geojson","festalfas-public-services"]] as const)) {
            // Son archivos públicos e inmutables entre publicaciones: se permite
            // la caché HTTP del navegador en lugar de forzar una descarga completa.
            const response = await fetch("/map-data/" + encodeURIComponent(file));
            if (!response.ok) continue;
            const sourceData = await response.json();
            const features = (Array.isArray(sourceData?.features) ? sourceData.features : []).map((feature: any, index: number) => {
              const id = kind + "-" + String(feature.properties?.fid ?? feature.id ?? index + 1);
              const config = facilitySettings[id] && typeof facilitySettings[id] === "object" ? facilitySettings[id] : {};
              return { ...feature, properties: { ...(feature.properties || {}), active: config.active !== false, nombre: String(config.name || feature.properties?.nombre || (kind === "bathroom" ? "Baño público" : "Servicio público")), descripcion: String(config.description ?? feature.properties?.descripcion ?? feature.properties?.descripion ?? "") } };
            }).filter((feature: any) => feature.properties.active !== false);
            instance.getSource(source)?.setData({ type: "FeatureCollection", features });
          }
        } catch (error) { console.warn("No se pudieron aplicar los ajustes de baños y servicios.", error); }
        // Capa superior exclusiva del editor: permite seleccionar polígonos aunque
        // edificios/vegetación estén dibujados encima del relleno normal.
        try {
          if (!instance.getLayer("festalfas-admin-parking-hit")) instance.addLayer({
            id: "festalfas-admin-parking-hit", type: "fill", source: "penyera-cv05-parking", minzoom: 12,
            filter: ["==", ["geometry-type"], "Polygon"],
            paint: { "fill-color": "#ffffff", "fill-opacity": 0.08 }
          });
          // Una banda invisible ancha permite seleccionar también aparcamientos
          // estrechos o pequeños pulsando cerca de su perímetro.
          if (!instance.getLayer("festalfas-admin-parking-hit-line")) instance.addLayer({
            id: "festalfas-admin-parking-hit-line", type: "line", source: "penyera-cv05-parking", minzoom: 12,
            filter: ["==", ["geometry-type"], "Polygon"],
            paint: { "line-color": "#ffffff", "line-opacity": 0.01, "line-width": 18 }
          });
          if (!instance.getLayer("festalfas-admin-parking-selected")) instance.addLayer({
            id: "festalfas-admin-parking-selected", type: "fill", source: "penyera-cv05-parking", minzoom: 13,
            filter: ["==", ["get", "fid"], "__none__"],
            paint: { "fill-color": "#ff9f1c", "fill-opacity": 0.72, "fill-outline-color": "#e66b00" }
          });
        } catch (error) { console.warn("No se pudieron preparar las capas de selección de aparcamientos.", error); }
        try {
          for (const [source, prefix] of [["festalfas-public-bathrooms","bathroom"],["festalfas-public-services","service"]] as const) {
            const hit = "festalfas-admin-" + prefix + "-hit";
            const selected = "festalfas-admin-" + prefix + "-selected";
            if (!instance.getLayer(hit)) instance.addLayer({ id: hit, type: "fill", source, minzoom: 12, paint: { "fill-color": "#ffffff", "fill-opacity": 0.08 } });
            if (!instance.getLayer(selected)) instance.addLayer({ id: selected, type: "fill", source, minzoom: 12, filter: ["==", ["to-string", ["get","fid"]], "__none__"], paint: { "fill-color": "#ff9f1c", "fill-opacity": 0.72, "fill-outline-color": "#e66b00" } });
          }
        } catch (error) { console.warn("No se pudieron preparar las capas de selección de baños y servicios.", error); }
        try { await addOfficialStreetLabels(instance, municipality); }
        catch (error) { console.warn("No se pudieron cargar las etiquetas de calles.", error); }
        try { restoreCarpaLayerOrder(instance); }
        catch (error) { console.warn("No se pudo aplicar el orden visual de árboles y edificios.", error); }
        // El mapa queda listo cuando las capas activas ya están preparadas.
        setMapReady(true);
        // Las zonas de aparcamiento admiten ficha; los árboles son decorativos y no interactivos.
        const showMapFeaturePopup = (event: any, kind: "parking" | "tree" | "bathroom" | "service") => {
          const feature = event.features?.[0];
          if (!feature) return;
          const p = feature.properties || {};
          const parkingId = String(p.fid ?? (feature.id != null ? 1000000 + Number(feature.id) : ""));
          const parkingConfigRaw = kind === "parking" ? parkingSettings[parkingId] : null;
          const parkingConfig = parkingConfigRaw && typeof parkingConfigRaw === "object" ? parkingConfigRaw : {};
          const serviceFid = Number(p.fid ?? feature.id ?? 0);
          // Los nombres no vienen rellenos en el GeoJSON: fid 1 es Centro de Salud y fid 2 Policía Local.
          const title = String(kind === "service" ? (serviceFid === 1 ? "Centro de Salud" : serviceFid === 2 ? "Policía Local" : p.nombre || p.name || "Servicio público") : parkingConfig.name || p.nombre || p.name || (kind === "parking" ? "Aparcamiento" : kind === "bathroom" ? "Baño público" : "Árbol"));
          const subtitle = kind === "parking" ? "Aparcamiento" : kind === "bathroom" ? "Baño público" : kind === "service" ? "Servicio público" : String(p.especie || p.tipo || "Árbol urbano");
          const description = String(p.descripcion || p.detalle || (kind === "parking" ? "Zona destinada al estacionamiento." : kind === "bathroom" ? "Instalación de aseos públicos." : kind === "service" ? "Instalación o equipamiento de servicio público." : "Elemento de arbolado urbano."));
          const parkingLocation = kind === "parking" && String(parkingConfig.location || "").trim() ? `<div style="margin-top:8px;padding:8px 10px;border-radius:11px;background:#f2f6f3;font-size:11px;color:#40575e;"><strong>Ubicación:</strong> ${esc(String(parkingConfig.location))}</div>` : "";
          const today = new Date().toISOString().slice(0, 10);
          const rawNotices = kind === 'parking' ? parkingNotices[parkingId] : null;
          const activeNotices = Array.isArray(rawNotices) ? rawNotices.filter((notice: any) => notice && notice.active !== false && notice.startDate <= today && notice.endDate >= today && String(notice.text || '').trim()) : (typeof rawNotices === 'string' && rawNotices.trim() ? [{ text: rawNotices }] : []);
          const isLaBolleta = kind === 'parking' && (normalizeParkingName(title).includes('la bolleta') || parkingId === '9');
          const bolletaNotice = { text: 'Carpa municipal en La Bolleta: menos plazas disponibles hasta marzo de 2027.', startDate: '2026-10-19', endDate: '2027-03-14' };
          const noticesToShow = activeNotices.length ? activeNotices : (isLaBolleta && today >= bolletaNotice.startDate && today <= bolletaNotice.endDate ? [bolletaNotice] : []);
          const parkingWarning = noticesToShow.map((notice: any) => { const shortText = String(notice.text || '').trim(); return shortText ? `<div style="margin-top:10px;padding:9px 11px;border-radius:12px;background:#fff4e9;border:1px solid #f1d2b4;color:#8b451c;font-size:11px;line-height:1.4;"><strong style="margin-right:5px;font-size:10px;">AVISO</strong>${esc(shortText.length > 125 ? shortText.slice(0, 122).trimEnd() + '…' : shortText)}</div>` : ''; }).join('');
          const officialCapacity = kind === 'parking' ? getOfficialParkingCapacity(title) : null;
          const plazas = parkingConfig.plazas ?? p.plazas ?? officialCapacity ?? null;
          const capacitySource = (parkingConfig.plazas !== null && parkingConfig.plazas !== undefined && parkingConfig.plazas !== '') || (p.plazas !== null && p.plazas !== undefined && p.plazas !== '') ? 'Dato configurado' : (officialCapacity ? 'PMUS municipal' : '');
          const serviceName = normalizeParkingName(title);
          const isHealthCenter = kind === 'service' && (serviceFid === 1 || serviceName.includes('centro de salud'));
          const isLocalPolice = kind === 'service' && (serviceFid === 2 || serviceName.includes('policia local') || serviceName.includes('oficina policia'));
          const serviceInfo = isHealthCenter ? `<div style="margin-top:8px;display:grid;gap:7px;color:#23434b;">
            <div style="padding:9px 10px;border-radius:12px;background:#edf8f7;border:1px solid #d2e9e6;">
              <div style="font-size:9px;font-weight:900;letter-spacing:.07em;text-transform:uppercase;color:#287b78;">📍 Dirección</div>
              <div style="margin-top:3px;font-size:14px;font-weight:850;line-height:1.25;">C/ Príncipes de España, 6</div>
            </div>
            <div style="padding:9px 10px;border-radius:12px;background:#f2f6fb;border:1px solid #dce6f2;">
              <div style="font-size:9px;font-weight:900;letter-spacing:.07em;text-transform:uppercase;color:#315b91;">☎️ Teléfonos</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                <a href="tel:966870080" style="padding:7px 9px;border-radius:9px;background:#176b91;color:#fff;font-size:13px;font-weight:900;text-decoration:none;">966 870 080</a>
                <a href="tel:966870082" style="padding:7px 9px;border-radius:9px;background:#176b91;color:#fff;font-size:13px;font-weight:900;text-decoration:none;">966 870 082</a>
              </div>
            </div>
            <div style="padding:9px 10px;border-radius:12px;background:#fff8e9;border:1px solid #f0e2bd;">
              <div style="font-size:9px;font-weight:900;letter-spacing:.07em;text-transform:uppercase;color:#93651c;">🕒 Horario</div>
              <div style="margin-top:5px;font-size:12px;line-height:1.4;"><strong>Habitual:</strong> L–V, 08:00–21:00</div>
              <div style="margin-top:3px;font-size:12px;line-height:1.4;"><strong>Verano (jul–sep):</strong> L–V, 08:00–15:00</div>
              <div style="margin-top:3px;font-size:12px;line-height:1.4;"><strong>Atención continuada:</strong> noches desde 15:00 y fines de semana/festivos, 24 h</div>
            </div>
            <div style="padding:8px 10px;border-radius:11px;background:#fff0ef;color:#9b3029;font-size:12px;font-weight:850;">Emergencias: <a href="tel:112" style="color:#b42318;font-size:15px;font-weight:950;">112</a></div>
          </div>` : isLocalPolice ? `<div style="margin-top:8px;display:grid;gap:7px;color:#23405c;">
            <div style="padding:9px 10px;border-radius:12px;background:#f2f6fb;border:1px solid #dce6f2;">
              <div style="font-size:9px;font-weight:900;letter-spacing:.07em;text-transform:uppercase;color:#315b91;">📍 Dirección</div>
              <div style="margin-top:3px;font-size:14px;font-weight:850;line-height:1.25;">C/ Elx, 1</div>
            </div>
            <div style="padding:9px 10px;border-radius:12px;background:#edf4ff;border:1px solid #d8e4f5;">
              <div style="font-size:9px;font-weight:900;letter-spacing:.07em;text-transform:uppercase;color:#315b91;">☎️ Teléfonos</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                <a href="tel:965887100" style="padding:7px 9px;border-radius:9px;background:#315b91;color:#fff;font-size:13px;font-weight:900;text-decoration:none;">965 887 100</a>
                <a href="tel:965887200" style="padding:7px 9px;border-radius:9px;background:#315b91;color:#fff;font-size:13px;font-weight:900;text-decoration:none;">965 887 200</a>
              </div>
            </div>
            <div style="padding:9px 10px;border-radius:12px;background:#eef8f0;border:1px solid #d6eadb;font-size:12px;line-height:1.35;"><strong>🕒 Servicio 24 horas</strong> · Todos los días</div>
            <div style="padding:8px 10px;border-radius:11px;background:#fff0ef;color:#9b3029;font-size:12px;font-weight:850;">Emergencias: <a href="tel:112" style="color:#b42318;font-size:15px;font-weight:950;">112</a></div>
            <div style="padding:8px 10px;border-radius:11px;background:#f5f6f8;font-size:12px;"><strong>Email:</strong> <a href="mailto:policia@alfas.com" style="color:#245b9a;font-weight:850;text-decoration:underline;">policia@alfas.com</a></div>
          </div>` : '';
          const extra = kind === 'parking' ? `<div style="margin-top:11px;display:flex;align-items:center;gap:12px;padding:12px;border-radius:15px;background:linear-gradient(135deg,#eaf4f5,#f4f7f2);border:1px solid #d6e5e3;"><div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:76px;min-height:70px;padding:7px 10px;border-radius:13px;background:#176b91;color:#fff;"><strong style="font-size:27px;font-weight:900;line-height:1;">${plazas !== null && plazas !== undefined && plazas !== '' ? esc(String(plazas)) : '—'}</strong><span style="margin-top:4px;font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;">plazas</span></div><div style="min-width:0;"><strong style="display:block;font-size:12px;color:#173f52;">Capacidad</strong><span style="display:block;margin-top:3px;font-size:10px;line-height:1.4;color:#60747a;">${plazas !== null && plazas !== undefined && plazas !== '' ? (capacitySource ? `Fuente: ${esc(capacitySource)}` : 'Dato indicado') : 'Plazas sin confirmar'}</span></div></div>${parkingWarning}${p.tipo ? `<div style="margin-top:8px;font-size:11px;color:#52666b;"><strong>Tipo:</strong> ${esc(String(p.tipo))}</div>` : ''}${parkingLocation}` : serviceInfo || (p.tipo ? `<div style="margin-top:6px;font-size:11px;color:#52666b;"><strong>Tipo:</strong> ${esc(String(p.tipo))}</div>` : '');
          const headerIcon = kind === "parking" ? "P" : kind === "bathroom" ? "WC" : isHealthCenter ? "✚" : isLocalPolice ? "🚓" : "＋";
          const html = `<article style="width:100%;max-height:calc(100dvh - 110px);overflow-y:auto;overflow-x:hidden;border-radius:18px;background:#fff;color:#173f52;font-family:inherit;"><header style="display:flex;align-items:center;gap:11px;padding:15px 48px 14px 15px;background:linear-gradient(125deg,#173f52 0%,#285d68 72%,#527b72 140%);color:#fff;"><span style="display:flex;align-items:center;justify-content:center;flex:0 0 42px;width:42px;height:42px;border-radius:13px;background:rgba(255,255,255,.16);font-size:${kind === "bathroom" ? "13px" : "20px"};font-weight:900;">${headerIcon}</span><div style="min-width:0;"><div style="font-size:9px;font-weight:850;letter-spacing:.16em;text-transform:uppercase;color:#ffffffb8;">${esc(subtitle)}</div><div style="margin-top:4px;font-size:18px;font-weight:900;line-height:1.12;">${esc(title)}</div></div></header><div style="padding:13px 14px 14px;"><p style="margin:0;color:#52666b;font-size:14px;line-height:1.5;">${esc(description)}</p>${extra}</div></article>`;
          // Colocar la tarjeta hacia el interior del mapa, no hacia fuera de sus bordes.
          const mapRect = instance.getContainer().getBoundingClientRect();
          const mapWidth = Math.max(180, mapRect.width);
          const mapHeight = Math.max(160, mapRect.height);
          const pointX = Number(event.point?.x ?? mapWidth / 2);
          const pointY = Number(event.point?.y ?? mapHeight / 2);
          const horizontalAnchor = pointX < mapWidth / 2 ? "left" : "right";
          const verticalAnchor = pointY < mapHeight / 2 ? "top" : "bottom";
          const anchor = `${verticalAnchor}-${horizontalAnchor}` as "top-left" | "top-right" | "bottom-left" | "bottom-right";
          const popupWidth = Math.max(180, Math.min(310, mapWidth - 24));
          const popupMaxHeight = Math.max(130, mapHeight - 24);
          const popup = new api.Popup({ anchor, offset: 10, closeButton: true, maxWidth: `${popupWidth}px`, className: "fest-carpa-popup" }).setLngLat(event.lngLat).setHTML(html).addTo(instance);
          popup.on("open", () => {
            const root = popup.getElement() as HTMLElement | null;
            const box = root?.querySelector(".maplibregl-popup-content") as HTMLElement | null;
            if (box) { box.style.padding = "0"; box.style.width = `${popupWidth}px`; box.style.maxWidth = `${popupWidth}px`; box.style.maxHeight = `${popupMaxHeight}px`; box.style.borderRadius = "18px"; box.style.background = "#fff"; box.style.overflowX = "hidden"; box.style.overflowY = "auto"; box.style.boxShadow = "0 12px 32px rgba(20,45,54,.20)"; box.style.border = "0"; box.style.boxSizing = "border-box"; }
            const article = root?.querySelector("article") as HTMLElement | null;
            if (article) { article.style.maxHeight = `${popupMaxHeight}px`; article.style.overflowY = "auto"; article.style.overscrollBehavior = "contain"; }
            const tip = root?.querySelector(".maplibregl-popup-tip") as HTMLElement | null; if (tip) tip.style.display = "none";
            const close = root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement | null;
            if (close) { close.style.top = "10px"; close.style.right = "10px"; close.style.width = "27px"; close.style.height = "27px"; close.style.borderRadius = "50%"; close.style.background = "rgba(255,255,255,.2)"; close.style.color = "#fff"; close.style.fontSize = "20px"; }
          });
        };
        const bindPublicFacilityPopup = (layer: string, kind: "bathroom" | "service") => {
          const openFacility = (event: any) => {
            if (selectedCategoryRef.current !== (kind === "bathroom" ? "bano" : "servicio")) return;
            event.preventDefault?.();
            showMapFeaturePopup(event, kind);
          };
          instance.on("click", layer, openFacility);
          const symbolLayer = kind === "bathroom" ? "festalfas-public-bathrooms-symbols" : "festalfas-public-services-symbols";
          if (instance.getLayer(symbolLayer)) instance.on("click", symbolLayer, openFacility);
          instance.on("mouseenter", layer, () => {
            if (selectedCategoryRef.current === (kind === "bathroom" ? "bathrooms" : "services")) instance.getCanvas().style.cursor = "pointer";
          });
          instance.on("mouseleave", layer, () => { instance.getCanvas().style.cursor = ""; });
        };
        bindPublicFacilityPopup("festalfas-public-bathrooms-fill", "bathroom");
        bindPublicFacilityPopup("festalfas-public-services-fill", "service");
        const pickAdminParking = (event: any) => {
          if (!mapEditingRef.current) return;
          const feature = event.features?.[0];
          if (!feature) return;
          event.preventDefault?.();
          const p = feature.properties || {};
          parkingPickRef.current?.({ id: String(p.fid ?? (feature.id != null ? 1000000 + Number(feature.id) : "")), name: String(p.nombre || p.name || "Aparcamiento"), plazas: p.plazas ?? null, type: p.tipo ? String(p.tipo) : "" });
        };
        const pickAdminFacility = (kind: "bathroom" | "service") => (event: any) => {
          if (!mapEditingRef.current) return;
          const feature = event.features?.[0];
          if (!feature) return;
          event.preventDefault?.();
          const p = feature.properties || {};
          facilityPickRef.current?.({ id: kind + "-" + String(p.fid ?? feature.id ?? "1"), kind, name: String(p.nombre || (kind === "bathroom" ? "Baño público" : "Servicio público")) });
        };
        instance.on("click", "festalfas-admin-bathroom-hit", pickAdminFacility("bathroom"));
        instance.on("click", "festalfas-admin-service-hit", pickAdminFacility("service"));
        for (const layer of ["festalfas-admin-bathroom-hit","festalfas-admin-service-hit"]) {
          instance.on("mouseenter", layer, () => { if (mapEditingRef.current) instance.getCanvas().style.cursor = "pointer"; });
          instance.on("mouseleave", layer, () => { if (mapEditingRef.current) instance.getCanvas().style.cursor = ""; });
        }
        instance.on("click", "festalfas-admin-parking-hit", pickAdminParking);
        instance.on("click", "festalfas-admin-parking-hit-line", pickAdminParking);
        for (const layer of ["festalfas-admin-parking-hit", "festalfas-admin-parking-hit-line"]) {
          instance.on("mouseenter", layer, () => { if (mapEditingRef.current) instance.getCanvas().style.cursor = "pointer"; });
          instance.on("mouseleave", layer, () => { if (mapEditingRef.current) instance.getCanvas().style.cursor = ""; });
        }
        instance.on("click", "penyera-parking-symbols", (event: any) => {
          if (selectedCategoryRef.current !== "parking") return;
          event.preventDefault?.();
          showMapFeaturePopup(event, "parking");
        });
        instance.on("mouseenter", "penyera-parking-symbols", () => {
          if (selectedCategoryRef.current === "parking") instance.getCanvas().style.cursor = "pointer";
        });
        instance.on("mouseleave", "penyera-parking-symbols", () => { instance.getCanvas().style.cursor = ""; });
      });
      instance.on("click", (event: any) => {
        // En modo edición, los clics sobre marcadores o cubiertas son
        // interacciones con esos elementos, nunca una nueva orden de ubicación.
        const target = event.originalEvent?.target as HTMLElement | null;
        if (target?.closest(".maplibregl-marker")) return;
        if (mapEditingRef.current) {
          // Fallback de selección: algunos polígonos pequeños pueden no
          // disparar el listener de capa en todos los navegadores. Consultamos
          // también la capa cartográfica visible y seleccionamos por su fid.
          const parkingHitLayers = [
            "festalfas-admin-parking-hit",
            "festalfas-admin-parking-hit-line",
            "penyera-parking-fill",
            "penyera-parking-active-highlight",
          ].filter(layer => instance.getLayer(layer));
          const parkingHits = parkingHitLayers.length
            ? instance.queryRenderedFeatures(event.point, { layers: parkingHitLayers })
            : [];
          if (parkingHits.length) {
            const feature = parkingHits[0];
            const properties = feature.properties || {};
            const id = String(properties.fid ?? (feature.id != null ? 1000000 + Number(feature.id) : ""));
            if (id) {
              parkingPickRef.current?.({
                id,
                name: String(properties.nombre || properties.name || "Aparcamiento"),
                plazas: properties.plazas ?? null,
                type: properties.tipo ? String(properties.tipo) : "",
              });
            }
            return;
          }
          // Los baños y servicios conservan su selección por capa específica.
          const facilityHitLayers = [
            "festalfas-admin-bathroom-hit",
            "festalfas-admin-service-hit",
          ].filter(layer => instance.getLayer(layer));
          const facilityHits = facilityHitLayers.length
            ? instance.queryRenderedFeatures(event.point, { layers: facilityHitLayers })
            : [];
          if (facilityHits.length) return;
          pickRef.current?.(event.lngLat.lat, event.lngLat.lng);
          return;
        }
        const overlayLayers = [
          ...(selectedCategoryRef.current === "parking" ? [] : [
          "penyera-carpa-halo-pink",
          "penyera-carpa-halo-violet",
          "penyera-carpa-halo-cyan",
          "penyera-carpa-halo-edge",
          "penyera-carpa-murcia-halo-pink",
          "penyera-carpa-murcia-halo-violet",
          "penyera-carpa-murcia-halo-cyan",
          "penyera-carpa-murcia-halo-edge",
          "penyera-carpa-shadow-soft",
          "penyera-carpa-shadow",
          "penyera-carpa-walls",
          "penyera-carpa-roofs",
          "penyera-carpa-ridge",
          "penyera-carpa-murcia-shadow",
          "penyera-carpa-murcia-walls",
          "penyera-carpa-murcia-roof",
          "penyera-carpa-murcia-ridge",
          ]),
        ].filter((id) => instance.getLayer(id));
        if (overlayLayers.length) {
          const hits = instance.queryRenderedFeatures(event.point, { layers: overlayLayers });
          if (hits.length) return;
        }
        pickRef.current?.(event.lngLat.lat, event.lngLat.lng);
      });
      resizeObserver = new ResizeObserver(() => {
        if (!map.current || resizeFrame !== null) return;
        resizeFrame = window.requestAnimationFrame(() => {
          resizeFrame = null;
          if (map.current) map.current.resize();
        });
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
    }, { rootMargin: "0px" });
    if (el.current) mapObserver.observe(el.current);
    return () => {
      cancelled = true;
      mapObserver.disconnect();
      resizeObserver?.disconnect();
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      if (outsidePopupPointerHandler) {
        document.removeEventListener("pointerdown", outsidePopupPointerHandler, true);
        outsidePopupPointerHandler = null;
      }
      map.current?.remove();
      map.current = null;
      mapApi.current = null;
      markers.current = {};
      markerSignatures.current = {};
      pickMarker.current = null;
      carpaControlMarkers.current.forEach((marker) => marker.remove());
      carpaControlMarkers.current = [];
      carpaMurciaControlMarkers.current.forEach((marker) => marker.remove());
      carpaMurciaControlMarkers.current = [];
    };
  }, [municipality]);

  useEffect(() => {
    const instance = map.current;
    if (!mapReady || !instance) return;
    const visibility = hideBuildings ? "none" : "visible";
    ["penyera-cv05-buildings-shadow", "penyera-cv05-buildings-fill"].forEach((id) => {
      if (instance.getLayer(id)) instance.setLayoutProperty(id, "visibility", visibility);
    });
  }, [hideBuildings, mapReady]);

  useEffect(() => {
    const instance = map.current;
    if (!mapReady || !instance) return;
    // Todos los polígonos permanecen visibles; solo los aparcamientos activos
    // reciben el resaltado cuando se selecciona el filtro.
    const bathroomsVisibility = selectedCategory === "bano" ? "visible" : "none";
    ["festalfas-public-bathrooms-fill"].forEach((id) => {
      if (instance.getLayer(id)) instance.setLayoutProperty(id, "visibility", bathroomsVisibility);
    });
    const servicesVisibility = selectedCategory === "servicio" ? "visible" : "none";
    if (instance.getLayer("festalfas-public-services-fill")) {
      instance.setLayoutProperty("festalfas-public-services-fill", "visibility", servicesVisibility);
    }
    if (instance.getLayer("festalfas-public-bathrooms-symbols")) {
      instance.setLayoutProperty("festalfas-public-bathrooms-symbols", "visibility", bathroomsVisibility);
    }
    if (instance.getLayer("festalfas-public-services-symbols")) {
      instance.setLayoutProperty("festalfas-public-services-symbols", "visibility", servicesVisibility);
    }
    // Mantener ambos resaltados al final del orden de dibujo. Reaplicar también
    // al quedar el mapa inactivo, por si otra capa se incorpora después.
    const enforcePublicFacilityHighlights = () => {
      const current = selectedCategoryRef.current;
      const desired: Array<[string, string]> = [
        ["festalfas-public-bathrooms-fill", current === "bano" ? "visible" : "none"],
        ["festalfas-public-services-fill", current === "servicio" ? "visible" : "none"],
        ["festalfas-public-bathrooms-symbols", current === "bano" ? "visible" : "none"],
        ["festalfas-public-services-symbols", current === "servicio" ? "visible" : "none"],
      ];
      desired.forEach(([id, visibility]) => {
        if (!instance.getLayer(id)) return;
        if (instance.getLayoutProperty(id, "visibility") !== visibility) {
          instance.setLayoutProperty(id, "visibility", visibility);
        }
        // Solo mover cuando no sea ya la última capa del estilo.
        const layers = instance.getStyle().layers;
        if (layers.length && layers[layers.length - 1]?.id !== id) instance.moveLayer(id);
      });
    };
    enforcePublicFacilityHighlights();
    if (!(instance as any).__festalfasFacilityIdleSync) {
      (instance as any).__festalfasFacilityIdleSync = enforcePublicFacilityHighlights;
      instance.on("idle", enforcePublicFacilityHighlights);
    }
    if (instance.getLayer("penyera-parking-fill")) {
      instance.setLayoutProperty("penyera-parking-fill", "visibility", "visible");
      instance.setPaintProperty("penyera-parking-fill", "fill-color", "#d7d2c4");
      instance.setPaintProperty("penyera-parking-fill", "fill-opacity", 0.40);
    }
    if (instance.getLayer("penyera-parking-active-highlight")) {
      instance.setLayoutProperty("penyera-parking-active-highlight", "visibility",
        selectedCategory === "parking" ? "visible" : "none");
    }
    if (instance.getLayer("penyera-parking-highlight")) {
      instance.setLayoutProperty("penyera-parking-highlight", "visibility",
        selectedCategory === "parking" ? "visible" : "none");
      instance.setPaintProperty("penyera-parking-highlight", "line-opacity",
        selectedCategory === "parking" ? 0.95 : 0);
    }
    if (instance.getLayer("penyera-parking-symbols")) {
      instance.setLayoutProperty("penyera-parking-symbols", "visibility",
        selectedCategory === "parking" ? "visible" : "none");
    }
  }, [selectedCategory, mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    Object.entries(markers.current).forEach(([id, marker]) => {
      const place = lugares.find((item) => String(item.id) === String(id));
      if (place?.categoria !== "recinto" || !marker?.getElement) return;
      const element = marker.getElement() as HTMLElement;
      element.style.filter = selectedCategory === "recinto" ? "drop-shadow(0 0 3px rgba(255,79,163,.95)) drop-shadow(0 0 7px rgba(134,91,255,.82)) drop-shadow(0 0 11px rgba(53,217,232,.72))" : "";
      element.style.zIndex = selectedCategory === "recinto" ? "4" : "";
    });
  }, [selectedCategory, lugares, mapReady]);

  useEffect(() => {
    const instance = map.current;
    if (!mapReady || !instance) return;
    const active = selectedCategory === "recinto";
    const haloOpacity: Record<string, number> = {
      "penyera-carpa-halo-pink": 0.78,
      "penyera-carpa-halo-violet": 0.68,
      "penyera-carpa-halo-cyan": 0.60,
      "penyera-carpa-halo-edge": 0.22,
      "penyera-carpa-murcia-halo-pink": 0.78,
      "penyera-carpa-murcia-halo-violet": 0.68,
      "penyera-carpa-murcia-halo-cyan": 0.60,
      "penyera-carpa-murcia-halo-edge": 0.22,
    };
    Object.entries(haloOpacity).forEach(([id, opacity]) => {
      if (instance.getLayer(id)) instance.setPaintProperty(id, "line-opacity", active ? opacity : 0);
    });
  }, [selectedCategory, mapReady, carpaEnabled, carpaMurciaEnabled]);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    // Mantener todos los marcadores montados, aunque queden fuera del
    // encuadre actual. MapLibre los muestra al entrar en pantalla sin
    // destruirlos ni recrearlos durante cada desplazamiento de la cámara.
    const visibles = lugares.filter((l) => Number.isFinite(l.lat) && Number.isFinite(l.lng));
    const incomingIds = new Set(visibles.map((l) => l.id));
    Object.keys(markers.current).forEach((id) => {
      if (!incomingIds.has(id)) {
        markers.current[id].remove();
        delete markers.current[id];
        delete markerSignatures.current[id];
      }
    });
    visibles.forEach((l) => {
      const signature = JSON.stringify([l.lng,l.lat,l.categoria,l.foto,l.fotoZoom,l.fotoX,l.fotoY,l.esMayorales,l.nombre,l.descripcion,l.dia,l.hora,l.detalleId,editPointId===l.id]);
      if (markers.current[l.id] && markerSignatures.current[l.id] === signature) return;
      markers.current[l.id]?.remove();
      delete markers.current[l.id];
      const normalizedPenyaName = l.nombre.toLocaleLowerCase("es").normalize("NFD").replace(/[^a-z0-9]/g, "");
      const isCuBaTa = l.categoria === "penya" && (normalizedPenyaName.includes("cubata") || normalizedPenyaName.includes("cobrebariotantalo") || (normalizedPenyaName.includes("cobre") && normalizedPenyaName.includes("bario") && normalizedPenyaName.includes("tantal")));
      const isMayorales = l.categoria === "penya" && l.esMayorales === true;
      const showCrown = isMayorales || isCuBaTa;
      const profilePhotoStyle = getPenyaPhotoInlineStyle({ zoom: l.fotoZoom, x: l.fotoX, y: l.fotoY });
      const initial = esc((l.nombre.trim().charAt(0) || "•").toLocaleUpperCase("es"));
      const servicePointType = getServicePointType(l.nombre, l.categoria);
      const markerHtml = l.categoria === "penya"
        ? showCrown
          ? `<div style="position:relative;width:56px;height:56px;display:flex;align-items:center;justify-content:center;border:3px solid #D4AF37;border-radius:50%;padding:2px;box-sizing:border-box;background:#D4AF37;box-shadow:0 2px 8px rgba(0,0,0,.38);"><div style="width:46px;height:46px;box-sizing:border-box;overflow:hidden;display:flex;align-items:center;justify-content:center;border:3px solid #fff;border-radius:50%;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;">${l.foto ? `<img src="${esc(l.foto)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" />` : initial}</div><span aria-hidden="true" style="position:absolute;top:-2px;right:-3px;width:23px;height:23px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:2px solid #fff;border-radius:50%;background:#D4AF37;color:#3B2A0A;font-size:14px;font-weight:900;line-height:1;box-shadow:0 2px 5px #0005;">♛</span></div>`
          : l.foto
            ? `<div style="width:50px;height:50px;box-sizing:border-box;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.35);padding:0;display:block;"><img src="${esc(l.foto)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;object-fit:cover;border:0;border-radius:50%;margin:0;padding:0;${profilePhotoStyle}" /></div>`
            : `<div style="width:50px;height:50px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;border:4px solid #fff;background:#fff;color:#173f52;font-size:22px;font-weight:900;line-height:1;box-shadow:0 2px 8px rgba(0,0,0,.35);">${initial}</div>`
        : servicePointType === "health" ? `<div style="width:42px;height:42px;display:grid;place-items:center;border:3px solid #fff;border-radius:50%;background:#0e8b79;color:#fff;font-size:23px;font-weight:900;line-height:1;box-shadow:0 5px 15px rgba(0,0,0,.32);" title="Centro de salud" aria-label="Centro de salud">✚</div>`
        : servicePointType === "police" ? `<div style="width:42px;height:42px;display:grid;place-items:center;border:3px solid #fff;border-radius:50%;background:#245b9a;color:#fff;font-size:21px;line-height:1;box-shadow:0 5px 15px rgba(0,0,0,.32);" title="Policía Local" aria-label="Policía Local">🚓</div>`
        : `<div class="fest-pin fest-pin-${esc(l.categoria)}">${icons[l.categoria] || "•"}</div>`;
      const element = document.createElement("div");
      element.className = "festalfas-map-marker";
      element.innerHTML = markerHtml;
      if (l.categoria === "recinto" && selectedCategoryRef.current === "recinto") {
        element.style.filter = "drop-shadow(0 0 3px rgba(255,79,163,.95)) drop-shadow(0 0 7px rgba(134,91,255,.82)) drop-shadow(0 0 11px rgba(53,217,232,.72))";
        element.style.zIndex = "4";
      }
      const isEditingPoint = editPointId === l.id && Boolean(onPointMove);
      if (isEditingPoint) {
        element.style.cursor = "grab";
        element.style.filter = "drop-shadow(0 0 0.22rem rgba(23,63,82,.85))";
        element.style.outline = "3px solid #ffffff";
        element.style.outlineOffset = "3px";
        element.title = "Arrastra este marcador para ajustar su ubicación";
      }
      const marker = new api.Marker({ element, anchor: "center", draggable: isEditingPoint }).setLngLat([l.lng, l.lat]).addTo(instance);
      if (isEditingPoint) {
        marker.on("dragstart", () => { instance.dragPan.disable(); element.style.cursor = "grabbing"; });
        marker.on("dragend", () => {
          const position = marker.getLngLat();
          instance.dragPan.enable();
          element.style.cursor = "grab";
          pointMoveRef.current?.(l.id, position.lat, position.lng);
        });
      }
      if (l.categoria === "penya") {
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          penyaClickRef.current?.(l.id);
        });
        element.addEventListener("mouseenter", () => { marker.setOffset([0, -2]); element.style.zIndex = "20"; element.style.filter = "drop-shadow(0 5px 8px rgba(0,0,0,.35))"; });
        element.addEventListener("mouseleave", () => { marker.setOffset([0, 0]); element.style.zIndex = ""; element.style.filter = ""; });
      } else {
        const categoryLabel: Record<string, string> = { actuacion: "Actuación", evento: "Evento", recinto: "Recinto", servicio: "Servicio", bano: "Baños públicos", emergencia: "Emergencias", agua: "Punto de agua", parking: "Aparcamiento", accesibilidad: "Accesibilidad", informacion: "Información", personalizado: "Punto personalizado" };
        const servicePointType = getServicePointType(l.nombre, l.categoria);
        const category = servicePointType === "health" ? "Centro sanitario" : servicePointType === "police" ? "Seguridad ciudadana" : categoryLabel[l.categoria] || "Punto de interés";
        const isHealthCenter = servicePointType === "health";
        const isLocalPolice = servicePointType === "police";
        const serviceInfo = isHealthCenter ? `<section style="margin-top:11px;padding:11px;border:1px solid #d5e7e8;border-radius:14px;background:#f0f8f8;"><div style="font-size:10px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#176b78;">Atención sanitaria</div><div style="margin-top:7px;font-size:11px;line-height:1.55;color:#40575e;"><div><strong>Dirección:</strong> C/ Príncipes de España, 6</div><div><strong>Teléfonos:</strong> <a href="tel:966870080" style="color:#176b91;font-weight:800;text-decoration:underline;">966 870 080</a> · <a href="tel:966870082" style="color:#176b91;font-weight:800;text-decoration:underline;">966 870 082</a></div><div><strong>Consultas:</strong> L–V, 08:00–21:00 (julio–septiembre, 08:00–15:00)</div><div><strong>Atención continuada:</strong> L–V, 15:00–08:00; fines de semana y festivos, 24 h.</div></div><a href="https://www.google.com/maps/search/?api=1&query=C%2F+Pr%C3%ADncipes+de+Espa%C3%B1a+6%2C+L%27Alf%C3%A0s+del+Pi" target="_blank" rel="noopener noreferrer" style="display:inline-flex;margin-top:9px;padding:7px 11px;border-radius:999px;background:#176b78;color:#fff;font-size:10px;font-weight:850;text-decoration:none;">Cómo llegar ↗</a></section>` : isLocalPolice ? `<section style="margin-top:11px;padding:11px;border:1px solid #dbe3f0;border-radius:14px;background:#f2f5fb;"><div style="font-size:10px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#315b91;">Seguridad ciudadana</div><div style="margin-top:7px;font-size:11px;line-height:1.55;color:#40516b;"><div><strong>Dirección:</strong> C/ Elx, 1</div><div><strong>Teléfonos:</strong> <a href="tel:965887100" style="color:#245b9a;font-weight:800;text-decoration:underline;">965 887 100</a> · <a href="tel:965887200" style="color:#245b9a;font-weight:800;text-decoration:underline;">965 887 200</a></div><div><strong>Emergencias:</strong> <a href="tel:112" style="color:#b42318;font-weight:900;text-decoration:underline;">112</a></div><div><strong>Email:</strong> policia@alfas.com</div></div><a href="https://www.google.com/maps/search/?api=1&query=C%2F+Elx+1%2C+L%27Alf%C3%A0s+del+Pi" target="_blank" rel="noopener noreferrer" style="display:inline-flex;margin-top:9px;padding:7px 11px;border-radius:999px;background:#315b91;color:#fff;font-size:10px;font-weight:850;text-decoration:none;">Cómo llegar ↗</a></section>` : "";
        const serviceIcon = isHealthCenter ? "✚" : isLocalPolice ? "🚓" : icons[l.categoria] || "•";
        const popupHtml = `<article style="width:100%;overflow:hidden;border-radius:21px;background:#fff;color:#173f52;font-family:inherit;">
          <header style="display:flex;align-items:center;gap:11px;position:relative;padding:14px 48px 14px 14px;background:linear-gradient(125deg,#173f52 0%,#285d68 72%,#527b72 140%);color:#fff;">
            <span style="display:flex;align-items:center;justify-content:center;flex:0 0 42px;width:42px;height:42px;border-radius:13px;background:rgba(255,255,255,.16);font-size:20px;font-weight:900;">${serviceIcon}</span><div style="min-width:0;"><div style="font-size:9px;font-weight:850;letter-spacing:.16em;text-transform:uppercase;color:#ffffffb8;">${esc(category)}</div>
            <div style="margin-top:5px;font-size:18px;font-weight:900;letter-spacing:-.035em;line-height:1.12;">${esc(l.nombre)}</div></div>
          </header>
          <div style="padding:13px 14px 14px;">
            ${l.foto ? `<img src="${esc(l.foto)}" alt="" style="display:block;width:100%;max-height:142px;object-fit:cover;border-radius:13px;margin:0 0 10px"/>` : ""}
            ${l.descripcion ? `<p style="margin:0;color:#52666b;font-size:12px;line-height:1.5;">${esc(l.descripcion)}</p>` : ""}
            ${serviceInfo}
            ${l.dia ? `<div style="margin-top:10px;padding:9px 10px;border-radius:12px;background:#f2f6f3;color:#52666b;font-size:11px;font-weight:750;">${esc(l.dia)}${l.hora ? " · " + esc(l.hora) : ""}</div>` : ""}
            ${l.detalleId ? `<button type="button" data-detail-id="${esc(l.detalleId)}" style="display:inline-flex;align-items:center;justify-content:center;margin-top:12px;padding:9px 14px;border:0;border-radius:999px;background:#173f52;color:#fff;font-size:11px;font-weight:850;cursor:pointer;">Ver actividad <span style="margin-left:5px;">→</span></button>` : ""}
          </div>
        </article>`;
        const popup = new api.Popup({ offset: 18, closeButton: true, maxWidth: "320px", className: l.categoria === "recinto" ? "fest-carpa-popup" : "fest-map-object-popup" }).setHTML(popupHtml);
        marker.setPopup(popup);
        popup.on("open", () => {
          const root = popup.getElement() as HTMLElement | null;
          const popupContent = root?.querySelector(".maplibregl-popup-content") as HTMLElement | null;
          if (popupContent) {
            popupContent.style.setProperty("padding", "0", "important");
            popupContent.style.setProperty("border-radius", l.categoria === "recinto" ? "27px" : "23px", "important");
            popupContent.style.setProperty("background", "transparent", "important");
            popupContent.style.setProperty("overflow", "visible", "important");
            popupContent.style.setProperty("box-shadow", "0 18px 48px rgba(20,45,54,.22), 0 4px 14px rgba(20,45,54,.09)", "important");
            popupContent.style.setProperty("border", "0", "important");
             popupContent.style.setProperty("outline", "0", "important");
          }
          if (l.categoria === "recinto") { const tip = root?.querySelector(".maplibregl-popup-tip") as HTMLElement | null; if (tip) tip.style.display = "none"; }
          const close = root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement | null;
          if (close) {
            close.style.setProperty("position", "absolute", "important");
            close.style.setProperty("z-index", "5", "important");
            close.style.setProperty("top", "12px", "important");
            close.style.setProperty("right", "12px", "important");
            close.style.setProperty("float", "none", "important");
            close.style.setProperty("display", "flex", "important");
            close.style.setProperty("align-items", "center", "important");
            close.style.setProperty("justify-content", "center", "important");
            close.style.setProperty("width", "27px", "important");
            close.style.setProperty("height", "27px", "important");
            close.style.setProperty("padding", "0", "important");
            close.style.setProperty("border", "1px solid rgba(255,255,255,.45)", "important");
            close.style.setProperty("border-radius", "50%", "important");
            close.style.setProperty("background", "rgba(255,255,255,.17)", "important");
            close.style.setProperty("color", "#fff", "important");
            close.style.setProperty("font-size", "20px", "important");
            close.style.setProperty("line-height", "1", "important");
            close.style.setProperty("text-align", "center", "important");
            close.style.setProperty("backdrop-filter", "blur(8px)", "important");
          }
          const button = root?.querySelector("[data-detail-id]") as HTMLButtonElement | null;
          button?.addEventListener("click", () => itemClickRef.current?.(l.detalleId!));
        });
      }
      markers.current[l.id] = marker;
      markerSignatures.current[l.id] = signature;
    });
  }, [lugares, mapReady, editPointId, Boolean(onPointMove), viewportVersion]);


  useEffect(() => {
    const instance = map.current;
    if (!mapReady || !instance) return;
    const drawCarpa = () => {
    if (!instance.isStyleLoaded()) {
      instance.once("idle", drawCarpa);
      return;
    }
    carpaControlMarkers.current.forEach((marker) => marker.remove());
    carpaControlMarkers.current = [];
    const sourceId = "penyera-carpa-temporal";
    const layerIds = ["penyera-carpa-halo-pink", "penyera-carpa-halo-violet", "penyera-carpa-halo-cyan", "penyera-carpa-halo-edge", "penyera-carpa-shadow-soft", "penyera-carpa-shadow", "penyera-carpa-walls", "penyera-carpa-roofs", "penyera-carpa-ridge"];
    if (!carpaEnabled && !carpaEditMode) {
      layerIds.forEach((id) => { if (instance.getLayer(id)) instance.removeLayer(id); });
      if (instance.getSource(sourceId)) instance.removeSource(sourceId);
      return;
    }

    // La instalación se construye en metros alrededor de un centro geográfico.
    // La carpa se representa completamente en 2D: sombras desplazadas, faldones
    // perimetrales, dos paños de cubierta y cumbrera sombreada.
    const centerLat = Number.isFinite(Number(carpaConfig?.lat)) ? Number(carpaConfig?.lat) : 38.580445;
    const centerLng = Number.isFinite(Number(carpaConfig?.lng)) ? Number(carpaConfig?.lng) : -0.102545;
    const rotation = (Number(carpaConfig?.rotation) || 0) * Math.PI / 180;
    const mainWidth = Math.max(8, Math.min(35, Number(carpaConfig?.width) || 20));
    const mainLength = Math.max(15, Math.min(75, Number(carpaConfig?.length) || 50));
    // Proporciones del croquis aprobado: nave principal ~1.000 m²,
    // anexo lateral ~25 m² adosado al muro y entrada ~120 m² en el extremo.
    const sideWidth = Math.max(6, mainWidth * 0.36);
    const sideLength = mainLength * 0.46;
    const entranceWidth = mainWidth * 0.34;
    const entranceLength = Math.max(6, mainWidth * 0.30);
    const cosLat = Math.cos(centerLat * Math.PI / 180);
    const geo = ([x, y]: number[]) => {
      const rx = x * Math.cos(rotation) - y * Math.sin(rotation);
      const ry = x * Math.sin(rotation) + y * Math.cos(rotation);
      return [centerLng + rx / (111320 * cosLat), centerLat + ry / 110540];
    };
    const closeRing = (points: number[][]) => [...points, points[0]!];
    // Redondeo geométrico del perímetro para que el halo siga las siluetas
    // sin esquinas en punta. La cubierta conserva sus paños rectos originales.
    const roundedRect = (cx:number,cy:number,width:number,length:number,radius=1.35,steps=5) => {
      const r=Math.min(radius,width/2-0.01,length/2-0.01);
      const corners=[
        {x:cx+width/2-r,y:cy-length/2+r,start:-90},
        {x:cx+width/2-r,y:cy+length/2-r,start:0},
        {x:cx-width/2+r,y:cy+length/2-r,start:90},
        {x:cx-width/2+r,y:cy-length/2+r,start:180},
      ];
      return corners.flatMap(c=>Array.from({length:steps+1},(_,i)=>{
        const angle=(c.start+i*90/steps)*Math.PI/180;
        return [c.x+r*Math.cos(angle),c.y+r*Math.sin(angle)];
      }));
    };
    const rect = (cx: number, cy: number, width: number, length: number) => [
      [cx-width/2,cy-length/2],[cx+width/2,cy-length/2],
      [cx+width/2,cy+length/2],[cx-width/2,cy+length/2],
    ];
    const sideCenterX = -(mainWidth/2 + sideWidth/2);
    // El anexo queda adosado al lateral izquierdo, hacia la mitad superior.
    const sideCenterY = mainLength * 0.20;
    const entranceCenterY = -(mainLength/2 + entranceLength/2 - 0.5);
    const main = rect(0,0,mainWidth,mainLength);
    const side = rect(sideCenterX,sideCenterY,sideWidth,sideLength);
    const entrance = rect(0,entranceCenterY,entranceWidth,entranceLength);
    const polygon = (kind:string, points:number[][]) => ({
      type:"Feature", properties:{kind},
      geometry:{type:"Polygon",coordinates:[closeRing(points.map(geo))]},
    });
    // Dos grandes faldones inclinados: una cara clara y otra sombreada.
    // El desplazamiento del eje de cumbrera y los aleros crea volumen en 2D.
    const roofBands = (ring:number[][], prefix:string) => {
      const west=ring[0]![0], east=ring[1]![0], south=ring[0]![1], north=ring[2]![1], mid=(west+east)/2;
      const lift=Math.max(0.65,(north-south)*0.018);
      const left=polygon("roof",[[west,south],[mid,south+lift],[mid,north+lift],[west,north]]);
      left.properties={...left.properties,tone:"#faf8f3",part:prefix};
      const right=polygon("roof",[[mid,south+lift],[east,south],[east,north],[mid,north+lift]]);
      right.properties={...right.properties,tone:"#ded6ca",part:prefix};
      return [left,right];
    };
    // La entrada tiene una cubierta apuntada, con cuatro faldones que
    // convergen en una cumbrera/punta central, no una cubierta rectangular.
    const pointedRoof = (ring:number[][], prefix:string) => {
      const cx=ring.reduce((sum,p)=>sum+p[0],0)/ring.length;
      const cy=ring.reduce((sum,p)=>sum+p[1],0)/ring.length;
      const apex:[number,number]=[cx,cy+Math.max(2.2,entranceWidth*0.22)];
      return ring.map((point,i)=>{
        const next=ring[(i+1)%ring.length]!;
        const face=polygon("roof",[[point[0],point[1]],[next[0],next[1]],apex]);
        face.properties={...face.properties,tone:i%2===0?"#faf8f3":"#ded6ca",part:prefix};
        return face;
      });
    };
    const wallStrips = (ring:number[][], thickness=0.65) => {
      const cx=ring.reduce((sum,p)=>sum+p[0],0)/ring.length, cy=ring.reduce((sum,p)=>sum+p[1],0)/ring.length;
      return ring.map((a,i)=>{
        const b=ring[(i+1)%ring.length]!;
        const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
        const dx=cx-mx,dy=cy-my,len=Math.hypot(dx,dy)||1;
        const ix=dx/len*thickness,iy=dy/len*thickness;
        return polygon("wall",[[a[0],a[1]],[b[0],b[1]],[b[0]+ix,b[1]+iy],[a[0]+ix,a[1]+iy]]);
      });
    };
    const entranceRoof = pointedRoof(entrance,"entrance");
    const ridgeBeam = (x:number,y:number,length:number) => polygon("ridge",[[x-0.16,y-length/2],[x+0.16,y-length/2],[x+0.16,y+length/2],[x-0.16,y+length/2]]);
    const shadow = (ring:number[][],kind:string,dx:number,dy:number) => polygon(kind,ring.map(([x,y])=>[x+dx,y+dy]));
    const features = [
      shadow(main,"shadow-soft",3.0,-4.0),shadow(side,"shadow-soft",3.0,-4.0),shadow(entrance,"shadow-soft",3.0,-4.0),
      shadow(main,"shadow",1.3,-1.8),shadow(side,"shadow",1.3,-1.8),shadow(entrance,"shadow",1.3,-1.8),
      polygon("halo",roundedRect(0,0,mainWidth,mainLength,2.8,10)),polygon("halo",roundedRect(sideCenterX,sideCenterY,sideWidth,sideLength,2.0,10)),polygon("halo",roundedRect(0,entranceCenterY,entranceWidth,entranceLength,1.8,10)),
      ...wallStrips(main),...wallStrips(side),...wallStrips(entrance),
      ...roofBands(main,"main"),...roofBands(side,"side"),...entranceRoof,
      shadow(rect(0,0,0.8,mainLength+0.8),"shadow",0.35,-0.45),
      ridgeBeam(0,0,mainLength),ridgeBeam(sideCenterX,sideCenterY,sideLength),ridgeBeam(0,entranceCenterY,entranceLength),
    ];
    const collection={type:"FeatureCollection",features};
    const existingCarpaSource = instance.getSource(sourceId);
    if (existingCarpaSource) existingCarpaSource.setData(collection);
    else instance.addSource(sourceId,{type:"geojson",data:collection});

    // Controles directos de edición: arrastrar el punto central desplaza el
    // conjunto; arrastrar el mando exterior cambia su orientación. Se guarda
    // al soltar para evitar reconstruir las capas mientras el usuario arrastra.
    if (carpaEditMode && onCarpaConfigChange) {
      const makeHandle = (label:string, symbol:string, background:string) => {
        const node=document.createElement("button");
        node.type="button"; node.title=label; node.setAttribute("aria-label",label);
        node.textContent=symbol;
        node.style.cssText="width:34px;height:34px;border:2px solid white;border-radius:50%;background:"+background+";color:white;font-size:19px;font-weight:800;box-shadow:0 2px 9px #0006;cursor:grab;display:flex;align-items:center;justify-content:center;touch-action:none;";
        return node;
      };
      const centerHandle=makeHandle("Arrastrar para mover toda la carpa","✥","#176b91");
      const centerMarker=new (mapApi.current as MapLibreApi).Marker({element:centerHandle,draggable:true,anchor:"center"}).setLngLat([centerLng,centerLat]).addTo(instance);
      centerMarker.on("dragstart",()=>instance.dragPan.disable());centerMarker.on("dragend",()=>{const p=centerMarker.getLngLat();instance.dragPan.enable();onCarpaConfigChange({lat:p.lat,lng:p.lng,rotation:Number(carpaConfig?.rotation)||0});});
      carpaControlMarkers.current.push(centerMarker);
      const handleDistance=mainLength/2+7;
      const handleLng=centerLng+(-Math.sin(rotation)*handleDistance)/(111320*cosLat);
      const handleLat=centerLat+(Math.cos(rotation)*handleDistance)/110540;
      const rotateHandle=makeHandle("Arrastrar para girar la carpa","↻","#b36b25");
      const rotateMarker=new (mapApi.current as MapLibreApi).Marker({element:rotateHandle,draggable:true,anchor:"center"}).setLngLat([handleLng,handleLat]).addTo(instance);
      rotateMarker.on("dragstart",()=>instance.dragPan.disable());rotateMarker.on("dragend",()=>{const p=rotateMarker.getLngLat();const dx=(p.lng-centerLng)*111320*cosLat;const dy=(p.lat-centerLat)*110540;const angle=(Math.atan2(-dx,dy)*180/Math.PI+360)%360;instance.dragPan.enable();onCarpaConfigChange({lat:centerLat,lng:centerLng,rotation:Math.round(angle*10)/10});});
      carpaControlMarkers.current.push(rotateMarker);
    }
    // La carpa queda sobre la cartografía de calles, pero por debajo de las
    // huellas y sombras de los edificios para que estos siempre la tapen.
    const add=(layer:any)=>{if(!instance.getLayer(layer.id))instance.addLayer(layer);};
    add({id:layerIds[0],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#ff4fa3","line-width":96,"line-blur":58,"line-opacity":0.78,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[1],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#865bff","line-width":66,"line-blur":42,"line-opacity":0.68,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[2],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#35d9e8","line-width":42,"line-blur":28,"line-opacity":0.60,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[3],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#fff0a8","line-width":1.2,"line-blur":5,"line-opacity":0.22,"line-join":"round","line-cap":"round"}});
    add({id:layerIds[4],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow-soft"],paint:{"fill-color":"#655b50","fill-opacity":0.18}});
    add({id:layerIds[5],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow"],paint:{"fill-color":"#655b50","fill-opacity":0.30}});
    add({id:layerIds[6],type:"fill",source:sourceId,filter:["==",["get","kind"],"wall"],paint:{"fill-color":"#d0c4b5","fill-outline-color":"#b9aa98","fill-opacity":1}});
    add({id:layerIds[7],type:"fill",source:sourceId,filter:["==",["get","kind"],"roof"],paint:{"fill-color":["get","tone"],"fill-outline-color":"#d7cfc4","fill-opacity":1}});
    add({id:layerIds[8],type:"fill",source:sourceId,filter:["==",["get","kind"],"ridge"],paint:{"fill-color":"#c9bba8","fill-outline-color":"#a99985","fill-opacity":1}});
    const showCarpaHalo = selectedCategoryRef.current === "recinto";
    [[layerIds[0],0.78],[layerIds[1],0.68],[layerIds[2],0.60],[layerIds[3],0.22]].forEach(([id,opacity]) => {
      if (instance.getLayer(String(id))) instance.setPaintProperty(String(id),"line-opacity",showCarpaHalo ? Number(opacity) : 0);
    });
    restoreCarpaLayerOrder(instance);
    if (!(instance as any).__penyeraCarpaEvents) {
      (instance as any).__penyeraCarpaEvents = true;
      instance.on("click","penyera-carpa-roofs",(event:any)=>{
        if (selectedCategoryRef.current === "parking") return;
        event.preventDefault?.();
        const upcoming=carpaEventRef.current;
        const eventDate=upcoming?.dia ? new Date(String(upcoming.dia).slice(0,10)+"T12:00:00") : null;
        const dateLabel=eventDate && !Number.isNaN(eventDate.getTime())
          ? eventDate.toLocaleDateString("es-ES",{weekday:"long",day:"numeric",month:"long"})
          : "";
        const upcomingHtml=upcoming
          ? `<section style="margin-top:13px;padding:12px;border:1px solid #e4e9e6;border-radius:14px;background:linear-gradient(135deg,#f7faf8,#edf3f0);">
              <div style="font-size:9px;font-weight:900;letter-spacing:.16em;text-transform:uppercase;color:#9a7629;">Próximo evento</div>
              <div style="margin-top:5px;font-size:15px;line-height:1.25;font-weight:850;color:#173f52;">${esc(upcoming.title)}</div>
              <div style="margin-top:6px;font-size:11px;font-weight:750;color:#52666b;">${esc(dateLabel)}${upcoming.hora ? " · "+esc(upcoming.hora) : ""}</div>
              ${upcoming.lugar ? `<div style="margin-top:4px;font-size:10px;color:#718487;">📍 ${esc(upcoming.lugar)}</div>` : ""}
              ${upcoming.descripcion ? `<p style="margin:7px 0 0;font-size:11px;line-height:1.45;color:#52666b;">${esc(upcoming.descripcion)}</p>` : ""}
              ${upcoming.detalleId ? `<button type="button" data-detail-id="${esc(upcoming.detalleId)}" style="margin-top:9px;border:0;border-radius:999px;background:#173f52;color:white;padding:7px 12px;font-size:10px;font-weight:800;cursor:pointer;">Ver evento →</button>` : ""}
            </section>`
          : `<div style="margin-top:12px;padding:11px 12px;border-radius:13px;background:#f4f7f5;color:#718487;font-size:11px;line-height:1.45;">Todavía no hay eventos programados en este recinto.</div>`;
        const html=`<div style="width:100%;min-height:100%;box-sizing:border-box;font-family:inherit;color:#173f52;background:#ffffff;border-radius:20px;overflow:hidden;">
          <div style="position:relative;overflow:hidden;padding:18px 17px 15px;border-radius:19px;background:linear-gradient(125deg,#173f52 0%,#285d68 62%,#c6a24b 150%);color:white;">
            <div style="font-size:9px;font-weight:850;letter-spacing:.18em;text-transform:uppercase;color:#ffffffb8;">Recinto festero</div>
            <div style="margin-top:4px;font-size:21px;font-weight:900;letter-spacing:-.04em;line-height:1.05;">Carpa municipal</div>
            <div style="margin-top:5px;font-size:10px;font-weight:650;color:#ffffffd9;">Punto de encuentro de las fiestas</div>
            <div aria-hidden="true" style="position:absolute;right:13px;top:10px;font-size:34px;opacity:.22;">⌂</div>
          </div>
          <div style="padding:13px 13px 12px;background:#ffffff;color:#173f52;">
            <p style="margin:0;font-size:11px;line-height:1.5;color:#52666b;">Instalación temporal destinada a actos, celebraciones y actividades festivas de l’Alfàs del Pi.</p>
            <div style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;padding:9px 10px;border-radius:12px;background:#f5f7f5;">
              <span style="font-size:14px;">📍</span><span style="font-size:11px;line-height:1.4;color:#40575e;"><strong style="display:block;color:#173f52;">Ubicación</strong>Parking municipal La Bolleta</span>
            </div>
            ${upcomingHtml}
          </div>
        </div>`;
        const popup=new (mapApi.current as any).Popup({closeButton:true,offset:14,maxWidth:"330px",className:"fest-carpa-popup"}).setLngLat(event.lngLat).setHTML(html).addTo(instance);
        popup.on("open",()=>{
          const root=popup.getElement() as HTMLElement|null;
          const content=root?.querySelector(".maplibregl-popup-content") as HTMLElement|null;
          if(content){
            content.style.padding="0";
            content.style.borderRadius="25px";
            content.style.background="#ffffff";
            content.style.overflow="hidden";
            content.style.boxShadow="0 14px 42px rgba(20,45,54,.22),0 3px 10px rgba(20,45,54,.10)";content.style.border="0";content.style.outline="0";
            const popupRoot=root?.querySelector(".maplibregl-popup") as HTMLElement|null; if(popupRoot){popupRoot.style.background="transparent";popupRoot.style.border="0";popupRoot.style.borderRadius="25px";popupRoot.style.boxShadow="none";}const tip=root?.querySelector(".maplibregl-popup-tip") as HTMLElement|null;if(tip)tip.style.display="none";
          }
          const close=root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement|null;
          if(close){
            close.style.position="absolute";
            close.style.zIndex="3";
            close.style.top="15px";
            close.style.right="15px";
            close.style.width="29px";
            close.style.height="29px";
            close.style.padding="0";
            close.style.border="0";
            close.style.outline="0";
            close.style.borderRadius="50%";
            close.style.borderRadius="50%";
            close.style.background="rgba(255,255,255,.2)";
            close.style.color="#fff";
            close.style.fontSize="20px";
            close.style.lineHeight="25px";
            close.style.backdropFilter="blur(8px)";
          }
          const button=popup.getElement()?.querySelector("[data-detail-id]") as HTMLButtonElement|null;
          button?.addEventListener("click",()=>{const id=button.getAttribute("data-detail-id");if(id)itemClickRef.current?.(id);popup.remove();});
        });
      });
      instance.on("mouseenter","penyera-carpa-roofs",()=>{instance.getCanvas().style.cursor="pointer";});
      instance.on("mouseleave","penyera-carpa-roofs",()=>{instance.getCanvas().style.cursor="";});
    }
    };
    drawCarpa();
    return () => { instance.off("idle", drawCarpa); };
  // Al cambiar los filtros del mapa se reconstruyen las carpas para que
  // nunca dependan del conjunto de marcadores visibles.
  }, [carpaEnabled, carpaEditMode, carpaConfig?.lat, carpaConfig?.lng, carpaConfig?.rotation, carpaConfig?.width, carpaConfig?.length, mapReady, lugares]);

  useEffect(() => {
    const instance = map.current;
    const api = mapApi.current;
    if (!mapReady || !instance || !api) return;
    const sourceId = "penyera-carpa-murcia";
    const layerIds = ["penyera-carpa-murcia-halo-pink", "penyera-carpa-murcia-halo-violet", "penyera-carpa-murcia-halo-cyan", "penyera-carpa-murcia-halo-edge", "penyera-carpa-murcia-shadow", "penyera-carpa-murcia-walls", "penyera-carpa-murcia-roof", "penyera-carpa-murcia-ridge"];
    const draw = () => {
      if (!instance.isStyleLoaded()) { instance.once("idle", draw); return; }
      carpaMurciaControlMarkers.current.forEach((marker) => marker.remove());
      carpaMurciaControlMarkers.current = [];
      const config = carpaMurciaConfig || {};
      const hasCenter = Number.isFinite(Number(config.lat)) && Number.isFinite(Number(config.lng));
      if (!carpaMurciaEditMode || !hasCenter) {
        layerIds.forEach((id) => { if (instance.getLayer(id)) instance.removeLayer(id); });
        if (instance.getSource(sourceId)) instance.removeSource(sourceId);
        return;
      }
      const lat = Number(config.lat), lng = Number(config.lng);
      const width = Math.max(8, Math.min(60, Number(config.width) || 20));
      const length = Math.max(12, Math.min(100, Number(config.length) || 50));
      const angle = (Number(config.rotation) || 0) * Math.PI / 180;
      const cosLat = Math.cos(lat * Math.PI / 180);
      const geo = (x:number,y:number) => { const rx=x*Math.cos(angle)-y*Math.sin(angle), ry=x*Math.sin(angle)+y*Math.cos(angle); return [lng+rx/(111320*cosLat),lat+ry/110540]; };
      const ring = [[-width/2,-length/2],[width/2,-length/2],[width/2,length/2],[-width/2,length/2]];
      const roundedRing = (radius=1.5,steps=5) => {
        const r=Math.min(radius,width/2-0.01,length/2-0.01);
        const corners=[
          {x:width/2-r,y:-length/2+r,start:-90},
          {x:width/2-r,y:length/2-r,start:0},
          {x:-width/2+r,y:length/2-r,start:90},
          {x:-width/2+r,y:-length/2+r,start:180},
        ];
        return corners.flatMap(c=>Array.from({length:steps+1},(_,i)=>{
          const a=(c.start+i*90/steps)*Math.PI/180;
          return [c.x+r*Math.cos(a),c.y+r*Math.sin(a)];
        }));
      };
      const close = (pts:number[][]) => [...pts,pts[0]!];
      const feature = (kind:string,pts:number[][],extra:Record<string,any>={}) => ({type:"Feature",properties:{kind,...extra},geometry:{type:"Polygon",coordinates:[close(pts.map(([x,y])=>geo(x,y)))]}});
      const centerY=0;
      const wallStrips=ring.map((a,i)=>{const b=ring[(i+1)%ring.length]!,mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2,dx=-mx,dy=centerY-my,len=Math.hypot(dx,dy)||1,ix=dx/len*0.65,iy=dy/len*0.65;return feature("wall",[a,b,[b[0]+ix,b[1]+iy],[a[0]+ix,a[1]+iy]]);});
      const ridgeLift=Math.max(0.65,length*0.018);
      const roofBands=[
        feature("roof",[[-width/2,-length/2],[0,-length/2+ridgeLift],[0,length/2+ridgeLift],[-width/2,length/2]],{tone:"#faf8f3"}),
        feature("roof",[[0,-length/2+ridgeLift],[width/2,-length/2],[width/2,length/2],[0,length/2+ridgeLift]],{tone:"#ded6ca"}),
      ];
      const features = [
        feature("halo",roundedRing(1.7)),
        feature("shadow",ring.map(([x,y])=>[x+2.6,y-3.4])),
        ...wallStrips,...roofBands,
        feature("ridge",[[-0.16,-length/2],[0.16,-length/2],[0.16,length/2],[-0.16,length/2]],{top:6.12}),
      ];
      const murciaCollection={type:"FeatureCollection",features};
      const existingMurciaSource=instance.getSource(sourceId);
      if(existingMurciaSource)existingMurciaSource.setData(murciaCollection);
      else instance.addSource(sourceId,{type:"geojson",data:murciaCollection});
      // Igual que la carpa principal: encima de las calles y detrás de edificios.
      const addMurciaLayer=(layer:any)=>{if(!instance.getLayer(layer.id))instance.addLayer(layer);};
       addMurciaLayer({id:layerIds[0],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#ff4fa3","line-width":58,"line-blur":30,"line-opacity":0.58,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[1],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#865bff","line-width":40,"line-blur":21,"line-opacity":0.52,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[2],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#35d9e8","line-width":24,"line-blur":14,"line-opacity":0.46,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[3],type:"line",source:sourceId,filter:["==",["get","kind"],"halo"],paint:{"line-color":"#fff0a8","line-width":0.8,"line-blur":8,"line-opacity":0.10,"line-join":"round","line-cap":"round"}});
       addMurciaLayer({id:layerIds[4],type:"fill",source:sourceId,filter:["==",["get","kind"],"shadow"],paint:{"fill-color":"#655b50","fill-opacity":0.24}});
       addMurciaLayer({id:layerIds[5],type:"fill",source:sourceId,filter:["==",["get","kind"],"wall"],paint:{"fill-color":"#d9d0c4","fill-outline-color":"#c7b9a8","fill-opacity":1}});
       addMurciaLayer({id:layerIds[6],type:"fill",source:sourceId,filter:["==",["get","kind"],"roof"],paint:{"fill-color":["get","tone"],"fill-outline-color":"#e4ddd3","fill-opacity":1}});
       addMurciaLayer({id:layerIds[7],type:"fill",source:sourceId,filter:["==",["get","kind"],"ridge"],paint:{"fill-color":"#c9bba8","fill-outline-color":"#a99985","fill-opacity":1}});
      const showMurciaHalo = selectedCategoryRef.current === "recinto";
      [[layerIds[0],0.58],[layerIds[1],0.52],[layerIds[2],0.46],[layerIds[3],0.10]].forEach(([id,opacity]) => {
        if (instance.getLayer(String(id))) instance.setPaintProperty(String(id),"line-opacity",showMurciaHalo ? Number(opacity) : 0);
      });
      restoreCarpaLayerOrder(instance);
      if (carpaMurciaEditMode && onCarpaMurciaConfigChange) {
        const make = (label:string,symbol:string,color:string) => { const node=document.createElement("button");node.type="button";node.title=label;node.setAttribute("aria-label",label);node.textContent=symbol;node.style.cssText="width:34px;height:34px;border:2px solid white;border-radius:50%;background:"+color+";color:white;font-size:19px;font-weight:800;box-shadow:0 2px 9px #0006;cursor:grab;display:flex;align-items:center;justify-content:center;touch-action:none;";return node; };
        const center=new api.Marker({element:make("Arrastrar para mover la carpa de calle Murcia","✥","#176b91"),draggable:true,anchor:"center"}).setLngLat([lng,lat]).addTo(instance);
        center.on("dragstart",()=>instance.dragPan.disable());center.on("dragend",()=>{const p=center.getLngLat();instance.dragPan.enable();onCarpaMurciaConfigChange({lat:p.lat,lng:p.lng,rotation:Number(config.rotation)||0});});carpaMurciaControlMarkers.current.push(center);
        const dist=length/2+7, handleLng=lng+(-Math.sin(angle)*dist)/(111320*cosLat),handleLat=lat+(Math.cos(angle)*dist)/110540;
        const rotate=new api.Marker({element:make("Arrastrar para girar la carpa de calle Murcia","↻","#b36b25"),draggable:true,anchor:"center"}).setLngLat([handleLng,handleLat]).addTo(instance);
        rotate.on("dragstart",()=>instance.dragPan.disable());rotate.on("dragend",()=>{const p=rotate.getLngLat(),dx=(p.lng-lng)*111320*cosLat,dy=(p.lat-lat)*110540,rotation=(Math.atan2(-dx,dy)*180/Math.PI+360)%360;instance.dragPan.enable();onCarpaMurciaConfigChange({lat,lng,rotation:Math.round(rotation*10)/10});});carpaMurciaControlMarkers.current.push(rotate);
      }
      if (!(instance as any).__penyeraMurciaPopup) { (instance as any).__penyeraMurciaPopup=true; instance.on("click",layerIds[6],(event:any)=>{event.preventDefault?.();const popup=new api.Popup({closeButton:true,offset:14,maxWidth:"300px",className:"fest-carpa-popup"}).setLngLat(event.lngLat).setHTML(`<div style="font-family:inherit;color:#173f52;"><div style="padding:18px;border-radius:18px;background:linear-gradient(125deg,#173f52,#285d68);color:white;"><small style="font-weight:850;letter-spacing:.15em;text-transform:uppercase;opacity:.75;">Recinto temporal</small><div style="margin-top:5px;font-size:21px;font-weight:900;">Carpa de la calle Murcia</div></div><p style="padding:12px 5px 4px;font-size:12px;line-height:1.5;color:#52666b;">Instalación temporal de fiestas con cubierta blanca a dos aguas.</p></div>`).addTo(instance);popup.on("open",()=>{const root=popup.getElement() as HTMLElement|null;const content=root?.querySelector(".maplibregl-popup-content") as HTMLElement|null;if(content){content.style.padding="8px";content.style.borderRadius="28px";content.style.background="#fff";content.style.overflow="hidden";content.style.boxShadow="0 14px 42px rgba(20,45,54,.22),0 3px 10px rgba(20,45,54,.10)";content.style.border="0";content.style.outline="0";const tip=root?.querySelector(".maplibregl-popup-tip") as HTMLElement|null;if(tip)tip.style.display="none";}const close=root?.querySelector(".maplibregl-popup-close-button") as HTMLButtonElement|null;if(close){close.style.top="7px";close.style.right="7px";close.style.width="27px";close.style.height="27px";close.style.padding="0";close.style.border="1px solid rgba(255,255,255,.55)";close.style.borderRadius="50%";close.style.background="rgba(255,255,255,.22)";close.style.color="#fff";close.style.fontSize="19px";close.style.lineHeight="24px";close.style.backdropFilter="blur(7px)";}});}); }
      // No mover las capas al final: deben seguir debajo de los edificios.
    };
    draw();
    return () => { instance.off("idle",draw); };
  }, [carpaMurciaEnabled,carpaMurciaEditMode,carpaMurciaConfig?.lat,carpaMurciaConfig?.lng,carpaMurciaConfig?.rotation,carpaMurciaConfig?.width,carpaMurciaConfig?.length,mapReady,lugares]);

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
    if (!focusPrimaryRecinto) { primaryRecintoFocused.current = false; return; }
    if (!mapReady || !instance || primaryRecintoFocused.current || !primaryRecinto) return;
    const recintoCount = lugares.filter((l) => l.categoria === "recinto").length;
    if (recintoCount !== 1) return;
    primaryRecintoFocused.current = true;
    instance.stop();
    instance.easeTo({ center: [primaryRecinto.lng, primaryRecinto.lat], zoom: 17.4, pitch: 0, duration: 850 });
  }, [focusPrimaryRecinto, primaryRecinto?.lat, primaryRecinto?.lng, lugares, mapReady]);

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

import { readFile, writeFile } from "node:fs/promises";

const sourcePath = "public/map-data/roads.geojson";
const outputPath = "public/map-data/roads-render.geojson";

const source = JSON.parse(await readFile(sourcePath, "utf8"));
if (source?.type !== "FeatureCollection" || !Array.isArray(source.features)) {
  throw new Error(`${sourcePath} no contiene un GeoJSON FeatureCollection válido`);
}

const levelFor = (properties = {}) => {
  const roadClass = String(properties.clase_cas ?? "").trim().toLowerCase();
  if (roadClass.includes("autopista")) return "autopista";
  if (roadClass.includes("camino")) return "camino";
  if (roadClass === "urbano") return "calle";
  if (roadClass.includes("carretera")) return "avenida";
  return "calle";
};

const features = source.features
  .filter((feature) => feature?.geometry && ["LineString", "MultiLineString"].includes(feature.geometry.type))
  .map((feature) => ({
    ...feature,
    properties: {
      ...(feature.properties ?? {}),
      nivel: levelFor(feature.properties),
    },
    geometry: {
      ...feature.geometry,
      coordinates: mapCoordinatesTo2D(feature.geometry.coordinates),
    },
  }));

function mapCoordinatesTo2D(coordinates) {
  if (!Array.isArray(coordinates)) return coordinates;
  if (coordinates.length >= 2 && typeof coordinates[0] === "number") {
    return coordinates.slice(0, 2);
  }
  return coordinates.map(mapCoordinatesTo2D);
}

if (features.length === 0) throw new Error("roads.geojson no contiene trazados lineales válidos");

const output = {
  type: "FeatureCollection",
  name: "roads-render",
  features,
};

await writeFile(outputPath, `${JSON.stringify(output)}\n`, "utf8");
const counts = Object.fromEntries(["autopista", "avenida", "calle", "camino"].map((level) => [
  level,
  features.filter((feature) => feature.properties.nivel === level).length,
]));
console.log("roads-render.geojson regenerado desde roads.geojson:", JSON.stringify({ features: features.length, counts }));


const parkingSourcePath = "public/map-data/parking.geojson";
const parkingOutputPath = "public/map-data/parking-render.geojson";
const parkingSource = JSON.parse(await readFile(parkingSourcePath, "utf8"));
if (parkingSource?.type !== "FeatureCollection" || !Array.isArray(parkingSource.features)) {
  throw new Error(`${parkingSourcePath} no contiene un GeoJSON FeatureCollection válido`);
}

// Suavizado Chaikin de una pasada: redondea ligeramente las esquinas de los
// aparcamientos sin modificar el GeoJSON original que se sube a GitHub.
const smoothRing = (ring) => {
  if (!Array.isArray(ring) || ring.length < 5) return ring;
  const points = ring.slice(0, -1);
  if (points.length < 4) return ring;
  const result = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const interpolate = (t) => a.map((value, dimension) =>
      value * (1 - t) + (b[dimension] ?? value) * t
    );
    result.push(interpolate(0.25), interpolate(0.75));
  }
  result.push([...result[0]]);
  return result;
};
const smoothGeometry = (geometry) => {
  if (!geometry) return geometry;
  if (geometry.type === "Polygon") {
    return { ...geometry, coordinates: geometry.coordinates.map(smoothRing) };
  }
  if (geometry.type === "MultiPolygon") {
    return { ...geometry, coordinates: geometry.coordinates.map((polygon) => polygon.map(smoothRing)) };
  }
  return geometry;
};
const parkingFeatures = parkingSource.features.map((feature) => ({
  ...feature,
  geometry: smoothGeometry(feature.geometry),
}));
await writeFile(parkingOutputPath, JSON.stringify({
  type: "FeatureCollection",
  name: "parking-render-smoothed",
  features: parkingFeatures,
}) + "\\n", "utf8");
console.log("parking-render.geojson generado:", JSON.stringify({ features: parkingFeatures.length }));

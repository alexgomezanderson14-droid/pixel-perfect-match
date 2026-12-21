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

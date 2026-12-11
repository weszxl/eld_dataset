const DATA_SOURCES = window.POA_DATA_CONFIG.zones;
const ROADS_SOURCE = window.POA_DATA_CONFIG.roads;
const CLUSTERS_SOURCE = window.POA_DATA_CONFIG.regionClusters;
const CATALOG_SOURCE = window.POA_DATA_CONFIG.regionCatalog;

const BASE_MAPS = {
  satellite: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution:
      "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  },
  streets: {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
  },
};

const elements = {
  status: document.getElementById("regionDataStatus"),
  regionList: document.getElementById("regionList"),
  summaryCaption: document.getElementById("regionSummaryCaption"),
  legend: document.getElementById("regionLegend"),
  method: document.getElementById("regionMethod"),
  baseSatellite: document.getElementById("regionBaseSatellite"),
  baseStreets: document.getElementById("regionBaseStreets"),
  mapModeToggle: document.getElementById("regionMapModeToggle"),
  error: document.getElementById("regionLoadError"),
  errorMessage: document.getElementById("regionLoadErrorMessage"),
  mapHint: document.getElementById("regionMapHint"),
  mapAttribution: document.getElementById("regionMapAttribution"),
  hideUnclusteredZones: document.getElementById("hideUnclusteredZones"),
};

let map;
let clusterLayers = new Map();
let unassignedLayer;
let clusteredRoadsLayer;
let unclusteredRoadsLayer;
let hideUnclusteredZones = false;
let allZoneFeatures = [];
let zoneLayersById = new Map();
let clusterAssignments = new Map();
let mapMode = "roads";
let raisedHexLayers = new Set();
let selectedHexLayer;
let hoverClearTimeout;
let roadHoverClearTimeout;

function formatNumber(value) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(value);
}

function registerHexLayer(feature, layer) {
  const zoneId = feature.properties.id_zona;
  const layers = zoneLayersById.get(zoneId) || [];
  layers.push(layer);
  zoneLayersById.set(zoneId, layers);
  layer.on("mouseover", () => raiseHoveredHexagons(feature));
  layer.on("mouseout", scheduleClearRaisedHexagons);
}

function getNeighborFeatures(feature) {
  const { centroide_lat: latitude, centroide_lon: longitude } = feature.properties;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];

  return allZoneFeatures
    .map((candidate) => {
      const { id_zona: id, centroide_lat: candidateLatitude, centroide_lon: candidateLongitude } = candidate.properties;
      if (
        id === feature.properties.id_zona
        || !zoneLayersById.has(id)
        || (hideUnclusteredZones && !clusterAssignments.has(id))
        || !Number.isFinite(candidateLatitude)
        || !Number.isFinite(candidateLongitude)
      ) {
        return undefined;
      }
      const meanLatitude = ((latitude + candidateLatitude) / 2) * (Math.PI / 180);
      const northSouthMeters = (candidateLatitude - latitude) * 111_320;
      const eastWestMeters =
        (candidateLongitude - longitude) * 111_320 * Math.cos(meanLatitude);
      return { feature: candidate, distance: Math.hypot(northSouthMeters, eastWestMeters) };
    })
    .filter((candidate) => candidate && candidate.distance <= 520)
    .sort((left, right) => left.distance - right.distance)
    .slice(0, 6)
    .map(({ feature: neighbor }) => neighbor);
}

function clearRaisedHexagons() {
  window.clearTimeout(hoverClearTimeout);
  raisedHexLayers.forEach((layer) => {
    layer.getElement()?.classList.remove("hexagon-raised", "hexagon-neighbor-raised");
  });
  raisedHexLayers.clear();
}

function scheduleClearRaisedHexagons() {
  window.clearTimeout(hoverClearTimeout);
  hoverClearTimeout = window.setTimeout(clearRaisedHexagons, 80);
}

function raiseHoveredHexagons(feature) {
  if (mapMode !== "hexagons") return;
  window.clearTimeout(hoverClearTimeout);
  clearRaisedHexagons();

  getNeighborFeatures(feature).forEach((neighbor) => {
    (zoneLayersById.get(neighbor.properties.id_zona) || []).forEach((layer) => {
      layer.getElement()?.classList.add("hexagon-neighbor-raised");
      layer.bringToFront();
      raisedHexLayers.add(layer);
    });
  });
  (zoneLayersById.get(feature.properties.id_zona) || []).forEach((layer) => {
    layer.getElement()?.classList.add("hexagon-raised");
    layer.bringToFront();
    raisedHexLayers.add(layer);
  });
}

function clearRoadHighlight(layer) {
  layer.getElement()?.classList.remove("road-raised");
}

function clearSelectedHexagon() {
  if (!selectedHexLayer) return;
  selectedHexLayer.setStyle({ color: "#111111", weight: 0, opacity: 0 });
  selectedHexLayer = undefined;
}

function renderClusterRanking(regions, unassignedCount) {
  elements.regionList.replaceChildren();
  const labeledTotal = regions.reduce((total, region) => total + region.features.length, 0);

  regions.forEach((region) => {
    const item = document.createElement("li");
    const card = document.createElement("button");
    card.type = "button";
    card.className = "region-item";
    card.setAttribute("aria-pressed", "false");

    const rank = document.createElement("span");
    rank.className = "region-rank-badge";
    rank.textContent = `C${region.id}`;

    const swatch = document.createElement("span");
    swatch.className = "region-swatch";
    swatch.style.backgroundColor = region.color;

    const text = document.createElement("span");
    text.className = "region-item-text";
    const title = document.createElement("strong");
    title.textContent = region.name;
    const detail = document.createElement("small");
    detail.textContent = `${formatNumber(region.features.length)} zonas rotuladas`;
    const highlight = document.createElement("small");
    highlight.textContent = `Nome ilustrativo · ${region.description}`;
    const track = document.createElement("span");
    track.className = "region-score-track";
    track.setAttribute("aria-hidden", "true");
    const fill = document.createElement("i");
    fill.style.width = `${labeledTotal ? region.features.length / labeledTotal * 100 : 0}%`;
    fill.style.backgroundColor = region.color;
    track.append(fill);
    text.append(title, detail, highlight, track);

    const score = document.createElement("span");
    score.className = "region-item-score";
    score.textContent = `${formatNumber(labeledTotal ? region.features.length / labeledTotal * 100 : 0)}%`;

    const arrow = document.createElement("span");
    arrow.className = "region-item-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "›";

    card.setAttribute(
      "aria-label",
      `Cluster ${region.id}, ${region.name}, ${formatNumber(region.features.length)} zonas. Aproximar no mapa.`,
    );
    card.append(rank, swatch, text, score, arrow);
    card.addEventListener("click", () => selectCluster(region.id, true));
    item.append(card);
    elements.regionList.append(item);
  });

  elements.summaryCaption.textContent = `${formatNumber(labeledTotal)} rotuladas · ${formatNumber(unassignedCount)} sem rótulo`;
  elements.legend.replaceChildren();
  regions.forEach((region) => {
    const marker = document.createElement("span");
    marker.className = "region-legend-item";
    const dot = document.createElement("i");
    dot.style.backgroundColor = region.color;
    marker.append(dot, document.createTextNode(`C${region.id}`));
    elements.legend.append(marker);
  });
  const unassigned = document.createElement("span");
  unassigned.className = "region-legend-item";
  const unassignedDot = document.createElement("i");
  unassignedDot.style.backgroundColor = "#cbd4ce";
  unassigned.append(unassignedDot, document.createTextNode("Sem cluster"));
  elements.legend.append(unassigned);
}

async function loadMapGeoJSON() {
  for (const source of DATA_SOURCES) {
    const response = await fetch(source);
    if (response.status === 404) continue;
    if (!response.ok) {
      throw new Error(`O servidor respondeu ${response.status} ao abrir ${source}.`);
    }
    const payload = await response.json();
    if (
      payload.type !== "FeatureCollection"
      || !Array.isArray(payload.features)
      || !payload.features.length
    ) {
      throw new Error(`O arquivo ${source} não contém uma FeatureCollection GeoJSON válida.`);
    }
    return payload;
  }
  throw new Error(`Nenhum GeoJSON foi encontrado. Arquivos verificados: ${DATA_SOURCES.join(", ")}.`);
}

async function loadRoadFeatures() {
  const response = await fetch(ROADS_SOURCE);
  if (response.status === 404) return [];
  if (!response.ok) {
    throw new Error(`O servidor respondeu ${response.status} ao abrir ${ROADS_SOURCE}.`);
  }
  const payload = await response.json();
  if (payload.type !== "FeatureCollection" || !Array.isArray(payload.features)) {
    throw new Error(`O arquivo ${ROADS_SOURCE} não contém uma FeatureCollection GeoJSON válida.`);
  }
  return payload.features;
}

async function loadRegionCatalog() {
  const response = await fetch(CATALOG_SOURCE);
  if (!response.ok) throw new Error(`O servidor respondeu ${response.status} ao abrir ${CATALOG_SOURCE}.`);
  const payload = await response.json();
  if (
    payload.schema_version !== 1
    || payload.source !== "demo"
    || !Array.isArray(payload.clusters)
  ) {
    throw new Error("O catálogo demonstrativo de regiões não corresponde ao contrato esperado.");
  }
  return payload.clusters;
}

async function loadClusterAssignments() {
  const response = await fetch(CLUSTERS_SOURCE);
  if (!response.ok) {
    throw new Error(`O servidor respondeu ${response.status} ao abrir ${CLUSTERS_SOURCE}.`);
  }
  const lines = (await response.text()).trim().split(/\r?\n/);
  if (lines.shift() !== "id_zona,Cluster") {
    throw new Error("O CSV de clusters deve conter as colunas id_zona,Cluster.");
  }

  const assignments = new Map();
  lines.forEach((line) => {
    const [zoneId, clusterId] = line.split(",");
    if (!zoneId || !clusterId || assignments.has(zoneId)) {
      throw new Error(`Linha inválida ou id_zona duplicado no CSV de clusters: ${line}`);
    }
    assignments.set(zoneId, clusterId);
  });
  return assignments;
}

function groupFeaturesByCluster(features, catalog, assignments) {
  const catalogIds = new Set(catalog.map(({ id }) => id));
  const zoneIds = new Set(features.map(({ properties }) => properties.id_zona));
  const unknownAssignments = [...assignments.keys()].filter((id) => !zoneIds.has(id));
  const unknownClusters = [...assignments.values()].filter((id) => !catalogIds.has(id));
  if (unknownAssignments.length || unknownClusters.length) {
    throw new Error("O CSV de clusters não corresponde às zonas ou ao catálogo demonstrativo.");
  }

  const featuresByCluster = new Map(catalog.map(({ id }) => [id, []]));
  const unassignedFeatures = [];
  features.forEach((feature) => {
    const clusterId = assignments.get(feature.properties.id_zona);
    const group = featuresByCluster.get(clusterId);
    if (group) group.push(feature);
    else unassignedFeatures.push(feature);
  });

  return {
    regions: catalog.map((region) => ({ ...region, features: featuresByCluster.get(region.id) })),
    unassignedFeatures,
  };
}

function selectCluster(clusterId, zoomToBounds = false) {
  clearSelectedHexagon();
  clusterLayers.forEach((layer, id) => {
    const selected = id === clusterId;
    layer.setStyle({
      color: "#111111",
      weight: 0,
      opacity: 0,
      fillOpacity: selected ? 0.82 : 0.66,
    });
  });
  elements.regionList.querySelectorAll(".region-item").forEach((button) => {
    const selected = button.querySelector(".region-rank-badge")?.textContent === `C${clusterId}`;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  const selectedRegion = clusterLayers.get(clusterId);
  if (zoomToBounds && selectedRegion) {
    map.fitBounds(selectedRegion.getBounds(), { padding: [24, 24], maxZoom: 13 });
  }
  const selectedName = elements.regionList.querySelector(".region-item.is-selected .region-item-text strong")?.textContent;
  elements.mapHint.textContent = selectedName
    ? `Cluster ${clusterId} · ${selectedName} · nome ilustrativo`
    : "Rótulos do CSV · nomes de região ilustrativos";
}

function initializeMap(features, regions, unassignedFeatures, assignments, roadFeatures) {
  allZoneFeatures = features;
  clusterAssignments = assignments;
  zoneLayersById = new Map();
  hideUnclusteredZones = elements.hideUnclusteredZones.checked;
  const cityBounds = L.geoJSON({
    type: "FeatureCollection",
    features,
  }).getBounds();
  const navigationBounds = cityBounds.pad(0.08);
  map = L.map("regionMap", {
    zoomControl: true,
    maxBounds: navigationBounds,
    maxBoundsViscosity: 1,
  });
  const baseMapLayers = Object.fromEntries(
    Object.entries(BASE_MAPS).map(([name, source]) => [
      name,
      L.tileLayer(source.url, { maxZoom: 19, attribution: source.attribution }),
    ]),
  );
  let activeBaseMap = "satellite";
  baseMapLayers[activeBaseMap].addTo(map);
  const setBaseMap = (name) => {
    if (activeBaseMap === name) return;
    map.removeLayer(baseMapLayers[activeBaseMap]);
    activeBaseMap = name;
    baseMapLayers[activeBaseMap].addTo(map);
    elements.baseSatellite.setAttribute("aria-pressed", String(activeBaseMap === "satellite"));
    elements.baseStreets.setAttribute("aria-pressed", String(activeBaseMap === "streets"));
    elements.baseSatellite.classList.toggle("is-active", activeBaseMap === "satellite");
    elements.baseStreets.classList.toggle("is-active", activeBaseMap === "streets");
  };
  elements.baseSatellite.addEventListener("click", () => setBaseMap("satellite"));
  elements.baseStreets.addEventListener("click", () => setBaseMap("streets"));

  const regionById = new Map(regions.map((region) => [region.id, region]));
  clusterLayers = new Map();
  regions.forEach((region) => {
    if (!region.features.length) return;
    const layer = L.geoJSON(
      { type: "FeatureCollection", features: region.features },
      {
        style: {
          color: region.color,
          weight: 0,
          opacity: 0,
          fillColor: region.color,
          fillOpacity: 0.66,
        },
        onEachFeature: (feature, featureLayer) => {
          featureLayer.bindTooltip(
            `Cluster ${region.id} · ${region.name}<br>${feature.properties.id_zona}`,
            { className: "region-tooltip" },
          );
          registerHexLayer(feature, featureLayer);
          featureLayer.on("click", () => {
            selectCluster(region.id, true);
            featureLayer.setStyle({ color: "#173d30", weight: 1.5, opacity: 1 });
            featureLayer.bringToFront();
            selectedHexLayer = featureLayer;
          });
        },
      },
    );
    clusterLayers.set(region.id, layer);
  });

  unassignedLayer = undefined;
  if (unassignedFeatures.length) {
    unassignedLayer = L.geoJSON(
      { type: "FeatureCollection", features: unassignedFeatures },
      {
        style: { color: "#cbd4ce", weight: 0, opacity: 0, fillColor: "#cbd4ce", fillOpacity: 0.52 },
        onEachFeature: (feature, featureLayer) => {
          featureLayer.bindTooltip(`Sem cluster · ${feature.properties.id_zona}`, {
            className: "region-tooltip",
          });
          registerHexLayer(feature, featureLayer);
        },
      },
    );
  }

  const clusteredRoadFeatures = roadFeatures.filter((feature) =>
    assignments.has(feature.properties.id_zona),
  );
  const unclusteredRoadFeatures = roadFeatures.filter((feature) =>
    !assignments.has(feature.properties.id_zona),
  );
  const createRoadLayer = (features) => features.length
    ? L.geoJSON(
      { type: "FeatureCollection", features },
      {
        style: (feature) => {
          const clusterId = assignments.get(feature.properties.id_zona);
          const region = regionById.get(clusterId);
          return { color: region?.color || "#58656f", weight: 2, opacity: 0.9 };
        },
        onEachFeature: (feature, layer) => {
          layer.bindTooltip(`Ruas · ${feature.properties.id_zona}`, { className: "region-tooltip" });
          layer.on("mouseover", () => {
            window.clearTimeout(roadHoverClearTimeout);
            layer.getElement()?.classList.add("road-raised");
          });
          layer.on("mouseout", () => {
            window.clearTimeout(roadHoverClearTimeout);
            roadHoverClearTimeout = window.setTimeout(() => clearRoadHighlight(layer), 80);
          });
          const clusterId = assignments.get(feature.properties.id_zona);
          if (clusterId) layer.on("click", () => selectCluster(clusterId, true));
        },
      },
    )
    : undefined;
  clusteredRoadsLayer = createRoadLayer(clusteredRoadFeatures);
  unclusteredRoadsLayer = createRoadLayer(unclusteredRoadFeatures);

  mapMode = roadFeatures.length ? "roads" : "hexagons";
  const setLayerVisibility = (layer, visible) => {
    if (!layer) return;
    if (visible && !map.hasLayer(layer)) layer.addTo(map);
    if (!visible && map.hasLayer(layer)) map.removeLayer(layer);
  };
  const setMapMode = (nextMode) => {
    clearRaisedHexagons();
    mapMode = nextMode;
    const showRoads = mapMode === "roads";
    clusterLayers.forEach((layer) => {
      setLayerVisibility(layer, !showRoads);
    });
    setLayerVisibility(unassignedLayer, !showRoads && !hideUnclusteredZones);
    setLayerVisibility(clusteredRoadsLayer, showRoads);
    setLayerVisibility(unclusteredRoadsLayer, showRoads && !hideUnclusteredZones);
    elements.mapModeToggle.textContent = showRoads ? "Ver hexágonos" : "Ver ruas";
    elements.mapModeToggle.setAttribute("aria-pressed", String(!showRoads));
    elements.mapModeToggle.setAttribute(
      "aria-label",
      showRoads ? "Alternar para visualização em hexágonos" : "Alternar para visualização em ruas",
    );
    elements.mapHint.textContent = showRoads
      ? "Ruas coloridas pelo cluster de cada zona"
      : "Clusters por zona · nomes ilustrativos";
    elements.mapAttribution.textContent = showRoads
      ? "Ruas coloridas pelo cluster da zona · Dados do projeto"
      : "Clusters por zona · nomes ilustrativos";
  };
  elements.mapModeToggle.disabled = !roadFeatures.length;
  elements.mapModeToggle.addEventListener("click", () => {
    setMapMode(mapMode === "roads" ? "hexagons" : "roads");
  });
  elements.hideUnclusteredZones.addEventListener("change", () => {
    hideUnclusteredZones = elements.hideUnclusteredZones.checked;
    setMapMode(mapMode);
  });
  setMapMode(mapMode);

  const zoneLayer = L.geoJSON({ type: "FeatureCollection", features });
  const bounds = zoneLayer.getBounds();
  if (bounds.isValid()) {
    const padding = L.point(28, 28);
    map.fitBounds(bounds, { padding });
    map.setMinZoom(map.getBoundsZoom(bounds, false, padding));
    map.on("resize", () => {
      const minimumZoom = map.getBoundsZoom(bounds, false, padding);
      map.setMinZoom(minimumZoom);
      if (map.getZoom() < minimumZoom) map.setZoom(minimumZoom);
    });
  }
}

function showLoadError(error) {
  elements.errorMessage.textContent = error.message;
  elements.error.classList.remove("hidden");
}

async function startApp() {
  try {
    const [{ features }, catalog, assignments, roadFeatures] = await Promise.all([
      loadMapGeoJSON(),
      loadRegionCatalog(),
      loadClusterAssignments(),
      loadRoadFeatures(),
    ]);
    const { regions, unassignedFeatures } = groupFeaturesByCluster(features, catalog, assignments);
    renderClusterRanking(regions, unassignedFeatures.length);
    elements.method.textContent =
      "Atribuições lidas do CSV do projeto; nomes e descrições são ilustrativos. Barras mostram a participação entre zonas rotuladas; as demais aparecem em cinza.";
    elements.status.querySelector("span:last-child").textContent =
      "Clusters do CSV carregados · nomes ilustrativos";
    elements.status.classList.add("is-ready", "is-demo");
    initializeMap(features, regions, unassignedFeatures, assignments, roadFeatures);
  } catch (error) {
    showLoadError(error instanceof Error ? error : new Error(String(error)));
  }
}

startApp();

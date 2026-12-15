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
  baseMapToggle: document.getElementById("regionBaseToggle"),
  mapModeToggle: document.getElementById("regionMapModeToggle"),
  error: document.getElementById("regionLoadError"),
  errorMessage: document.getElementById("regionLoadErrorMessage"),
  mapHint: document.getElementById("regionMapHint"),
  mapAttribution: document.getElementById("regionMapAttribution"),
  hideUnclusteredZones: document.getElementById("hideUnclusteredZones"),
};
const COPY = window.POA_UI_TEXT.regions;
const SHARED_COPY = window.POA_UI_TEXT.shared;

let map;
let clusterLayers = new Map();
let unassignedLayer;
let clusteredRoadsLayer;
let unclusteredRoadsLayer;
let hideUnclusteredZones = false;
let allZoneFeatures = [];
let zoneLayersById = new Map();
let clusterAssignments = new Map();
let regionsColorById = new Map();
let mapMode = "roads";
let selectedClusterId;
let raisedHexLayers = new Set();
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

    const text = document.createElement("span");
    text.className = "region-item-text";
    const title = document.createElement("strong");
    title.textContent = region.name;
    const detail = document.createElement("small");
    detail.textContent = COPY.regionCount.replace("{count}", formatNumber(region.features.length));
    text.append(title, detail);

    const score = document.createElement("span");
    score.className = "region-item-score";
    score.textContent = `${formatNumber(labeledTotal ? region.features.length / labeledTotal * 100 : 0)}%`;

    const arrow = document.createElement("span");
    arrow.className = "region-item-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "›";

    card.setAttribute(
      "aria-label",
      COPY.regionCardLabel
        .replace("{id}", region.id)
        .replace("{count}", formatNumber(region.features.length)),
    );
    card.append(rank, text, score, arrow);
    card.addEventListener("click", () => selectCluster(region.id, true));
    item.append(card);
    elements.regionList.append(item);
  });

  elements.summaryCaption.textContent = COPY.summaryCounts
    .replace("{labeled}", formatNumber(labeledTotal))
    .replace("{unassigned}", formatNumber(unassignedCount));
  elements.legend.replaceChildren();
  regions.forEach((region) => {
    const marker = document.createElement("span");
    marker.className = "region-legend-item";
    marker.dataset.clusterId = region.id;
    const dot = document.createElement("i");
    dot.style.backgroundColor = region.color;
    marker.title = COPY.legendEntry
      .replace("{id}", region.id)
      .replace("{color}", region.color_name)
      .replace("{name}", region.name);
    marker.setAttribute("aria-label", marker.title);
    marker.append(dot, document.createTextNode(`C${region.id} · ${region.color_name}`));
    elements.legend.append(marker);
  });
  const unassigned = document.createElement("span");
  unassigned.className = "region-legend-item";
  const unassignedDot = document.createElement("i");
  unassignedDot.style.backgroundColor = "#cbd4ce";
  unassigned.append(unassignedDot, document.createTextNode(COPY.noCluster));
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
    || payload.source !== "project"
    || !Array.isArray(payload.clusters)
  ) {
    throw new Error("O catálogo de cores dos clusters não corresponde ao contrato esperado.");
  }
  return payload.clusters;
}

async function loadClusterAssignments() {
  const response = await fetch(CLUSTERS_SOURCE);
  if (!response.ok) {
    throw new Error(`O servidor respondeu ${response.status} ao abrir ${CLUSTERS_SOURCE}.`);
  }
  const lines = (await response.text()).trim().split(/\r?\n/);
  const headers = (lines.shift() || "").split(",").map((column) => column.trim());
  const zoneIdx = headers.indexOf("id_zona");
  const clusterIdx = headers.includes("cluster_id")
    ? headers.indexOf("cluster_id")
    : headers.indexOf("Cluster");
  if (zoneIdx === -1 || clusterIdx === -1) {
    throw new Error("O CSV de clusters deve conter as colunas id_zona e cluster_id (ou Cluster).");
  }

  const assignments = new Map();
  lines.forEach((line) => {
    if (!line.trim()) return;
    const parts = line.split(",");
    const zoneId = parts[zoneIdx]?.trim();
    const clusterId = parts[clusterIdx]?.trim();
    if (!zoneId || !clusterId || assignments.has(zoneId)) {
      throw new Error(`Linha inválida ou id_zona duplicado no CSV de clusters: ${line}`);
    }
    if (clusterId === "-1") return;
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
    throw new Error("O CSV de clusters não corresponde às zonas ou ao catálogo do projeto.");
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
  selectedClusterId = clusterId;
  clusterLayers.forEach((layer, id) => {
    const selected = id === clusterId;
    layer.eachLayer((featureLayer) => {
      featureLayer.setStyle({
        color: selected ? "#102a43" : "#ffffff",
        weight: selected ? 2 : 0.7,
        opacity: selected ? 1 : 0.75,
        fillOpacity: selected ? 0.9 : 0.2,
      });
      featureLayer.getElement()?.classList.toggle("cluster-selected", selected);
    });
    if (selected) layer.bringToFront();
  });
  if (unassignedLayer) {
    unassignedLayer.setStyle({
      color: "#ffffff",
      weight: 0.5,
      opacity: 0.6,
      fillOpacity: 0.18,
    });
  }
  if (clusteredRoadsLayer) {
    clusteredRoadsLayer.eachLayer((layer) => {
      const featureClusterId = clusterAssignments.get(layer.feature.properties.id_zona);
      layer.setStyle({
        color: regionsColorById.get(featureClusterId) || "#58656f",
        weight: featureClusterId === selectedClusterId ? 3.8 : 2,
        opacity: featureClusterId === selectedClusterId ? 1 : 0.2,
      });
    });
  }
  elements.regionList.querySelectorAll(".region-item").forEach((button) => {
    const selected = button.querySelector(".region-rank-badge")?.textContent === `C${clusterId}`;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  elements.legend.querySelectorAll(".region-legend-item[data-cluster-id]").forEach((item) => {
    const selected = item.dataset.clusterId === clusterId;
    item.classList.toggle("is-selected", selected);
    if (selected) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
  });
  const selectedRegion = clusterLayers.get(clusterId);
  if (zoomToBounds && selectedRegion) {
    map.fitBounds(selectedRegion.getBounds(), { padding: [24, 24], maxZoom: 13 });
  }
  const selectedName = elements.regionList.querySelector(".region-item.is-selected .region-item-text strong")?.textContent;
  elements.mapHint.textContent = selectedName
    ? COPY.selectedHint.replace("{id}", clusterId).replace("{name}", selectedName)
    : COPY.clustersHint;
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
  const updateBaseMapButton = () => {
    const activeLabel = activeBaseMap === "satellite"
      ? SHARED_COPY.mapBaseSatellite
      : SHARED_COPY.mapBaseStreet;
    const nextLabel = activeBaseMap === "satellite"
      ? SHARED_COPY.mapBaseStreet
      : SHARED_COPY.mapBaseSatellite;
    elements.baseMapToggle.querySelector("span").textContent = activeLabel;
    elements.baseMapToggle.setAttribute("aria-pressed", String(activeBaseMap === "satellite"));
    elements.baseMapToggle.setAttribute(
      "aria-label",
      SHARED_COPY.mapBaseCurrent.replace("{mode}", activeLabel).replace("{next}", nextLabel),
    );
    elements.baseMapToggle.title = SHARED_COPY.mapBaseCurrent
      .replace("{mode}", activeLabel)
      .replace("{next}", nextLabel);
  };
  updateBaseMapButton();
  const setBaseMap = (name) => {
    if (activeBaseMap === name) return;
    map.removeLayer(baseMapLayers[activeBaseMap]);
    activeBaseMap = name;
    baseMapLayers[activeBaseMap].addTo(map);
    updateBaseMapButton();
  };
  elements.baseMapToggle.addEventListener("click", () => {
    setBaseMap(activeBaseMap === "satellite" ? "streets" : "satellite");
  });

  regionsColorById = new Map(regions.map((region) => [region.id, region.color]));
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
            COPY.regionTooltip
              .replace("{id}", region.id)
              .replace("{name}", region.name)
              .replace("{zone}", feature.properties.id_zona),
            { className: "region-tooltip" },
          );
          registerHexLayer(feature, featureLayer);
          featureLayer.on("click", () => selectCluster(region.id, true));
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
        style: { color: "#cbd4ce", weight: 0.5, opacity: 0.6, fillColor: "#cbd4ce", fillOpacity: 0.45 },
        onEachFeature: (feature, featureLayer) => {
          featureLayer.bindTooltip(COPY.unassignedTooltip.replace("{zone}", feature.properties.id_zona), {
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
          const color = regionsColorById.get(clusterId);
          const selected = clusterId === selectedClusterId;
          return {
            color: color || "#58656f",
            weight: selected ? 3.8 : 2,
            opacity: selected ? 1 : selectedClusterId ? 0.2 : 0.9,
          };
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
    mapMode = roadFeatures.length ? nextMode : "hexagons";
    const showRoads = mapMode === "roads";
    clusterLayers.forEach((layer, clusterId) => {
      setLayerVisibility(layer, !showRoads);
      if (!showRoads) {
        layer.eachLayer((featureLayer) => {
          featureLayer.getElement()?.classList.toggle(
            "cluster-selected",
            clusterId === selectedClusterId,
          );
        });
      }
    });
    setLayerVisibility(unassignedLayer, !showRoads && !hideUnclusteredZones);
    setLayerVisibility(clusteredRoadsLayer, showRoads);
    setLayerVisibility(unclusteredRoadsLayer, showRoads && !hideUnclusteredZones);
    elements.mapModeToggle.textContent = showRoads ? COPY.mapModeHexagons : COPY.mapModeRoads;
    elements.mapModeToggle.setAttribute("aria-pressed", String(!showRoads));
    elements.mapModeToggle.setAttribute(
      "aria-label",
      showRoads ? COPY.mapModeHexagonsAria : COPY.mapModeRoadsAria,
    );
    elements.mapHint.textContent = showRoads
      ? COPY.roadsHint
      : COPY.clustersHint;
    elements.mapAttribution.textContent = showRoads
      ? COPY.roadsAttribution
      : COPY.clustersAttribution;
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
    elements.method.textContent = COPY.method;
    elements.status.querySelector("span:last-child").textContent = COPY.loaded;
    elements.status.classList.add("is-ready");
    initializeMap(features, regions, unassignedFeatures, assignments, roadFeatures);
  } catch (error) {
    showLoadError(error instanceof Error ? error : new Error(String(error)));
  }
}

startApp();

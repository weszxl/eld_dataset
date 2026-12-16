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
  insightBadge: document.getElementById("regionInsightBadge"),
  insightTitle: document.getElementById("regionInsightTitle"),
  insightDescription: document.getElementById("regionInsightDescription"),
  insightPriority: document.getElementById("regionInsightPriority"),
  insightAccidents: document.getElementById("regionInsightAccidents"),
  insightHighPriority: document.getElementById("regionInsightHighPriority"),
  method: document.getElementById("regionMethod"),
  baseMapToggle: document.getElementById("regionBaseToggle"),
  mapModeToggle: document.getElementById("regionMapModeToggle"),
  hideUnclusteredZones: document.getElementById("hideUnclusteredZones"),
  error: document.getElementById("regionLoadError"),
  errorMessage: document.getElementById("regionLoadErrorMessage"),
  mapHint: document.getElementById("regionMapHint"),
  mapAttribution: document.getElementById("regionMapAttribution"),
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

function formatMetric(value, digits = 1) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits }).format(value);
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
  regions.sort((left, right) => {
    const leftScore = left.features.reduce((total, feature) =>
      total + feature.properties.score_prioridade, 0) / left.features.length;
    const rightScore = right.features.reduce((total, feature) =>
      total + feature.properties.score_prioridade, 0) / right.features.length;
    return rightScore - leftScore;
  });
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
    rank.style.setProperty("--cluster-color", region.color);
    card.style.setProperty("--cluster-color", region.color);

    const text = document.createElement("span");
    text.className = "region-item-text";
    const title = document.createElement("strong");
    title.textContent = region.name;
    const detail = document.createElement("small");
    const meanScore = region.features.reduce(
      (total, feature) => total + feature.properties.score_prioridade,
      0,
    ) / region.features.length;
    const meanAccidents = region.features.reduce(
      (total, feature) => total + feature.properties.qtd_acidentes_ciclistas,
      0,
    ) / region.features.length;
    detail.textContent = `${COPY.regionCount.replace("{count}", formatNumber(region.features.length))} · ${COPY.averagePriority} ${formatMetric(meanScore)} · ${COPY.averageAccidents} ${formatMetric(meanAccidents)}`;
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
        .replace("{name}", region.name)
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
}

async function loadPriorityGeoJSON() {
  const source = DATA_SOURCES[0];
  if (!source?.includes("mapa_prioridade_poa.geojson")) {
    throw new Error("O mapa de regiões deve priorizar public/data/mapa_prioridade_poa.geojson.");
  }
  const response = await fetch(source);
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? `Arquivo do modelo de prioridade não encontrado: ${source}.`
        : `O servidor respondeu ${response.status} ao abrir ${source}.`,
    );
  }
  const payload = await response.json();
  if (
    payload.type !== "FeatureCollection"
    || !Array.isArray(payload.features)
    || !payload.features.length
  ) {
    throw new Error(`O arquivo ${source} não contém uma FeatureCollection GeoJSON válida.`);
  }
  const requiredProperties = [
    "id_zona",
    "cluster_id",
    "perfil_zona",
    "score_prioridade",
    "qtd_acidentes_ciclistas",
    "nivel_prioridade",
  ];
  const firstProperties = payload.features[0].properties || {};
  const missingProperties = requiredProperties.filter(
    (property) => !Object.hasOwn(firstProperties, property),
  );
  if (missingProperties.length) {
    throw new Error(`O GeoJSON do modelo não contém os campos necessários: ${missingProperties.join(", ")}.`);
  }
  return payload;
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
  const catalogIds = new Set(catalog.map(({ id }) => String(id)));
  const zoneIds = new Set(features.map(({ properties }) => properties.id_zona));
  const unknownAssignments = [...assignments.keys()].filter((id) => !zoneIds.has(id));
  const unknownClusters = [...assignments.values()].filter((id) => !catalogIds.has(String(id)));
  if (unknownAssignments.length || unknownClusters.length) {
    throw new Error("O CSV de clusters não corresponde às zonas ou ao catálogo do projeto.");
  }

  const catalogById = new Map(catalog.map((region) => [String(region.id), region]));
  const featuresByCluster = new Map(catalog.map(({ id }) => [String(id), []]));
  const unassignedFeatures = [];
  features.forEach((feature) => {
    const zoneId = feature.properties.id_zona;
    if (!zoneId) {
      throw new Error("Zona sem id_zona válido.");
    }
    const clusterId = assignments.get(zoneId);
    if (!clusterId) {
      unassignedFeatures.push(feature);
      return;
    }
    const group = featuresByCluster.get(String(clusterId));
    if (!group || !catalogById.has(String(clusterId))) {
      throw new Error(`O cluster ${clusterId} não possui cor cadastrada no catálogo.`);
    }
    group.push(feature);
  });

  return {
    regions: catalog.map((region) => ({
      ...region,
      features: featuresByCluster.get(String(region.id)),
    })).filter((region) => region.features.length),
    unassignedFeatures,
    assignments,
  };
}

function selectCluster(clusterId, zoomToBounds = false) {
   if (selectedClusterId === clusterId) {
    clearClusterSelection();
    return;
  }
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
  if (clusteredRoadsLayer) {
    clusteredRoadsLayer.eachLayer((layer) => {
      const featureClusterId = clusterAssignments.get(layer.feature.properties.id_zona);
      layer.setStyle({
        color: regionsColorById.get(featureClusterId) || "#64748b",
        weight: featureClusterId === selectedClusterId ? 4.2 : 2.4,
        opacity: featureClusterId === selectedClusterId ? 1 : 0.22,
      });
    });
  }
  if (unassignedLayer) {
    unassignedLayer.setStyle({
      color: "#ffffff",
      weight: 0.5,
      opacity: 0.6,
      fillOpacity: 0.18,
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
    if (window.innerWidth <= 768) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }
  const selectedName = elements.regionList.querySelector(".region-item.is-selected .region-item-text strong")?.textContent;
  const clusterFeatures = selectedRegion?._regionFeatures || [];
  if (selectedName && clusterFeatures.length) {
    const count = clusterFeatures.length;
    const meanScore = clusterFeatures.reduce(
      (total, feature) => total + feature.properties.score_prioridade,
      0,
    ) / count;
    const accidentTotal = clusterFeatures.reduce(
      (total, feature) => total + feature.properties.qtd_acidentes_ciclistas,
      0,
    );
    const highPriority = clusterFeatures.filter(({ properties }) =>
      ["Alta", "Crítica"].includes(properties.nivel_prioridade),
    ).length;
    elements.insightBadge.textContent = `C${clusterId}`;
    elements.insightTitle.textContent = selectedName;
    elements.insightDescription.textContent = COPY.selectedClusterSummary
      .replace("{count}", formatNumber(count));
    elements.insightPriority.textContent = `${formatMetric(meanScore)} / 100`;
    elements.insightAccidents.textContent = formatNumber(accidentTotal);
    elements.insightHighPriority.textContent = `${formatNumber(highPriority)} (${formatMetric(highPriority / count * 100, 0)}%)`;
  } else {
    elements.insightBadge.textContent = "—";
    elements.insightTitle.textContent = COPY.selectCluster;
    elements.insightDescription.textContent = COPY.selectClusterHint;
    elements.insightPriority.textContent = "—";
    elements.insightAccidents.textContent = "—";
    elements.insightHighPriority.textContent = "—";
  }
  elements.mapHint.textContent = selectedName
    ? COPY.selectedHint.replace("{id}", clusterId).replace("{name}", selectedName)
    : COPY.clustersHint;
}
function clearClusterSelection() {
  selectedClusterId = null;

  // Restaura o estilo de todos os clusters
  clusterLayers.forEach((layer) => {
    layer.eachLayer((featureLayer) => {
      featureLayer.setStyle({
        color: "#ffffff",
        weight: 0.7,
        opacity: 0.75,
        fillOpacity: 0.2,
      });

      featureLayer.getElement()?.classList.remove("cluster-selected");
    });
  });

  // Restaura as vias coloridas por cluster
  if (clusteredRoadsLayer) {
    clusteredRoadsLayer.eachLayer((layer) => {
      const featureClusterId = clusterAssignments.get(
        layer.feature.properties.id_zona
      );

      layer.setStyle({
        color: regionsColorById.get(featureClusterId) || "#64748b",
        weight: 2.4,
        opacity: 0.75,
      });
    });
  }
  if (unassignedLayer) {
    unassignedLayer.setStyle({
      color: "#cbd4ce",
      weight: 0.5,
      opacity: 0.6,
      fillOpacity: 0.45,
    });
  }

  // Remove seleção da lista
  elements.regionList.querySelectorAll(".region-item").forEach((button) => {
    button.classList.remove("is-selected");
    button.setAttribute("aria-pressed", "false");
  });

  // Remove seleção da legenda
  elements.legend
    .querySelectorAll(".region-legend-item[data-cluster-id]")
    .forEach((item) => {
      item.classList.remove("is-selected");
      item.removeAttribute("aria-current");
    });

  // Limpa painel de informações
  elements.insightBadge.textContent = "—";
  elements.insightTitle.textContent = COPY.selectCluster;
  elements.insightDescription.textContent = COPY.selectClusterHint;
  elements.insightPriority.textContent = "—";
  elements.insightAccidents.textContent = "—";
  elements.insightHighPriority.textContent = "—";

  // Restaura mensagem do mapa
  elements.mapHint.textContent = COPY.clustersHint;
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
  const isMobileViewport = () => window.innerWidth <= 768;
  const navigationBounds = cityBounds.pad(0.25);
  map = L.map("regionMap", {
    center: cityBounds.getCenter(),
    zoom: isMobileViewport() ? 10 : 11,
    zoomControl: true,
    maxBounds: navigationBounds,
    maxBoundsViscosity: 0.85,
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

  const getBoundsPadding = () => (isMobileViewport() ? [16, 16] : [28, 28]);
  const syncMapBounds = (refit = false) => {
    const isMobile = isMobileViewport();
    const [px, py] = getBoundsPadding();
    map.invalidateSize(false);
    if (refit) {
      map.setMinZoom(0);
      map.fitBounds(cityBounds, {
        padding: [px, py],
        maxZoom: isMobile ? 10 : 11,
        animate: false,
      });
      map.setMinZoom(Math.min(map.getZoom(), isMobile ? 10 : 11));
    } else {
      const minimumZoom = Math.min(
        isMobile ? 10 : 11,
        map.getBoundsZoom(cityBounds, false, L.point(px * 2, py * 2)),
      );
      map.setMinZoom(minimumZoom);
      if (map.getZoom() < minimumZoom) map.setZoom(minimumZoom, { animate: false });
    }
  };
  syncMapBounds(true);

  regionsColorById = new Map(regions.map((region) => [String(region.id), region.color]));
  clusterLayers = new Map();
  regions.forEach((region) => {
    if (!region.features.length) return;
    const layer = L.geoJSON(
      { type: "FeatureCollection", features: region.features },
      {
        style: {
          color: "#1e293b",
          weight: 0.45,
          opacity: 0.55,
          fillColor: region.color,
          fillOpacity: 0.76,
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
    layer._regionFeatures = region.features;
    clusterLayers.set(region.id, layer);
  });

  unassignedLayer = unassignedFeatures.length
    ? L.geoJSON(
      { type: "FeatureCollection", features: unassignedFeatures },
      {
        style: {
          color: "#cbd4ce",
          weight: 0.5,
          opacity: 0.6,
          fillColor: "#cbd4ce",
          fillOpacity: 0.45,
        },
        onEachFeature: (feature, featureLayer) => {
          featureLayer.bindTooltip(
            COPY.unassignedTooltip.replace("{zone}", feature.properties.id_zona),
            { className: "region-tooltip" },
          );
          registerHexLayer(feature, featureLayer);
        },
      },
    )
    : undefined;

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
            color: color || "#64748b",
            weight: selected ? 4.2 : 2.6,
            opacity: selected ? 1 : selectedClusterId ? 0.22 : 0.96,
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
  syncMapBounds(true);
  map.on("resize", () => syncMapBounds(false));
  window.addEventListener("orientationchange", () => window.setTimeout(() => syncMapBounds(true), 200));
  window.addEventListener("ciclovias:splash-ended", () => syncMapBounds(true));
}

function showLoadError(error) {
  elements.errorMessage.textContent = error.message;
  elements.error.classList.remove("hidden");
}

async function startApp() {
  try {
    const [{ features }, catalog, assignments, roadFeatures] = await Promise.all([
      loadPriorityGeoJSON(),
      loadRegionCatalog(),
      loadClusterAssignments(),
      loadRoadFeatures(),
    ]);
    const { regions, unassignedFeatures } = groupFeaturesByCluster(features, catalog, assignments);
    renderClusterRanking(regions, unassignedFeatures.length);
    elements.method.textContent = COPY.method;
    elements.status.querySelector("span:last-child").textContent = COPY.loaded
      .replace("{zones}", formatNumber(features.length))
      .replace("{clusters}", String(regions.length));
    elements.status.classList.add("is-ready");
    initializeMap(features, regions, unassignedFeatures, assignments, roadFeatures);
  } catch (error) {
    showLoadError(error instanceof Error ? error : new Error(String(error)));
  }
}

startApp();

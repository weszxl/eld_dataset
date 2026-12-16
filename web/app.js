const DATA_SOURCES = window.POA_DATA_CONFIG.zones;
const ROADS_SOURCE = window.POA_DATA_CONFIG.roads;
const CYCLEWAYS_SOURCE = window.POA_DATA_CONFIG.cycleways;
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

const METRIC_CATALOG = window.POA_UI_TEXT.metrics;
const COPY = window.POA_UI_TEXT.map;
const SHARED_COPY = window.POA_UI_TEXT.shared;

const COLOR_SCALE_STOPS = [
  { maxRatio: 0.1, color: "#fef9c3" }, // Amarelo muito claro
  { maxRatio: 0.2, color: "#fef08a" }, // Amarelo claro
  { maxRatio: 0.3, color: "#fde047" }, // Amarelo
  { maxRatio: 0.4, color: "#facc15" }, // Amarelo dourado
  { maxRatio: 0.5, color: "#fbbf24" }, // Dourado
  { maxRatio: 0.6, color: "#f59e0b" }, // Âmbar
  { maxRatio: 0.7, color: "#fb923c" }, // Laranja claro
  { maxRatio: 0.75, color: "#f97316" }, // Laranja
  { maxRatio: 0.8, color: "#ea580c" }, // Laranja escuro
  { maxRatio: 0.85, color: "#ef4444" }, // Vermelho claro
  { maxRatio: 0.9, color: "#dc2626" }, // Vermelho
  { maxRatio: 0.95, color: "#b91c1c" }, // Vermelho escuro
  { maxRatio: 1.01, color: "#7f1d1d" }, // Vermelho intenso
];

const formatNumber = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});
const formatInteger = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
});

const elements = {
  dataStatus: document.getElementById("dataStatus"),
  metricSelect: document.getElementById("metricSelect"),
  bairroSelect: document.getElementById("bairroSelect"),
  priorityFilter: document.getElementById("priorityFilter"),
  prioritySelect: document.getElementById("prioritySelect"),
  clusterFilter: document.getElementById("clusterFilter"),
  clusterSelect: document.getElementById("clusterSelect"),
  showExistingCycleways: document.getElementById("showExistingCycleways"),
  zeroCycleFilter: document.getElementById("zeroCycleFilter"),
  hideRuralFilter: document.getElementById("hideRuralFilter"),
  hillFilter: document.getElementById("hillFilter"),
  noRoadFilter: document.getElementById("noRoadFilter"),
  resetFilters: document.getElementById("resetFilters"),
  mapModeToggle: document.getElementById("mapModeToggle"),
  baseMapToggle: document.getElementById("baseMapToggle"),
  metricLabel: document.getElementById("metricLabel"),
  mapAttribution: document.getElementById("mapAttribution"),
  kpiZones: document.getElementById("kpiZones"),
  kpiViable: document.getElementById("kpiViable"),
  kpiPopulation: document.getElementById("kpiPopulation"),
  kpiAccidents: document.getElementById("kpiAccidents"),
  rankingCaption: document.getElementById("rankingCaption"),
  rankingList: document.getElementById("rankingList"),
  zoneDetails: document.getElementById("zoneDetails"),
  legendDescription: document.getElementById("legendDescription"),
  legendMaximum: document.getElementById("legendMaximum"),
  loadError: document.getElementById("loadError"),
  loadErrorMessage: document.getElementById("loadErrorMessage"),
};

let map;
let allFeatures = [];
let allRoadFeatures = [];
let allCyclewayFeatures = [];
let currentLayer;
let cyclewaysLayer;
let hoverTargetLayer;
let roadLiftLayer;
let selectedFeatureId;
let zoneLayersById = new Map();
let visibleFeaturesById = new Map();
let visibleRoadFeaturesByZoneId = new Map();
let activeMetric;
let mapMode = "roads";
let activeBaseMap = "satellite";
let currentMinimum = 0;
let currentMaximum = 1;
let raisedFeatureIds = new Set();
let hoverClearTimeout;
let activeHoverTooltip;
let activeHoveredZoneId;

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function numberOrZero(value) {
  return isNumber(value) ? value : 0;
}

function displayNumber(value, digits = 1) {
  if (!isNumber(value)) return "Sem dado";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits }).format(value);
}

function getNeighborFeatures(feature) {
  const { centroide_lat: latitude, centroide_lon: longitude } = feature.properties;
  if (!isNumber(latitude) || !isNumber(longitude)) return [];

  return allFeatures
    .filter((candidate) => {
      const { id_zona: id, centroide_lat: candidateLatitude, centroide_lon: candidateLongitude } =
        candidate.properties;
      if (id === feature.properties.id_zona || !zoneLayersById.has(id)) return false;
      if (!isNumber(candidateLatitude) || !isNumber(candidateLongitude)) return false;

      const meanLatitude = ((latitude + candidateLatitude) / 2) * (Math.PI / 180);
      const northSouthMeters = (candidateLatitude - latitude) * 111_320;
      const eastWestMeters =
        (candidateLongitude - longitude) * 111_320 * Math.cos(meanLatitude);
      return Math.hypot(northSouthMeters, eastWestMeters) <= 520;
    })
    .map((candidate) => {
      const candidateLatitude = candidate.properties.centroide_lat;
      const candidateLongitude = candidate.properties.centroide_lon;
      const meanLatitude = ((latitude + candidateLatitude) / 2) * (Math.PI / 180);
      const northSouthMeters = (candidateLatitude - latitude) * 111_320;
      const eastWestMeters =
        (candidateLongitude - longitude) * 111_320 * Math.cos(meanLatitude);
      return { feature: candidate, distance: Math.hypot(northSouthMeters, eastWestMeters) };
    })
    .sort((left, right) => left.distance - right.distance)
    .slice(0, 6)
    .map(({ feature: neighbor }) => neighbor);
}

function clearRaisedFeatures() {
  raisedFeatureIds.forEach((id) => {
    const layers = zoneLayersById.get(id) || [];
    layers.forEach((layer) => {
      layer.getElement()?.classList.remove("hexagon-raised", "hexagon-neighbor-raised");
      if (id === selectedFeatureId) {
        layer.setStyle(getSelectedZoneStyle(layer.feature.properties));
      }
    });
  });
  raisedFeatureIds.clear();
  activeHoveredZoneId = undefined;
  if (roadLiftLayer) {
    const layerToRemove = roadLiftLayer;
    layerToRemove.eachLayer((layer) => {
      layer.getElement()?.classList.remove("road-raised", "road-neighbor-raised");
    });
    window.setTimeout(() => {
      if (map.hasLayer(layerToRemove)) map.removeLayer(layerToRemove);
    }, 220);
    roadLiftLayer = undefined;
  }
  if (activeHoverTooltip) {
    map.removeLayer(activeHoverTooltip);
    activeHoverTooltip = undefined;
  }
}

function raiseHoveredFeatures(feature) {
  window.clearTimeout(hoverClearTimeout);
  clearRaisedFeatures();

  const neighbors = mapMode === "hexagons" ? getNeighborFeatures(feature) : [];
  const centerId = feature.properties.id_zona;
  activeHoveredZoneId = centerId;
  neighbors.forEach((neighbor) => {
    const id = neighbor.properties.id_zona;
    const layers = zoneLayersById.get(id) || [];
    layers.forEach((layer) => {
      if (mapMode === "hexagons") {
        layer.getElement()?.classList.add("hexagon-neighbor-raised");
        layer.bringToFront();
      }
    });
    if (!layers.length) return;
    raisedFeatureIds.add(id);
  });

  const centerLayers = zoneLayersById.get(centerId) || [];
  if (centerLayers.length) {
    centerLayers.forEach((layer) => {
      if (mapMode === "hexagons") {
        layer.getElement()?.classList.add("hexagon-raised");
        layer.bringToFront();
      }
    });
  }
  raisedFeatureIds.add(centerId);

  if (mapMode === "roads") {
    const raisedIds = new Set([centerId]);
    const raisedRoads = [...raisedIds].flatMap((id) => visibleRoadFeaturesByZoneId.get(id) || []);
    if (raisedRoads.length) {
      roadLiftLayer = L.geoJSON(
        { type: "FeatureCollection", features: raisedRoads },
        {
          renderer: L.svg({ padding: 0.5 }),
          style: (road) => {
            const zone = visibleFeaturesById.get(road.properties.id_zona);
            return zone ? getZoneStyle(zone.properties) : { color: "#899990", weight: 2, opacity: 0.85 };
          },
        },
      ).addTo(map);
      roadLiftLayer.eachLayer((layer) => {
        layer.getElement()?.classList.add("road-raised");
      });
    }
  }

  const { centroide_lat: latitude, centroide_lon: longitude } = feature.properties;
  if (isNumber(latitude) && isNumber(longitude)) {
    activeHoverTooltip = L.tooltip({
      direction: "top",
      offset: L.point(0, -12),
      opacity: 0.95,
    })
      .setContent(
        `${centerId} · ${feature.properties.bairro_referencia} | ${activeMetric.label}: ${displayNumber(feature.properties[activeMetric.key])}`,
      )
      .setLatLng([latitude, longitude])
      .addTo(map);
  }
}

function scheduleClearRaisedFeatures() {
  window.clearTimeout(hoverClearTimeout);
  hoverClearTimeout = window.setTimeout(clearRaisedFeatures, 80);
}

function handleFeatureMouseOver(feature, event) {
  window.clearTimeout(hoverClearTimeout);
  if (activeHoveredZoneId === feature.properties.id_zona) return;
  raiseHoveredFeatures(feature);
}

function appendDetailRow(container, label, value) {
  const labelElement = document.createElement("span");
  labelElement.className = "detail-label";
  labelElement.textContent = label;

  const valueElement = document.createElement("span");
  valueElement.className = "detail-value";
  valueElement.textContent = value;

  container.append(labelElement, valueElement);
}

function renderDetails(properties) {
  elements.zoneDetails.className = "detail-content";
  elements.zoneDetails.replaceChildren();

  const title = document.createElement("h3");
  title.className = "detail-title";
  title.textContent = `${properties.id_zona || "Hexágono"} · ${properties.bairro_referencia || "Bairro não informado"}`;

  const subtitle = document.createElement("p");
  subtitle.className = "detail-subtitle";
  subtitle.textContent = properties.viavel_ml
    ? "Zona elegível para o modelo"
    : properties.inviavel_relevo
      ? "Zona inviável por declividade"
      : "Zona sem malha viária considerada pelo modelo";

  elements.zoneDetails.append(title, subtitle);

  if (properties.nivel_prioridade) {
    const badge = document.createElement("span");
    badge.className = "priority-badge";
    badge.textContent = `Prioridade ML: ${properties.nivel_prioridade}`;
    elements.zoneDetails.append(badge);
  }

  const details = document.createElement("div");
  details.className = "detail-grid";
  if (isNumber(properties.score_prioridade)) {
    appendDetailRow(details, "Score do modelo", `${displayNumber(properties.score_prioridade)} / 100`);
  }
  appendDetailRow(
    details,
    "Acidentes · gravidade",
    `${displayNumber(properties.qtd_acidentes_ciclistas, 0)} · ${displayNumber(properties.indice_gravidade_total, 0)}`,
  );
  appendDetailRow(
    details,
    "População · densidade",
    `${displayNumber(properties.populacao_total, 0)} hab · ${displayNumber(properties.densidade_hab_km2, 0)}/km²`,
  );
  appendDetailRow(
    details,
    "Ciclovias existentes",
    `${displayNumber(properties.km_ciclovias_existentes, 2)} km`,
  );
  appendDetailRow(
    details,
    "Distância até ciclovia",
    `${displayNumber(properties.distancia_ciclovia_km, 2)} km`,
  );
  appendDetailRow(details, "Declividade média", `${displayNumber(properties.declividade_media_pct, 2)}%`);
  appendDetailRow(
    details,
    "Paradas TP · polos",
    `${displayNumber(properties.qtd_paradas_terminais_tp, 0)} · ${displayNumber(properties.qtd_polos_geradores, 0)}`,
  );
  appendDetailRow(details, "Vulnerabilidade social", displayNumber(properties.indice_vulnerabilidade_social, 2));
  if (properties.principais_motivos) {
    appendDetailRow(details, "Motivos do modelo", properties.principais_motivos);
  }
  elements.zoneDetails.append(details);
}

function setSelectedFeature(feature) {
  if (currentLayer && selectedFeatureId) {
    const previousLayers = zoneLayersById.get(selectedFeatureId) || [];
    previousLayers.forEach((layer) => currentLayer.resetStyle(layer));
  }

  selectedFeatureId = feature.properties.id_zona;
  renderDetails(feature.properties);

  const layers = zoneLayersById.get(selectedFeatureId) || [];
  if (layers.length) {
    layers.forEach((layer) => {
      layer.setStyle(getSelectedZoneStyle(feature.properties));
      layer.bringToFront();
    });
    map.panTo(L.featureGroup(layers).getBounds().getCenter(), { animate: true });
  }

  document.querySelectorAll(".ranking-button").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.featureId === selectedFeatureId);
  });
}

function getZoneStyle(properties) {
  const isHill = Boolean(properties.inviavel_relevo);
  const isNoRoad = !properties.viavel_ml && !isHill;
  if (isHill || isNoRoad) {
    return {
      color: isHill ? "#475569" : "#94a3b8",
      weight: mapMode === "roads" ? 1.8 : 0.5,
      opacity: 0.8,
      fillColor: isHill ? "#64748b" : "#cbd5e1",
      fillOpacity: mapMode === "roads" ? 0 : 0.65,
    };
  }

  const color = getColor(properties[activeMetric.key], currentMinimum, currentMaximum);
  return {
    color: mapMode === "roads" ? color : "#1e293b",
    weight: mapMode === "roads" ? 2.6 : 0.55,
    opacity: mapMode === "roads" ? 0.98 : 0.65,
    fillColor: color,
    fillOpacity: mapMode === "roads" ? 0 : 0.8,
  };
}

function getSelectedZoneStyle(properties) {
  if (mapMode === "roads") {
    return { ...getZoneStyle(properties), weight: 4 };
  }
  return { ...getZoneStyle(properties), color: "#0f172a", weight: 2, opacity: 1 };
}

function getVisibleFeatures() {
  const selectedBairro = elements.bairroSelect.value;
  const selectedPriority = elements.prioritySelect.value;
  const selectedCluster = elements.clusterSelect.value;

  return allFeatures.filter(({ properties }) => {
    if (
      properties.cluster_id === null
      || properties.cluster_id === undefined
      || properties.cluster_id === ""
      || String(properties.cluster_id) === "-1"
    ) return false;
    if (selectedBairro !== "__ALL__" && properties.bairro_referencia !== selectedBairro) return false;
    if (selectedPriority !== "__ALL__" && properties.nivel_prioridade !== selectedPriority) return false;
    if (selectedCluster !== "__ALL__" && String(properties.cluster_id) !== selectedCluster) return false;
    if (elements.zeroCycleFilter.checked && numberOrZero(properties.km_ciclovias_existentes) > 0) return false;
    if (elements.hideRuralFilter.checked && properties.is_rural) return false;
    if (!elements.hillFilter.checked && properties.inviavel_relevo) return false;
    if (!elements.noRoadFilter.checked && !properties.viavel_ml && !properties.inviavel_relevo) return false;
    return true;
  });
}

function getColor(value, minimum, maximum) {
  if (!isNumber(value)) return "#d9e1dc";
  if (maximum <= minimum) return COLOR_SCALE_STOPS[0].color;
  const ratio = Math.max(0, Math.min(1, (value - minimum) / (maximum - minimum)));
  const stop = COLOR_SCALE_STOPS.find(({ maxRatio }) => ratio < maxRatio);
  return (stop || COLOR_SCALE_STOPS[COLOR_SCALE_STOPS.length - 1]).color;
}

function updateLegend(minimum, maximum) {
  elements.legendDescription.textContent = displayNumber(minimum);
  const suffix = activeMetric?.key === "score_prioridade" ? "" : "+";
  elements.legendMaximum.textContent = `${displayNumber(maximum)}${suffix}`;
}

function updateKpis(features) {
  const totals = features.reduce(
    (result, { properties }) => {
      result.viable += properties.viavel_ml ? 1 : 0;
      result.population += numberOrZero(properties.populacao_total);
      result.accidents += numberOrZero(properties.qtd_acidentes_ciclistas);
      return result;
    },
    { viable: 0, population: 0, accidents: 0 },
  );

  elements.kpiZones.textContent = formatInteger.format(features.length);
  elements.kpiViable.textContent = formatInteger.format(totals.viable);
  elements.kpiPopulation.textContent = formatInteger.format(Math.round(totals.population));
  elements.kpiAccidents.textContent = formatInteger.format(Math.round(totals.accidents));
}

function updateRanking(features) {
  const metric = activeMetric;
  const hasModelScore = metric.key === "score_prioridade";
  const rankedFeatures = features
    .filter(({ properties }) => properties.viavel_ml && isNumber(properties[metric.key]))
    .sort((left, right) => right.properties[metric.key] - left.properties[metric.key])
    .slice(0, 20);

  elements.rankingCaption.textContent = hasModelScore ? "maior score ML" : `maior ${metric.label.toLocaleLowerCase("pt-BR")}`;
  elements.rankingList.replaceChildren();

  if (!rankedFeatures.length) {
    const empty = document.createElement("li");
    empty.className = "ranking-empty";
    empty.textContent = "Nenhuma zona elegível com valor para esta métrica na seleção atual.";
    elements.rankingList.append(empty);
    return;
  }

  rankedFeatures.forEach((feature, index) => {
    const properties = feature.properties;
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.className = "ranking-button";
    button.type = "button";
    button.dataset.featureId = properties.id_zona;

    const position = document.createElement("span");
    position.className = "ranking-position";
    position.textContent = String(index + 1).padStart(2, "0");

    const zone = document.createElement("span");
    zone.className = "ranking-zone";
    zone.textContent = `${properties.id_zona} · ${properties.bairro_referencia}`;

    const value = document.createElement("span");
    value.className = "ranking-value";
    value.textContent = displayNumber(properties[metric.key]);

    button.append(position, zone, value);
    button.addEventListener("click", () => {
      setSelectedFeature(feature);
      if (window.innerWidth <= 768) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
    item.append(button);
    elements.rankingList.append(item);
  });

  if (selectedFeatureId) {
    const selectedButton = elements.rankingList.querySelector(
      `[data-feature-id="${CSS.escape(selectedFeatureId)}"]`,
    );
    selectedButton?.classList.add("is-selected");
  }
}

function updateMap(fitToBounds = false) {
  const features = getVisibleFeatures();
  const viableValues = features
    .filter(({ properties }) => properties.viavel_ml && isNumber(properties[activeMetric.key]))
    .map(({ properties }) => properties[activeMetric.key])
    .sort((a, b) => a - b);
  const isFixedPriorityScore = activeMetric.key === "score_prioridade";
  const minimum = isFixedPriorityScore ? 0 : (viableValues[0] ?? 0);
  const maximum = isFixedPriorityScore
    ? 100
    : (viableValues[Math.min(viableValues.length - 1, Math.floor(viableValues.length * 0.98))] ?? 1);
  currentMinimum = minimum;
  currentMaximum = maximum;

  updateLegend(minimum, maximum);
  updateKpis(features);
  updateRanking(features);

  window.clearTimeout(hoverClearTimeout);
  clearRaisedFeatures();
  if (currentLayer) map.removeLayer(currentLayer);
  if (hoverTargetLayer) map.removeLayer(hoverTargetLayer);
  if (cyclewaysLayer) map.removeLayer(cyclewaysLayer);
  zoneLayersById = new Map();
  visibleFeaturesById = new Map(
    features.map((feature) => [feature.properties.id_zona, feature]),
  );
  const visibleRoads = allRoadFeatures.filter((road) =>
    visibleFeaturesById.has(road.properties.id_zona),
  );
  visibleRoadFeaturesByZoneId = new Map();
  visibleRoads.forEach((road) => {
    const zoneId = road.properties.id_zona;
    const zoneRoads = visibleRoadFeaturesByZoneId.get(zoneId) || [];
    zoneRoads.push(road);
    visibleRoadFeaturesByZoneId.set(zoneId, zoneRoads);
  });
  const displayedFeatures = mapMode === "roads" ? visibleRoads : features;

  currentLayer = L.geoJSON(
    { type: "FeatureCollection", features: displayedFeatures },
    {
      renderer: mapMode === "roads" ? L.canvas({ padding: 0.5 }) : L.svg(),
      style: ({ properties }) => {
        const zone = visibleFeaturesById.get(properties.id_zona);
        const zoneProperties = mapMode === "roads" ? zone?.properties : properties;
        return zoneProperties
          ? getZoneStyle(zoneProperties)
          : { color: "#899990", weight: 1.8, opacity: 0.8 };
      },
      onEachFeature: (feature, layer) => {
        const zone = visibleFeaturesById.get(feature.properties.id_zona);
        if (!zone) return;
        const zoneId = zone.properties.id_zona;
        const zoneLayers = zoneLayersById.get(zoneId) || [];
        zoneLayers.push(layer);
        zoneLayersById.set(zoneId, zoneLayers);
        if (mapMode === "hexagons") {
          layer.on("click", () => setSelectedFeature(zone));
          layer.on("mouseover", () => handleFeatureMouseOver(zone));
          layer.on("mouseout", scheduleClearRaisedFeatures);
        }
      },
    },
  ).addTo(map);

  if (elements.showExistingCycleways.checked) {
    cyclewaysLayer = L.geoJSON(
      { type: "FeatureCollection", features: allCyclewayFeatures },
      {
        pane: "existingCycleways",
        interactive: false,
        style: { color: "#087f5b", weight: 3, opacity: 1, lineCap: "round" },
      },
    ).addTo(map);
  } else {
    cyclewaysLayer = undefined;
  }

  if (mapMode === "roads") {
    hoverTargetLayer = L.geoJSON(
      { type: "FeatureCollection", features },
      {
        renderer: L.canvas({ padding: 0.5 }),
        style: {
          color: "#000",
          opacity: 0,
          weight: 0,
          fillColor: "#000",
          fillOpacity: 0.001,
        },
        onEachFeature: (feature, layer) => {
          layer.on("click", () => setSelectedFeature(feature));
          layer.on("mouseover", () => handleFeatureMouseOver(feature));
          layer.on("mouseout", scheduleClearRaisedFeatures);
        },
      },
    ).addTo(map);
  } else {
    hoverTargetLayer = undefined;
  }

  if (selectedFeatureId && !visibleFeaturesById.has(selectedFeatureId)) {
    selectedFeatureId = undefined;
    elements.zoneDetails.className = "empty-detail";
    elements.zoneDetails.textContent = "Selecione um hexágono no mapa ou na lista para ver seus indicadores.";
  } else if (selectedFeatureId) {
    const selectedLayers = zoneLayersById.get(selectedFeatureId) || [];
    selectedLayers.forEach((layer) =>
      layer.setStyle(getSelectedZoneStyle(layer.feature.properties)),
    );
  }

  if (fitToBounds && displayedFeatures.length) {
    map.fitBounds(currentLayer.getBounds(), { padding: [24, 24] });
  }

  elements.mapModeToggle.textContent = mapMode === "roads"
    ? COPY.mapModeHexagons
    : COPY.mapModeRoads;
  elements.mapModeToggle.setAttribute("aria-pressed", String(mapMode === "hexagons"));
  elements.mapModeToggle.setAttribute(
    "aria-label",
    mapMode === "roads" ? COPY.mapModeHexagonsAria : COPY.mapModeRoadsAria,
  );
  elements.metricLabel.textContent = mapMode === "roads"
    ? COPY.colorRoads
    : COPY.colorHexagons;
  elements.mapAttribution.textContent = mapMode === "roads"
    ? COPY.roadsAttribution
    : COPY.hexagonsAttribution;
  if (elements.showExistingCycleways.checked) {
    elements.mapAttribution.textContent += ` · ${COPY.existingCyclewaysAttribution}`;
  }
}

function populateFilters(features) {
  const neighborhoods = [...new Set(features.map(({ properties }) => properties.bairro_referencia))]
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right, "pt-BR"));
  neighborhoods.forEach((neighborhood) => {
    const option = document.createElement("option");
    option.value = neighborhood;
    option.textContent = neighborhood;
    elements.bairroSelect.append(option);
  });

  const priorities = [...new Set(
    features.map(({ properties }) => properties.nivel_prioridade).filter(Boolean),
  )].sort((left, right) => left.localeCompare(right, "pt-BR"));
  if (priorities.length) {
    priorities.forEach((priority) => {
      const option = document.createElement("option");
      option.value = priority;
      option.textContent = priority;
      elements.prioritySelect.append(option);
    });
    elements.priorityFilter.classList.remove("hidden");
  }

  const clusters = new Map();
  features.forEach(({ properties }) => {
    if (
      properties.cluster_id === null
      || properties.cluster_id === undefined
      || properties.cluster_id === ""
      || String(properties.cluster_id) === "-1"
    ) return;
    const id = String(properties.cluster_id);
    if (!clusters.has(id)) clusters.set(id, properties.perfil_zona || "");
  });
  elements.clusterFilter.classList.toggle("hidden", clusters.size === 0);
  [...clusters.entries()]
    .sort(([left], [right]) => {
      const leftId = Number(left);
      const rightId = Number(right);
      if (Number.isFinite(leftId) && Number.isFinite(rightId)) return leftId - rightId;
      return left.localeCompare(right, "pt-BR");
    })
    .forEach(([id, profile]) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = COPY.clusterOption.replace("{id}", id).replace("{profile}", profile ? ` · ${profile}` : "");
      elements.clusterSelect.append(option);
    });

  const availableMetrics = METRIC_CATALOG.filter(([key]) =>
    features.some(({ properties }) => isNumber(properties[key])),
  );
  if (!availableMetrics.length) {
    throw new Error("O GeoJSON não contém nenhuma métrica numérica reconhecida pelo aplicativo.");
  }
  availableMetrics.forEach(([key, label, unit]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = label;
    elements.metricSelect.append(option);
  });

  const defaultKey = availableMetrics.some(([key]) => key === "score_prioridade")
    ? "score_prioridade"
    : "indice_gravidade_total";
  activeMetric = availableMetrics.find(([key]) => key === defaultKey)
    ? { key: defaultKey, label: availableMetrics.find(([key]) => key === defaultKey)[1], unit: availableMetrics.find(([key]) => key === defaultKey)[2] }
    : { key: availableMetrics[0][0], label: availableMetrics[0][1], unit: availableMetrics[0][2] };
  elements.metricSelect.value = activeMetric.key;
}

async function loadGeoJSON() {
  for (const source of DATA_SOURCES) {
    const response = await fetch(source);
    if (response.status === 404) continue;
    if (!response.ok) {
      throw new Error(`O servidor respondeu ${response.status} ao abrir ${source}.`);
    }

    const payload = await response.json();
    if (payload.type !== "FeatureCollection" || !Array.isArray(payload.features)) {
      throw new Error(`O arquivo ${source} não é uma FeatureCollection GeoJSON válida.`);
    }
    if (!payload.features.length) {
      throw new Error(`O arquivo ${source} não contém hexágonos.`);
    }
    return { payload, source };
  }

  throw new Error(`Nenhum GeoJSON foi encontrado. Arquivos verificados: ${DATA_SOURCES.join(", ")}.`);
}

async function loadRoadsGeoJSON() {
  const response = await fetch(ROADS_SOURCE);
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? `Arquivo de ruas não encontrado: ${ROADS_SOURCE}. Gere-o com 'python -m src.pipeline.export_web_roads'.`
        : `O servidor respondeu ${response.status} ao abrir ${ROADS_SOURCE}.`,
    );
  }

  const payload = await response.json();
  if (
    payload.type !== "FeatureCollection"
    || !Array.isArray(payload.features)
    || !payload.features.length
  ) {
    throw new Error(`O arquivo ${ROADS_SOURCE} não contém uma FeatureCollection GeoJSON válida.`);
  }
  return payload.features;
}

async function loadCyclewaysGeoJSON() {
  const response = await fetch(CYCLEWAYS_SOURCE);
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? `Arquivo de ciclovias existentes não encontrado: ${CYCLEWAYS_SOURCE}.`
        : `O servidor respondeu ${response.status} ao abrir ${CYCLEWAYS_SOURCE}.`,
    );
  }

  const payload = await response.json();
  if (
    payload.type !== "FeatureCollection"
    || !Array.isArray(payload.features)
    || !payload.features.length
    || payload.features.some(({ geometry }) => geometry?.type !== "LineString")
  ) {
    throw new Error(`O arquivo ${CYCLEWAYS_SOURCE} não contém uma FeatureCollection válida de trechos LineString.`);
  }
  return payload.features;
}

function showLoadError(error) {
  elements.dataStatus.textContent = COPY.loadFailed;
  elements.loadErrorMessage.textContent = error.message;
  elements.loadError.classList.remove("hidden");
}

function resetFilters() {
  elements.metricSelect.value = activeMetric.key;
  elements.bairroSelect.value = "__ALL__";
  elements.prioritySelect.value = "__ALL__";
  elements.clusterSelect.value = "__ALL__";
  elements.showExistingCycleways.checked = true;
  elements.zeroCycleFilter.checked = false;
  elements.hideRuralFilter.checked = false;
  elements.hillFilter.checked = true;
  elements.noRoadFilter.checked = true;
  updateMap(true);
}

async function startApp() {
  try {
    const [{ payload, source }, roads, cycleways] = await Promise.all([
      loadGeoJSON(),
      loadRoadsGeoJSON(),
      loadCyclewaysGeoJSON(),
    ]);
    allFeatures = payload.features;
    allRoadFeatures = roads;
    allCyclewayFeatures = cycleways;
    populateFilters(allFeatures);

    const cityBounds = L.geoJSON({
      type: "FeatureCollection",
      features: allFeatures,
    }).getBounds();
    const navigationBounds = cityBounds.pad(0.08);

    map = L.map("map", {
      preferCanvas: true,
      zoomControl: true,
      maxBounds: navigationBounds,
      maxBoundsViscosity: 1,
    });
    map.createPane("existingCycleways");
    map.getPane("existingCycleways").style.zIndex = "450";
    map.getPane("existingCycleways").style.pointerEvents = "none";
    const baseMapLayers = Object.fromEntries(
      Object.entries(BASE_MAPS).map(([name, source]) => [
        name,
        L.tileLayer(source.url, { maxZoom: 19, attribution: source.attribution }),
      ]),
    );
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
    const getBoundsPadding = () => (window.innerWidth <= 768 ? [14, 14] : [28, 28]);
    const syncMapBounds = (refit = false) => {
      const [px, py] = getBoundsPadding();
      map.invalidateSize(false);
      const minimumZoom = map.getBoundsZoom(cityBounds, false, L.point(px * 2, py * 2));
      map.setMinZoom(minimumZoom);
      if (refit) {
        map.fitBounds(cityBounds, { padding: [px, py], animate: false });
      } else if (map.getZoom() < minimumZoom) {
        map.setZoom(minimumZoom, { animate: false });
      }
    };
    syncMapBounds(true);
    map.on("resize", () => syncMapBounds(false));
    window.addEventListener("orientationchange", () => window.setTimeout(() => syncMapBounds(true), 200));
    window.addEventListener("ciclovias:splash-ended", () => syncMapBounds(true));

    const isFinalModel = source.includes("mapa_prioridade_poa.geojson");
    elements.dataStatus.textContent = isFinalModel
      ? COPY.loadedPriority
      : COPY.loadedGold;
    elements.dataStatus.classList.add("is-ready");

    elements.metricSelect.addEventListener("change", () => {
      const selected = METRIC_CATALOG.find(([key]) => key === elements.metricSelect.value);
      if (!selected) return;
      activeMetric = { key: selected[0], label: selected[1], unit: selected[2] };
      updateMap(false);
    });
    elements.bairroSelect.addEventListener("change", () => updateMap(true));
    elements.prioritySelect.addEventListener("change", () => updateMap(true));
    elements.clusterSelect.addEventListener("change", () => updateMap(true));
    elements.showExistingCycleways.addEventListener("change", () => updateMap(false));
    elements.zeroCycleFilter.addEventListener("change", () => updateMap(false));
    elements.hideRuralFilter.addEventListener("change", () => updateMap(false));
    elements.hillFilter.addEventListener("change", () => updateMap(false));
    elements.noRoadFilter.addEventListener("change", () => updateMap(false));
    elements.resetFilters.addEventListener("click", resetFilters);
    elements.mapModeToggle.addEventListener("click", () => {
      mapMode = mapMode === "roads" ? "hexagons" : "roads";
      updateMap(false);
    });

    updateMap(true);
  } catch (error) {
    showLoadError(error instanceof Error ? error : new Error(String(error)));
  }
}

startApp();

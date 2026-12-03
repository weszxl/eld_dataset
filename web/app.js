const DATA_SOURCES = [
  "./public/data/mapa_prioridade_poa.geojson",
  "./public/data/tabela_mestra_zonas_poa.geojson",
];

const METRIC_CATALOG = [
  ["score_prioridade", "Prioridade calculada pelo ML (0–100)", "pontos"],
  ["indice_gravidade_total", "Gravidade de acidentes", "pontos"],
  ["qtd_acidentes_ciclistas", "Acidentes com ciclistas", "acidentes"],
  ["velocidade_media_vias_kmh", "Velocidade média das vias", "km/h"],
  ["densidade_cruzamentos_km2", "Cruzamentos por km²", "/km²"],
  ["score_fluxo_motorizado", "Fluxo motorizado", "pontos"],
  ["indice_vulnerabilidade_social", "Vulnerabilidade social", "índice"],
  ["populacao_total", "População estimada", "hab"],
  ["densidade_hab_km2", "Densidade populacional", "hab/km²"],
  ["renda_mediana_resp", "Renda mediana", "R$"],
  ["pct_area_fcu", "Área em FCU", "%"],
  ["pct_idosos", "População com 60 anos ou mais", "%"],
  ["qtd_paradas_terminais_tp", "Paradas e terminais de transporte", "paradas"],
  ["qtd_polos_geradores", "Polos geradores", "polos"],
  ["comercios_por_km2_bairro", "Comércios por km²", "/km²"],
  ["km_ciclovias_existentes", "Ciclovias existentes", "km"],
  ["distancia_ciclovia_km", "Distância até ciclovia", "km"],
  ["declividade_media_pct", "Declividade média", "%"],
  ["pct_area_verde", "Área verde", "%"],
];

const COLOR_STEPS = [
  "#fff5b8",
  "#fee79c",
  "#fdd17b",
  "#f9b564",
  "#f29653",
  "#e87546",
  "#dc5740",
  "#cb3b36",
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
  zeroCycleFilter: document.getElementById("zeroCycleFilter"),
  hideRuralFilter: document.getElementById("hideRuralFilter"),
  hillFilter: document.getElementById("hillFilter"),
  noRoadFilter: document.getElementById("noRoadFilter"),
  resetFilters: document.getElementById("resetFilters"),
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
let currentLayer;
let selectedFeatureId;
let layerByFeatureId = new Map();
let activeMetric;
let raisedFeatureIds = new Set();
let hoverClearTimeout;
let activeHoverTooltip;
let lastHoverPointer;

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
      if (id === feature.properties.id_zona || !layerByFeatureId.has(id)) return false;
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
    const element = layerByFeatureId.get(id)?.getElement();
    element?.classList.remove("hex-raised-center", "hex-raised-neighbor");
  });
  raisedFeatureIds.clear();
  if (activeHoverTooltip) {
    map.removeLayer(activeHoverTooltip);
    activeHoverTooltip = undefined;
  }
}

function raiseHoveredFeatures(feature) {
  window.clearTimeout(hoverClearTimeout);
  clearRaisedFeatures();

  const neighbors = getNeighborFeatures(feature);
  neighbors.forEach((neighbor) => {
    const id = neighbor.properties.id_zona;
    const element = layerByFeatureId.get(id)?.getElement();
    if (!element) return;
    element.classList.add("hex-raised-neighbor");
    raisedFeatureIds.add(id);
  });

  const centerId = feature.properties.id_zona;
  const centerElement = layerByFeatureId.get(centerId)?.getElement();
  if (centerElement) {
    centerElement.classList.add("hex-raised-center");
    raisedFeatureIds.add(centerId);
    layerByFeatureId.get(centerId)?.bringToFront();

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
}

function scheduleClearRaisedFeatures() {
  window.clearTimeout(hoverClearTimeout);
  hoverClearTimeout = window.setTimeout(clearRaisedFeatures, 80);
}

function handleFeatureMouseOver(feature, event) {
  window.clearTimeout(hoverClearTimeout);
  const { clientX, clientY } = event.originalEvent || {};
  if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
    const pointer = `${clientX}:${clientY}`;
    if (pointer === lastHoverPointer) return;
    lastHoverPointer = pointer;
  } else if (raisedFeatureIds.has(feature.properties.id_zona)) {
    return;
  }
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
    const previousLayer = layerByFeatureId.get(selectedFeatureId);
    if (previousLayer) currentLayer.resetStyle(previousLayer);
  }

  selectedFeatureId = feature.properties.id_zona;
  renderDetails(feature.properties);

  const layer = layerByFeatureId.get(selectedFeatureId);
  if (layer) {
    layer.setStyle({ color: "#173d30", weight: 2, fillOpacity: 0.9 });
    layer.bringToFront();
    map.panTo(layer.getBounds().getCenter(), { animate: true });
  }

  document.querySelectorAll(".ranking-button").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.featureId === selectedFeatureId);
  });
}

function getVisibleFeatures() {
  const selectedBairro = elements.bairroSelect.value;
  const selectedPriority = elements.prioritySelect.value;

  return allFeatures.filter(({ properties }) => {
    if (selectedBairro !== "__ALL__" && properties.bairro_referencia !== selectedBairro) return false;
    if (selectedPriority !== "__ALL__" && properties.nivel_prioridade !== selectedPriority) return false;
    if (elements.zeroCycleFilter.checked && numberOrZero(properties.km_ciclovias_existentes) > 0) return false;
    if (elements.hideRuralFilter.checked && properties.is_rural) return false;
    if (!elements.hillFilter.checked && properties.inviavel_relevo) return false;
    if (!elements.noRoadFilter.checked && !properties.viavel_ml && !properties.inviavel_relevo) return false;
    return true;
  });
}

function getColor(value, minimum, maximum) {
  if (!isNumber(value)) return "#d9e1dc";
  if (maximum <= minimum) return COLOR_STEPS[0];
  const ratio = Math.max(0, Math.min(1, (value - minimum) / (maximum - minimum)));
  const index = Math.min(COLOR_STEPS.length - 1, Math.floor(ratio * COLOR_STEPS.length));
  return COLOR_STEPS[index];
}

function updateLegend(minimum, maximum) {
  elements.legendDescription.textContent = displayNumber(minimum);
  elements.legendMaximum.textContent = `${displayNumber(maximum)}+`;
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
    button.addEventListener("click", () => setSelectedFeature(feature));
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
  const minimum = viableValues[0] ?? 0;
  const maximum = viableValues[Math.min(viableValues.length - 1, Math.floor(viableValues.length * 0.98))] ?? 1;

  updateLegend(minimum, maximum);
  updateKpis(features);
  updateRanking(features);

  window.clearTimeout(hoverClearTimeout);
  clearRaisedFeatures();
  lastHoverPointer = undefined;
  if (currentLayer) map.removeLayer(currentLayer);
  layerByFeatureId = new Map();

  currentLayer = L.geoJSON(
    { type: "FeatureCollection", features },
    {
      style: ({ properties }) => {
        const isHill = Boolean(properties.inviavel_relevo);
        const isNoRoad = !properties.viavel_ml && !isHill;
        if (isHill || isNoRoad) {
          return {
            color: isHill ? "#46584f" : "#899990",
            weight: 0.5,
            fillColor: isHill ? "#596b62" : "#b8c5bd",
            fillOpacity: 0.75,
          };
        }
        return {
          color: "#53685d",
          weight: 0.45,
          fillColor: getColor(properties[activeMetric.key], minimum, maximum),
          fillOpacity: 0.78,
        };
      },
      onEachFeature: (feature, layer) => {
        const properties = feature.properties;
        layer.on("click", () => setSelectedFeature(feature));
        layer.on("mouseover", (event) => handleFeatureMouseOver(feature, event));
        layer.on("mouseout", scheduleClearRaisedFeatures);
        if (properties.id_zona) layerByFeatureId.set(properties.id_zona, layer);
      },
    },
  ).addTo(map);

  if (selectedFeatureId && !layerByFeatureId.has(selectedFeatureId)) {
    selectedFeatureId = undefined;
    elements.zoneDetails.className = "empty-detail";
    elements.zoneDetails.textContent = "Selecione um hexágono no mapa ou na lista para ver seus indicadores.";
  } else if (selectedFeatureId) {
    const selectedLayer = layerByFeatureId.get(selectedFeatureId);
    selectedLayer?.setStyle({ color: "#173d30", weight: 2, fillOpacity: 0.9 });
  }

  if (fitToBounds && features.length) {
    map.fitBounds(currentLayer.getBounds(), { padding: [24, 24] });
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

function showLoadError(error) {
  elements.dataStatus.textContent = "Falha ao carregar os dados";
  elements.loadErrorMessage.textContent = error.message;
  elements.loadError.classList.remove("hidden");
}

function resetFilters() {
  elements.metricSelect.value = activeMetric.key;
  elements.bairroSelect.value = "__ALL__";
  elements.prioritySelect.value = "__ALL__";
  elements.zeroCycleFilter.checked = false;
  elements.hideRuralFilter.checked = false;
  elements.hillFilter.checked = true;
  elements.noRoadFilter.checked = true;
  updateMap(true);
}

async function startApp() {
  try {
    const { payload, source } = await loadGeoJSON();
    allFeatures = payload.features;
    populateFilters(allFeatures);

    const cityBounds = L.geoJSON({
      type: "FeatureCollection",
      features: allFeatures,
    }).getBounds();
    const navigationBounds = cityBounds.pad(0.08);

    map = L.map("map", {
      preferCanvas: false,
      zoomControl: true,
      maxBounds: navigationBounds,
      maxBoundsViscosity: 1,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    map.fitBounds(cityBounds, { padding: [28, 28] });
    map.setMinZoom(map.getBoundsZoom(cityBounds, false, L.point(28, 28)));
    map.on("resize", () => {
      const minimumZoom = map.getBoundsZoom(cityBounds, false, L.point(28, 28));
      map.setMinZoom(minimumZoom);
      if (map.getZoom() < minimumZoom) map.setZoom(minimumZoom);
    });

    const isFinalModel = source.includes("mapa_prioridade_poa.geojson");
    elements.dataStatus.textContent = isFinalModel
      ? "Modelo de prioridade carregado"
      : "Dataset Gold carregado · sem score final do ML";
    elements.dataStatus.classList.add("is-ready");

    elements.metricSelect.addEventListener("change", () => {
      const selected = METRIC_CATALOG.find(([key]) => key === elements.metricSelect.value);
      if (!selected) return;
      activeMetric = { key: selected[0], label: selected[1], unit: selected[2] };
      updateMap(false);
    });
    elements.bairroSelect.addEventListener("change", () => updateMap(true));
    elements.prioritySelect.addEventListener("change", () => updateMap(true));
    elements.zeroCycleFilter.addEventListener("change", () => updateMap(false));
    elements.hideRuralFilter.addEventListener("change", () => updateMap(false));
    elements.hillFilter.addEventListener("change", () => updateMap(false));
    elements.noRoadFilter.addEventListener("change", () => updateMap(false));
    elements.resetFilters.addEventListener("click", resetFilters);

    updateMap(true);
  } catch (error) {
    showLoadError(error instanceof Error ? error : new Error(String(error)));
  }
}

startApp();

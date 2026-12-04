const DATA_SOURCES = [
  "./public/data/tabela_mestra_zonas_poa.geojson",
  "./public/data/mapa_prioridade_poa.geojson",
];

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

const PALETTE = [
  "#16765a", "#d18b2d", "#527ca2", "#bd5b50", "#8d6aab", "#298d91",
];

const MOCK_REGIONS = [
  { name: "Eixo Central", zones: 498, score: 86, highlight: "Segurança viária" },
  { name: "Conexões Leste", zones: 623, score: 79, highlight: "Acesso ao transporte" },
  { name: "Corredor Norte", zones: 542, score: 74, highlight: "Fluxo de ciclistas" },
  { name: "Arco Sul", zones: 401, score: 68, highlight: "Conectividade cicloviária" },
  { name: "Centralidades", zones: 585, score: 61, highlight: "Acesso a serviços" },
  { name: "Eixo de expansão", zones: 517, score: 55, highlight: "Potencial de conexão" },
];

const elements = {
  status: document.getElementById("regionDataStatus"),
  regionList: document.getElementById("regionList"),
  summaryCaption: document.getElementById("regionSummaryCaption"),
  legend: document.getElementById("regionLegend"),
  method: document.getElementById("regionMethod"),
  baseMapToggle: document.getElementById("regionBaseMapToggle"),
  error: document.getElementById("regionLoadError"),
  errorMessage: document.getElementById("regionLoadErrorMessage"),
};

function formatNumber(value) {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(value);
}

function renderMockRanking() {
  elements.regionList.replaceChildren();
  MOCK_REGIONS.forEach((region, index) => {
    const item = document.createElement("li");
    const card = document.createElement("div");
    card.className = "region-item region-item-static";

    const rank = document.createElement("span");
    rank.className = "region-rank-badge";
    rank.textContent = `#${index + 1}`;

    const swatch = document.createElement("span");
    swatch.className = "region-swatch";
    swatch.style.backgroundColor = PALETTE[index];

    const text = document.createElement("span");
    text.className = "region-item-text";
    const title = document.createElement("strong");
    title.textContent = region.name;
    const detail = document.createElement("small");
    detail.textContent = `${formatNumber(region.zones)} zonas · exemplo fictício`;
    const highlight = document.createElement("small");
    highlight.textContent = `Indicador em destaque: ${region.highlight}`;
    const track = document.createElement("span");
    track.className = "region-score-track";
    const fill = document.createElement("i");
    fill.style.width = `${region.score}%`;
    fill.style.backgroundColor = PALETTE[index];
    track.append(fill);
    text.append(title, detail, highlight, track);

    const score = document.createElement("span");
    score.className = "region-item-score";
    score.textContent = `${region.score}/100`;

    card.append(rank, swatch, text, score);
    item.append(card);
    elements.regionList.append(item);
  });

  elements.summaryCaption.textContent = `${MOCK_REGIONS.length} exemplos`;
  elements.legend.replaceChildren();
  MOCK_REGIONS.forEach((region, index) => {
    const marker = document.createElement("span");
    marker.className = "region-legend-item";
    const dot = document.createElement("i");
    dot.style.backgroundColor = PALETTE[index];
    marker.append(dot, document.createTextNode(`R${index + 1}`));
    elements.legend.append(marker);
  });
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

function initializeMap(features) {
  const cityBounds = L.geoJSON({
    type: "FeatureCollection",
    features,
  }).getBounds();
  const navigationBounds = cityBounds.pad(0.08);
  const map = L.map("regionMap", {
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
  elements.baseMapToggle.addEventListener("click", () => {
    map.removeLayer(baseMapLayers[activeBaseMap]);
    activeBaseMap = activeBaseMap === "satellite" ? "streets" : "satellite";
    baseMapLayers[activeBaseMap].addTo(map);
    elements.baseMapToggle.textContent =
      activeBaseMap === "satellite" ? "Ver mapa de ruas" : "Ver satélite";
    elements.baseMapToggle.setAttribute("aria-pressed", String(activeBaseMap === "satellite"));
    elements.baseMapToggle.setAttribute(
      "aria-label",
      activeBaseMap === "satellite" ? "Alternar para o mapa de ruas" : "Alternar para o mapa de satélite",
    );
  });
  const zoneLayer = L.geoJSON(
    { type: "FeatureCollection", features },
    {
      style: {
        color: "#819188",
        weight: 0.45,
        fillColor: "#cbd4ce",
        fillOpacity: 0.42,
      },
    },
  ).addTo(map);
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

function startApp() {
  renderMockRanking();
  elements.status.querySelector("span:last-child").textContent =
    "Demonstração com dados fictícios · aguardando dados da ML";
  elements.status.classList.add("is-ready", "is-demo");

  loadMapGeoJSON()
    .then(({ features }) => initializeMap(features))
    .catch((error) => showLoadError(error instanceof Error ? error : new Error(String(error))));
}

startApp();

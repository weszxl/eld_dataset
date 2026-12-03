const METRICS = [
  ["score_prioridade", "Prioridade calculada pelo ML", "pontos"],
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

const X_AXIS_CANDIDATES = [
  "qtd_acidentes_ciclistas",
  "populacao_total",
  "densidade_hab_km2",
  "indice_vulnerabilidade_social",
  "declividade_media_pct",
  "renda_mediana_resp",
  "qtd_paradas_terminais_tp",
];
const MOCK_NEIGHBORHOODS = [
  "Centro Histórico",
  "Cidade Baixa",
  "Bom Fim",
  "Menino Deus",
  "Azenha",
  "Petrópolis",
  "Partenon",
  "Santana",
  "Floresta",
  "Navegantes",
  "Sarandi",
  "Restinga",
];
const SVG_NS = "http://www.w3.org/2000/svg";
const formatNumber = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const formatInteger = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const elements = {
  status: document.getElementById("chartDataStatus"),
  metric: document.getElementById("chartMetric"),
  neighborhood: document.getElementById("chartNeighborhood"),
  xAxis: document.getElementById("chartXAxis"),
  viableOnly: document.getElementById("chartViableOnly"),
  reset: document.getElementById("resetChartFilters"),
  zones: document.getElementById("chartKpiZones"),
  accidents: document.getElementById("chartKpiAccidents"),
  population: document.getElementById("chartKpiPopulation"),
  neighborhoods: document.getElementById("chartKpiNeighborhoods"),
  comparisonTitle: document.getElementById("comparisonTitle"),
  comparisonCaption: document.getElementById("comparisonCaption"),
  comparison: document.getElementById("comparisonChart"),
  distribution: document.getElementById("distributionChart"),
  distributionCaption: document.getElementById("distributionCaption"),
  scatterTitle: document.getElementById("scatterTitle"),
  scatter: document.getElementById("scatterChart"),
  scatterCaption: document.getElementById("scatterCaption"),
};

let allFeatures = [];
let availableMetrics = [];
let activeMetric;
let activeXAxis;

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function numberOrZero(value) {
  return isNumber(value) ? value : 0;
}

function createMockFeatures() {
  return MOCK_NEIGHBORHOODS.flatMap((neighborhood, neighborhoodIndex) =>
    Array.from({ length: 12 }, (_, zoneIndex) => {
      const base = neighborhoodIndex * 12 + zoneIndex + 1;
      const accidents = (neighborhoodIndex * 7 + zoneIndex * 3) % 26;
      const population = 450 + (neighborhoodIndex * 613 + zoneIndex * 149) % 6400;
      const properties = {
        id_zona: `DEMO_${String(base).padStart(3, "0")}`,
        bairro_referencia: neighborhood,
        viavel_ml: (neighborhoodIndex + zoneIndex) % 5 !== 0,
        score_prioridade: (neighborhoodIndex * 13 + zoneIndex * 7) % 101,
        indice_gravidade_total: accidents * (1.1 + ((neighborhoodIndex + zoneIndex) % 4) * 0.3),
        qtd_acidentes_ciclistas: accidents,
        velocidade_media_vias_kmh: 22 + (neighborhoodIndex * 3 + zoneIndex * 5) % 42,
        densidade_cruzamentos_km2: 8 + (neighborhoodIndex * 5 + zoneIndex * 2) % 38,
        score_fluxo_motorizado: 10 + (neighborhoodIndex * 11 + zoneIndex * 4) % 85,
        indice_vulnerabilidade_social: ((neighborhoodIndex * 17 + zoneIndex * 9) % 100) / 100,
        populacao_total: population,
        densidade_hab_km2: 1200 + (neighborhoodIndex * 743 + zoneIndex * 311) % 12500,
        renda_mediana_resp: 1200 + (neighborhoodIndex * 487 + zoneIndex * 263) % 6200,
        pct_area_fcu: (neighborhoodIndex * 7 + zoneIndex * 3) % 76,
        pct_idosos: 4 + (neighborhoodIndex * 2 + zoneIndex) % 29,
        qtd_paradas_terminais_tp: (neighborhoodIndex * 3 + zoneIndex * 2) % 34,
        qtd_polos_geradores: (neighborhoodIndex + zoneIndex * 3) % 22,
        comercios_por_km2_bairro: 15 + (neighborhoodIndex * 19 + zoneIndex * 7) % 180,
        km_ciclovias_existentes: ((neighborhoodIndex * 2 + zoneIndex * 3) % 46) / 10,
        distancia_ciclovia_km: ((neighborhoodIndex * 11 + zoneIndex * 7) % 95) / 10,
        declividade_media_pct: (neighborhoodIndex * 3 + zoneIndex * 2) % 24,
        pct_area_verde: (neighborhoodIndex * 13 + zoneIndex * 5) % 78,
      };
      return { type: "Feature", properties, geometry: null };
    }),
  );
}

function metricDetails(key) {
  return METRICS.find(([metricKey]) => metricKey === key);
}

function formatValue(value, digits = 1) {
  if (!isNumber(value)) return "Sem dado";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits }).format(value);
}

function appendSvg(parent, tag, attributes = {}, text) {
  const element = document.createElementNS(SVG_NS, tag);
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function createSvg(container, width, height, label) {
  container.replaceChildren();
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  container.append(svg);
  return svg;
}

function addEmptyState(container, message) {
  container.replaceChildren();
  const empty = document.createElement("p");
  empty.className = "chart-empty";
  empty.textContent = message;
  container.append(empty);
}

function getFilteredFeatures() {
  const selectedNeighborhood = elements.neighborhood.value;
  return allFeatures.filter(({ properties }) => {
    if (selectedNeighborhood !== "__ALL__" && properties.bairro_referencia !== selectedNeighborhood) {
      return false;
    }
    return !elements.viableOnly.checked || Boolean(properties.viavel_ml);
  });
}

function updateKpis(features) {
  const totals = features.reduce(
    (result, { properties }) => {
      result.accidents += numberOrZero(properties.qtd_acidentes_ciclistas);
      result.population += numberOrZero(properties.populacao_total);
      if (properties.bairro_referencia) result.neighborhoods.add(properties.bairro_referencia);
      return result;
    },
    { accidents: 0, population: 0, neighborhoods: new Set() },
  );
  elements.zones.textContent = formatInteger.format(features.length);
  elements.accidents.textContent = formatInteger.format(totals.accidents);
  elements.population.textContent = formatInteger.format(Math.round(totals.population));
  elements.neighborhoods.textContent = formatInteger.format(totals.neighborhoods.size);
}

function renderComparison(features, metric) {
  const selectedNeighborhood = elements.neighborhood.value;
  const grouped = new Map();
  features.forEach(({ properties }) => {
    const value = properties[metric[0]];
    if (!isNumber(value)) return;
    const name = selectedNeighborhood === "__ALL__"
      ? properties.bairro_referencia
      : properties.id_zona;
    if (!name) return;
    const group = grouped.get(name) || { total: 0, count: 0 };
    group.total += value;
    group.count += 1;
    grouped.set(name, group);
  });
  const rows = [...grouped.entries()]
    .map(([name, group]) => ({ name, average: group.total / group.count, count: group.count }))
    .sort((left, right) => right.average - left.average)
    .slice(0, 10);

  elements.comparisonTitle.textContent = selectedNeighborhood === "__ALL__"
    ? "Média do indicador por bairro"
    : `Zonas em ${selectedNeighborhood}`;
  elements.comparisonCaption.textContent = selectedNeighborhood === "__ALL__"
    ? "10 maiores médias"
    : "10 maiores valores";
  if (!rows.length) {
    addEmptyState(elements.comparison, "Não há valores disponíveis para este indicador na seleção.");
    return;
  }

  const width = 760;
  const top = 14;
  const rowHeight = 30;
  const height = Math.max(220, top + rows.length * rowHeight + 20);
  const left = 172;
  const right = 70;
  const maxValue = Math.max(...rows.map((row) => row.average)) || 1;
  const svg = createSvg(
    elements.comparison,
    width,
    height,
    `${elements.comparisonTitle.textContent}: ${rows.map((row) => row.name).join(", ")}`,
  );

  rows.forEach((row, index) => {
    const y = top + index * rowHeight;
    const label = row.name.length > 23 ? `${row.name.slice(0, 21)}…` : row.name;
    const barWidth = (width - left - right) * (row.average / maxValue);
    appendSvg(svg, "text", { x: left - 12, y: y + 16, class: "chart-axis-label chart-row-label", "text-anchor": "end" }, label);
    appendSvg(svg, "rect", {
      x: left,
      y: y + 3,
      width: width - left - right,
      height: 19,
      rx: 6,
      class: "chart-bar-track",
    });
    const bar = appendSvg(svg, "rect", {
      x: left,
      y: y + 3,
      width: Math.max(2, barWidth),
      height: 19,
      rx: 6,
      class: "chart-bar",
      tabindex: "0",
      role: "button",
      "aria-label": `${row.name}: média ${formatValue(row.average)} ${metric[2]}, ${row.count} zonas. Selecione para filtrar.`,
    });
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${row.name}: ${formatValue(row.average)} ${metric[2]} · ${row.count} zonas`;
    bar.append(title);
    if (selectedNeighborhood === "__ALL__") {
      bar.addEventListener("click", () => {
        elements.neighborhood.value = row.name;
        renderDashboard();
      });
      bar.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          elements.neighborhood.value = row.name;
          renderDashboard();
        }
      });
    }
    appendSvg(svg, "text", {
      x: Math.min(width - right + 5, left + barWidth + 7),
      y: y + 17,
      class: "chart-value-label",
    }, formatValue(row.average));
  });
}

function renderDistribution(features, metric) {
  const values = features
    .map(({ properties }) => properties[metric[0]])
    .filter(isNumber);
  if (!values.length) {
    addEmptyState(elements.distribution, "Não há valores numéricos para este indicador.");
    elements.distributionCaption.textContent = "";
    return;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const bins = 12;
  const range = max - min || Math.max(Math.abs(min) * 0.1, 1);
  const step = range / bins;
  const counts = Array.from({ length: bins }, () => 0);
  values.forEach((value) => {
    const index = Math.min(bins - 1, Math.floor((value - min) / step));
    counts[index] += 1;
  });

  const width = 520;
  const height = 270;
  const left = 48;
  const right = 16;
  const top = 20;
  const bottom = 45;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxCount = Math.max(...counts, 1);
  const svg = createSvg(elements.distribution, width, height, `Distribuição de ${metric[1]} em ${values.length} zonas.`);
  [0, 0.5, 1].forEach((ratio) => {
    const y = top + plotHeight * (1 - ratio);
    appendSvg(svg, "line", { x1: left, y1: y, x2: width - right, y2: y, class: "chart-gridline" });
    appendSvg(svg, "text", { x: left - 8, y: y + 4, class: "chart-tick", "text-anchor": "end" }, formatInteger.format(maxCount * ratio));
  });
  counts.forEach((count, index) => {
    const gap = 4;
    const barWidth = (plotWidth - gap * (bins - 1)) / bins;
    const barHeight = (count / maxCount) * plotHeight;
    const bar = appendSvg(svg, "rect", {
      x: left + index * (barWidth + gap),
      y: top + plotHeight - barHeight,
      width: barWidth,
      height: Math.max(1, barHeight),
      rx: 4,
      class: "distribution-bar",
      tabindex: "0",
      "aria-label": `${formatValue(min + step * index)} a ${formatValue(min + step * (index + 1))} ${metric[2]}: ${count} zonas`,
    });
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${formatValue(min + step * index)} – ${formatValue(min + step * (index + 1))} ${metric[2]}: ${count} zonas`;
    bar.append(title);
  });
  appendSvg(svg, "text", { x: left, y: height - 12, class: "chart-tick" }, formatValue(min));
  appendSvg(svg, "text", { x: width - right, y: height - 12, class: "chart-tick", "text-anchor": "end" }, formatValue(max));
  elements.distributionCaption.textContent = `${formatInteger.format(values.length)} zonas com dado · ${metric[2]}`;
}

function percentile(sortedValues, fraction) {
  return sortedValues[Math.min(sortedValues.length - 1, Math.floor(sortedValues.length * fraction))] || 1;
}

function renderScatter(features, metric, xMetric) {
  const points = features
    .map(({ properties }) => ({
      properties,
      x: properties[xMetric[0]],
      y: properties[metric[0]],
    }))
    .filter((point) => isNumber(point.x) && isNumber(point.y));
  const xLabel = xMetric[1];
  const yLabel = metric[1];
  elements.scatterTitle.textContent = `${yLabel} × ${xLabel.toLocaleLowerCase("pt-BR")}`;
  elements.scatterCaption.textContent =
    `${formatInteger.format(points.length)} zonas com ambos os indicadores · eixos até o percentil 98; valores extremos são limitados visualmente`;
  if (!points.length) {
    addEmptyState(elements.scatter, "Não há zonas com dados para os dois indicadores.");
    return;
  }

  const sortedX = points.map((point) => point.x).sort((a, b) => a - b);
  const sortedY = points.map((point) => point.y).sort((a, b) => a - b);
  const maxX = percentile(sortedX, 0.98);
  const maxY = percentile(sortedY, 0.98);
  const width = 520;
  const height = 270;
  const left = 52;
  const right = 16;
  const top = 18;
  const bottom = 43;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const svg = createSvg(elements.scatter, width, height, `Relação entre ${xLabel} e ${yLabel} para ${points.length} zonas.`);

  [0, 0.5, 1].forEach((ratio) => {
    const x = left + plotWidth * ratio;
    const y = top + plotHeight * (1 - ratio);
    appendSvg(svg, "line", { x1: left, y1: y, x2: width - right, y2: y, class: "chart-gridline" });
    appendSvg(svg, "line", { x1: x, y1: top, x2: x, y2: height - bottom, class: "chart-gridline" });
    appendSvg(svg, "text", { x, y: height - 23, class: "chart-tick", "text-anchor": ratio === 0 ? "start" : ratio === 1 ? "end" : "middle" }, formatValue(maxX * ratio));
    appendSvg(svg, "text", { x: left - 8, y: top + plotHeight * (1 - ratio) + 4, class: "chart-tick", "text-anchor": "end" }, formatValue(maxY * ratio));
  });

  points.forEach(({ properties, x, y }) => {
    const dot = appendSvg(svg, "circle", {
      cx: left + Math.min(x, maxX) / maxX * plotWidth,
      cy: top + plotHeight - Math.min(y, maxY) / maxY * plotHeight,
      r: "3.2",
      class: properties.viavel_ml ? "scatter-point scatter-point-viable" : "scatter-point scatter-point-other",
      tabindex: "0",
      "aria-label": `${properties.id_zona || "Zona"} · ${properties.bairro_referencia || "Bairro não informado"}: ${xLabel} ${formatValue(x)}, ${yLabel} ${formatValue(y)}`,
    });
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${properties.id_zona || "Zona"} · ${properties.bairro_referencia || "Bairro não informado"}\n${xLabel}: ${formatValue(x)} ${xMetric[2]}\n${yLabel}: ${formatValue(y)} ${metric[2]}`;
    dot.append(title);
  });
  appendSvg(svg, "text", { x: left + plotWidth / 2, y: height - 4, class: "chart-axis-title", "text-anchor": "middle" }, xLabel);
  appendSvg(svg, "text", {
    x: 14,
    y: top + plotHeight / 2,
    class: "chart-axis-title",
    "text-anchor": "middle",
    transform: `rotate(-90 14 ${top + plotHeight / 2})`,
  }, yLabel);
}

function renderDashboard() {
  const features = getFilteredFeatures();
  const metric = metricDetails(activeMetric);
  const xMetric = metricDetails(activeXAxis);
  updateKpis(features);
  renderComparison(features, metric);
  renderDistribution(features, metric);
  renderScatter(features, metric, xMetric);
}

function populateControls(features) {
  availableMetrics = METRICS.filter(([key]) =>
    features.some(({ properties }) => isNumber(properties[key])),
  );
  if (!availableMetrics.length) {
    throw new Error("O GeoJSON não contém nenhuma métrica numérica reconhecida pelo painel.");
  }
  availableMetrics.forEach(([key, label, unit]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = `${label} (${unit})`;
    elements.metric.append(option);
  });
  activeMetric = availableMetrics.some(([key]) => key === "indice_gravidade_total")
    ? "indice_gravidade_total"
    : availableMetrics[0][0];
  elements.metric.value = activeMetric;

  const neighborhoods = [...new Set(
    features.map(({ properties }) => properties.bairro_referencia).filter(Boolean),
  )].sort((left, right) => left.localeCompare(right, "pt-BR"));
  neighborhoods.forEach((name) => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    elements.neighborhood.append(option);
  });
  populateXAxis();
}

function populateXAxis() {
  const candidates = X_AXIS_CANDIDATES
    .filter((key) => key !== activeMetric && availableMetrics.some(([availableKey]) => availableKey === key))
    .map((key) => metricDetails(key));
  elements.xAxis.replaceChildren();
  candidates.forEach(([key, label, unit]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = `${label} (${unit})`;
    elements.xAxis.append(option);
  });
  activeXAxis = candidates.some(([key]) => key === activeXAxis) ? activeXAxis : candidates[0]?.[0];
  if (activeXAxis) elements.xAxis.value = activeXAxis;
  elements.xAxis.disabled = !activeXAxis;
}

function startDashboard() {
  allFeatures = createMockFeatures();
  populateControls(allFeatures);
  elements.status.querySelector("span:last-child").textContent =
    "Demonstração com dados fictícios · aguardando dados da ML";
  elements.status.classList.add("is-ready", "is-demo");

  elements.metric.addEventListener("change", () => {
    activeMetric = elements.metric.value;
    populateXAxis();
    renderDashboard();
  });
  elements.neighborhood.addEventListener("change", renderDashboard);
  elements.xAxis.addEventListener("change", () => {
    activeXAxis = elements.xAxis.value;
    renderDashboard();
  });
  elements.viableOnly.addEventListener("change", renderDashboard);
  elements.reset.addEventListener("click", () => {
    elements.metric.value = availableMetrics.some(([key]) => key === "indice_gravidade_total")
      ? "indice_gravidade_total"
      : availableMetrics[0][0];
    activeMetric = elements.metric.value;
    elements.neighborhood.value = "__ALL__";
    elements.viableOnly.checked = false;
    populateXAxis();
    renderDashboard();
  });
  renderDashboard();
}

startDashboard();

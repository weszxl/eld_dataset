const METRICS = window.POA_UI_TEXT.metrics;
const COPY = window.POA_UI_TEXT.charts;
const SVG_NS = "http://www.w3.org/2000/svg";
const formatInteger = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const REQUIRED_DASHBOARD_FIELDS = [
  "id_zona",
  "bairro_referencia",
  "km_ciclovias_existentes",
  "populacao_total",
  "viavel_ml",
  "qtd_acidentes_ciclistas",
  "qtd_feridos_ciclistas",
  "qtd_fatais_ciclistas",
  "declividade_media_pct",
];

const CHART_CATALOG = [
  {
    id: "accidents-by-neighborhood",
    type: "ranked-bar",
    title: "accidentsByNeighborhoodTitle",
    description: "accidentsByNeighborhoodDescription",
    metric: "qtd_acidentes_ciclistas",
    unit: "accidents",
    digits: 0,
    color: "#d88145",
    limit: 10,
  },
  {
    id: "cycleways-by-neighborhood",
    type: "ranked-bar",
    title: "cyclewaysByNeighborhoodTitle",
    description: "cyclewaysByNeighborhoodDescription",
    metric: "km_ciclovias_existentes",
    unit: "km",
    digits: 1,
    color: "#4b809c",
    limit: 10,
  },
  {
    id: "priority-score-by-neighborhood",
    type: "ranked-average-bar",
    title: "priorityScoreByNeighborhoodTitle",
    description: "priorityScoreByNeighborhoodDescription",
    metric: "score_prioridade",
    unit: "points",
    digits: 1,
    color: "#4b809c",
    limit: 10,
    aggregation: "average",
    eligibleOnly: true,
  },
  {
    id: "victims-by-neighborhood",
    type: "stacked-bar",
    title: "victimsByNeighborhoodTitle",
    description: "victimsByNeighborhoodDescription",
    limit: 8,
    series: [
      { metric: "qtd_feridos_ciclistas", label: "injuredLabel", color: "#69afb1" },
      { metric: "qtd_fatais_ciclistas", label: "fatalLabel", color: "#df8650" },
    ],
  },
  {
    id: "slope-distribution",
    type: "binned-bar",
    title: "slopeDistributionTitle",
    description: "slopeDistributionDescription",
    metric: "declividade_media_pct",
    bins: [
      { label: "slopeFlat", min: 0, max: 3, color: "#4b809c" },
      { label: "slopeGentle", min: 3, max: 5, color: "#69afb1" },
      { label: "slopeModerate", min: 5, max: 8, color: "#e5ae49" },
      { label: "slopeSteep", min: 8, max: Infinity, color: "#df8650" },
    ],
  },
  {
    id: "neighborhood-safety-table",
    type: "summary-table",
    title: "safetyTableTitle",
    description: "safetyTableDescription",
    sortBy: "qtd_acidentes_ciclistas",
    limit: 8,
    columns: [
      { label: "tableNeighborhood", field: "bairro_referencia", type: "text" },
      { label: "tableAccidents", field: "qtd_acidentes_ciclistas", type: "sum", digits: 0 },
      { label: "tableFatalities", field: "qtd_fatais_ciclistas", type: "sum", digits: 0 },
      { label: "tableCycleways", field: "km_ciclovias_existentes", type: "sum", digits: 1 },
    ],
  },
];

const elements = {
  status: document.getElementById("chartDataStatus"),
  neighborhood: document.getElementById("chartNeighborhood"),
  priorityField: document.getElementById("chartPriorityField"),
  priority: document.getElementById("chartPriority"),
  clusterField: document.getElementById("chartClusterField"),
  cluster: document.getElementById("chartCluster"),
  xAxis: document.getElementById("chartXAxis"),
  yAxis: document.getElementById("chartMetric"),
  chartType: document.getElementById("chartType"),
  reset: document.getElementById("resetChartFilters"),
  network: document.getElementById("chartKpiNetwork"),
  accidents: document.getElementById("chartKpiAccidents"),
  population: document.getElementById("chartKpiPopulation"),
  viable: document.getElementById("chartKpiViable"),
  insights: document.getElementById("insightCharts"),
  distributionMetric: document.getElementById("distributionMetric"),
  distributionTitle: document.getElementById("distributionChartTitle"),
  distributionCaption: document.getElementById("distributionChartCaption"),
  distributionChart: document.getElementById("distributionChart"),
  customTitle: document.getElementById("customChartTitle"),
  customCaption: document.getElementById("customChartCaption"),
  customChart: document.getElementById("customChart"),
  footerNote: document.getElementById("chartFooterNote"),
};

let allFeatures = [];
let availableMetrics = [];
let defaultXAxis;
let defaultYAxis;

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function sumMetric(features, key) {
  return features.reduce((total, { properties }) => total + (isNumber(properties[key]) ? properties[key] : 0), 0);
}

function metricDetails(key) {
  return METRICS.find(([metricKey]) => metricKey === key);
}

function formatValue(value, digits = 1) {
  if (!isNumber(value)) return "—";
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

function createChartCard(definition) {
  const card = document.createElement("article");
  card.className = `chart-card insight-card${definition.type === "summary-table" ? " insight-card-wide" : ""}`;
  const heading = document.createElement("div");
  heading.className = "chart-card-heading";
  const titleGroup = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = COPY[definition.title];
  const description = document.createElement("p");
  description.className = "insight-description";
  description.textContent = COPY[definition.description];
  titleGroup.append(title, description);
  heading.append(titleGroup);

  const chart = document.createElement("div");
  chart.className = "chart-container insight-chart";
  chart.id = `insight-${definition.id}`;
  card.append(heading);
  if (definition.type === "stacked-bar") {
    const legend = document.createElement("div");
    legend.className = "insight-legend";
    definition.series.forEach((series) => {
      const item = document.createElement("span");
      const swatch = document.createElement("i");
      swatch.style.backgroundColor = series.color;
      item.append(swatch, document.createTextNode(COPY[series.label]));
      legend.append(item);
    });
    card.append(legend);
  }
  card.append(chart);
  return card;
}

function initializeChartCatalog() {
  elements.insights.replaceChildren();
  CHART_CATALOG.forEach((definition) => {
    if (!COPY[definition.title] || !COPY[definition.description]) {
      throw new Error(`Textos ausentes para o gráfico ${definition.id}.`);
    }
    elements.insights.append(createChartCard(definition));
  });
}

function populateDistributionMetric() {
  availableMetrics.forEach(([key, label, unit]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = `${label} (${unit})`;
    elements.distributionMetric.append(option);
  });
  elements.distributionMetric.value = availableMetrics.some(([key]) => key === "qtd_acidentes_ciclistas")
    ? "qtd_acidentes_ciclistas"
    : availableMetrics[0][0];
}

function getFilteredFeatures() {
  const selectedNeighborhood = elements.neighborhood.value;
  const selectedPriority = elements.priority.value;
  const selectedCluster = elements.cluster.value;
  return allFeatures.filter(({ properties }) =>
    (selectedNeighborhood === "__ALL__" || properties.bairro_referencia === selectedNeighborhood)
      && (selectedPriority === "__ALL__" || properties.nivel_prioridade === selectedPriority)
      && (selectedCluster === "__ALL__" || String(properties.cluster_id) === selectedCluster)
  );
}

function updateKpis(features) {
  elements.network.textContent = `${formatValue(sumMetric(features, "km_ciclovias_existentes"))} km`;
  elements.accidents.textContent = formatInteger.format(sumMetric(features, "qtd_acidentes_ciclistas"));
  elements.population.textContent = formatInteger.format(Math.round(sumMetric(features, "populacao_total")));
  elements.viable.textContent = formatInteger.format(
    features.filter(({ properties }) => properties.viavel_ml === true).length,
  );
}

function aggregateByNeighborhood(features, metrics) {
  const grouped = new Map();
  features.forEach(({ properties }) => {
    const name = properties.bairro_referencia;
    if (!name) return;
    const group = grouped.get(name) || Object.fromEntries(metrics.map((metric) => [metric, 0]));
    metrics.forEach((metric) => {
      group[metric] += isNumber(properties[metric]) ? properties[metric] : 0;
    });
    grouped.set(name, group);
  });
  return [...grouped.entries()].map(([name, values]) => ({ name, ...values }));
}

function averageMetricByNeighborhood(features, metric) {
  const grouped = new Map();
  features.forEach(({ properties }) => {
    const name = properties.bairro_referencia;
    const value = properties[metric];
    if (!name || !isNumber(value)) return;
    const group = grouped.get(name) || { total: 0, count: 0 };
    group.total += value;
    group.count += 1;
    grouped.set(name, group);
  });
  return [...grouped.entries()].map(([name, { total, count }]) => ({
    name,
    value: total / count,
  }));
}

function selectNeighborhood(name) {
  if (![...elements.neighborhood.options].some((option) => option.value === name)) return;
  elements.neighborhood.value = name;
  renderDashboard();
}

function renderRankedBars(container, features, definition) {
  const sourceFeatures = definition.eligibleOnly
    ? features.filter(({ properties }) => properties.viavel_ml === true)
    : features;
  const rows = (definition.aggregation === "average"
    ? averageMetricByNeighborhood(sourceFeatures, definition.metric)
    : aggregateByNeighborhood(sourceFeatures, [definition.metric])
      .map((row) => ({ ...row, value: row[definition.metric] }))
      .filter((row) => row.value > 0))
    .sort((left, right) => right.value - left.value)
    .slice(0, definition.limit);
  if (!rows.length) {
    container.textContent = COPY.noData;
    return;
  }

  const width = 680;
  const left = 154;
  const right = 76;
  const rowHeight = 29;
  const top = 8;
  const height = top + rows.length * rowHeight + 10;
  const maximum = Math.max(...rows.map((row) => row.value), 1);
  const svg = createSvg(container, width, height, COPY[definition.title]);
  rows.forEach((row, index) => {
    const y = top + index * rowHeight;
    const barWidth = (width - left - right) * row.value / maximum;
    const label = row.name.length > 21 ? `${row.name.slice(0, 19)}…` : row.name;
    appendSvg(svg, "text", {
      x: left - 10,
      y: y + 17,
      class: "chart-axis-label chart-row-label",
      "text-anchor": "end",
    }, label);
    appendSvg(svg, "rect", {
      x: left,
      y: y + 3,
      width: width - left - right,
      height: 19,
      rx: 5,
      class: "chart-bar-track",
    });
    const bar = appendSvg(svg, "rect", {
      x: left,
      y: y + 3,
      width: Math.max(2, barWidth),
      height: 19,
      rx: 5,
      class: "insight-bar",
      fill: definition.color,
      tabindex: "0",
      role: "button",
      "aria-label": `${row.name}: ${formatValue(row.value, definition.digits)} ${COPY[definition.unit]}. ${COPY.filterByNeighborhood}`,
    });
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${row.name}: ${formatValue(row.value, definition.digits)} ${COPY[definition.unit]}`;
    bar.append(title);
    bar.addEventListener("click", () => selectNeighborhood(row.name));
    bar.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectNeighborhood(row.name);
      }
    });
    appendSvg(svg, "text", {
      x: Math.min(width - right + 5, left + barWidth + 7),
      y: y + 17,
      class: "chart-value-label",
    }, formatValue(row.value, definition.digits));
  });
}

function renderStackedBars(container, features, definition) {
  const metrics = definition.series.map((series) => series.metric);
  const rows = aggregateByNeighborhood(features, metrics)
    .map((row) => ({
      ...row,
      total: metrics.reduce((sum, metric) => sum + row[metric], 0),
    }))
    .filter((row) => row.total > 0)
    .sort((left, right) => right.total - left.total)
    .slice(0, definition.limit);
  if (!rows.length) {
    container.textContent = COPY.noData;
    return;
  }

  const width = 680;
  const left = 154;
  const right = 48;
  const rowHeight = 29;
  const top = 8;
  const height = top + rows.length * rowHeight + 10;
  const plotWidth = width - left - right;
  const maximum = Math.max(...rows.map((row) => row.total));
  const svg = createSvg(container, width, height, COPY[definition.title]);
  rows.forEach((row, index) => {
    const y = top + index * rowHeight;
    const label = row.name.length > 21 ? `${row.name.slice(0, 19)}…` : row.name;
    appendSvg(svg, "text", {
      x: left - 10,
      y: y + 17,
      class: "chart-axis-label chart-row-label",
      "text-anchor": "end",
    }, label);
    let offset = 0;
    definition.series.forEach((series) => {
      const value = row[series.metric];
      if (!value) return;
      const barWidth = plotWidth * value / maximum;
      const bar = appendSvg(svg, "rect", {
        x: left + offset,
        y: y + 3,
        width: Math.max(1, barWidth),
        height: 19,
        fill: series.color,
        rx: 4,
        class: "insight-bar",
        tabindex: "0",
        "aria-label": `${row.name}: ${formatInteger.format(value)} ${COPY[series.label]}`,
      });
      const title = document.createElementNS(SVG_NS, "title");
      title.textContent = `${row.name}: ${formatInteger.format(value)} ${COPY[series.label]}`;
      bar.append(title);
      bar.addEventListener("click", () => selectNeighborhood(row.name));
      offset += barWidth;
    });
  });
}

function renderSlopeDistribution(container, features, definition) {
  const values = features
    .map(({ properties }) => properties[definition.metric])
    .filter(isNumber);
  if (!values.length) {
    container.textContent = COPY.noSlopeData;
    return;
  }

  const bins = definition.bins.map((bin) => ({
    ...bin,
    count: values.filter((value) => value >= bin.min && value < bin.max).length,
  }));
  const width = 680;
  const height = 250;
  const left = 48;
  const right = 18;
  const top = 18;
  const bottom = 54;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maximum = Math.max(...bins.map((bin) => bin.count), 1);
  const svg = createSvg(container, width, height, COPY[definition.title]);
  [0, 0.5, 1].forEach((ratio) => {
    const y = top + plotHeight * (1 - ratio);
    appendSvg(svg, "line", {
      x1: left,
      y1: y,
      x2: width - right,
      y2: y,
      class: "chart-gridline",
    });
    appendSvg(svg, "text", {
      x: left - 8,
      y: y + 4,
      class: "chart-tick",
      "text-anchor": "end",
    }, formatInteger.format(maximum * ratio));
  });
  const slot = plotWidth / bins.length;
  bins.forEach((bin, index) => {
    const barHeight = plotHeight * bin.count / maximum;
    const barWidth = slot * 0.58;
    const x = left + index * slot + (slot - barWidth) / 2;
    const bar = appendSvg(svg, "rect", {
      x,
      y: top + plotHeight - barHeight,
      width: barWidth,
      height: Math.max(1, barHeight),
      rx: 5,
      fill: bin.color,
      class: "insight-bar",
      tabindex: "0",
      "aria-label": `${COPY[bin.label]}: ${formatInteger.format(bin.count)} zonas`,
    });
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${COPY[bin.label]}: ${formatInteger.format(bin.count)} zonas`;
    bar.append(title);
    appendSvg(svg, "text", {
      x: left + index * slot + slot / 2,
      y: height - 23,
      class: "chart-tick",
      "text-anchor": "middle",
    }, COPY[bin.label]);
    appendSvg(svg, "text", {
      x: left + index * slot + slot / 2,
      y: top + plotHeight - barHeight - 7,
      class: "chart-value-label",
      "text-anchor": "middle",
    }, formatInteger.format(bin.count));
  });
}

function renderSummaryTable(container, features, definition) {
  const rows = aggregateByNeighborhood(
    features,
    definition.columns.filter((column) => column.type === "sum").map((column) => column.field),
  )
    .sort((left, right) => right[definition.sortBy] - left[definition.sortBy])
    .slice(0, definition.limit);
  if (!rows.length) {
    container.textContent = COPY.noData;
    return;
  }
  const table = document.createElement("table");
  table.className = "insight-table";
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  definition.columns.forEach((column) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = COPY[column.label];
    headerRow.append(cell);
  });
  head.append(headerRow);
  const body = document.createElement("tbody");
  rows.forEach((row) => {
    const tr = document.createElement("tr");
    definition.columns.forEach((column) => {
      const cell = document.createElement("td");
      if (column.type === "text") {
        cell.textContent = row.name;
      } else {
        cell.textContent = formatValue(row[column.field], column.digits);
      }
      tr.append(cell);
    });
    tr.addEventListener("click", () => selectNeighborhood(row.name));
    tr.tabIndex = 0;
    tr.setAttribute("aria-label", `${row.name}. ${COPY.filterByNeighborhood}`);
    tr.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectNeighborhood(row.name);
      }
    });
    body.append(tr);
  });
  table.append(head, body);
  container.replaceChildren(table);
}

function renderInsightCharts(features) {
  CHART_CATALOG.forEach((definition) => {
    const container = document.getElementById(`insight-${definition.id}`);
    if (definition.type === "ranked-bar" || definition.type === "ranked-average-bar") {
      renderRankedBars(container, features, definition);
    } else if (definition.type === "stacked-bar") {
      renderStackedBars(container, features, definition);
    } else if (definition.type === "binned-bar") {
      renderSlopeDistribution(container, features, definition);
    } else if (definition.type === "summary-table") {
      renderSummaryTable(container, features, definition);
    } else {
      throw new Error(`Tipo de gráfico não suportado: ${definition.type}.`);
    }
  });
}

function renderHistograms(features) {
  const [key, label, unit] = metricDetails(elements.distributionMetric.value);
  const container = elements.distributionChart;
  const values = features
    .map(({ properties }) => properties[key])
    .filter(isNumber);
  elements.distributionTitle.textContent = `${label} (${unit})`;
  if (!values.length) {
    elements.distributionCaption.textContent = COPY.histogramNoValues;
    container.textContent = COPY.noData;
    return;
  }

  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const binCount = Math.min(20, Math.max(5, Math.ceil(Math.sqrt(values.length))));
  const padding = minimum === maximum ? Math.max(Math.abs(minimum) * 0.05, 0.5) : 0;
  const domainMinimum = minimum - padding;
  const domainMaximum = maximum + padding;
  const range = domainMaximum - domainMinimum || 1;
  const bins = Array.from({ length: binCount }, () => 0);
  values.forEach((value) => {
    const index = Math.min(binCount - 1, Math.floor(((value - domainMinimum) / range) * binCount));
    bins[index] += 1;
  });

  const width = 760;
  const height = 330;
  const left = 58;
  const right = 22;
  const top = 20;
  const bottom = 54;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const countMaximum = Math.max(...bins, 1);
  const svg = createSvg(
    container,
    width,
    height,
    `${label}: histograma de ${formatInteger.format(values.length)} zonas, unidade ${unit}.`,
  );

  [0, 0.5, 1].forEach((ratio) => {
    const y = top + plotHeight * (1 - ratio);
    appendSvg(svg, "line", {
      x1: left,
      y1: y,
      x2: width - right,
      y2: y,
      class: "chart-gridline",
    });
    appendSvg(svg, "text", {
      x: left - 8,
      y: y + 4,
      class: "chart-tick",
      "text-anchor": "end",
    }, formatInteger.format(countMaximum * ratio));
  });

  const slotWidth = plotWidth / binCount;
  bins.forEach((count, index) => {
    const barHeight = plotHeight * count / countMaximum;
    const rangeStart = domainMinimum + index / binCount * range;
    const rangeEnd = domainMinimum + (index + 1) / binCount * range;
    const bar = appendSvg(svg, "rect", {
      x: left + index * slotWidth + 1,
      y: top + plotHeight - barHeight,
      width: Math.max(1, slotWidth - 2),
      height: Math.max(1, barHeight),
      rx: 2,
      class: "histogram-bar",
      tabindex: "0",
      "aria-label": `${formatValue(rangeStart)}–${formatValue(rangeEnd)} ${unit}: ${formatInteger.format(count)} zonas`,
    });
    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${formatValue(rangeStart)}–${formatValue(rangeEnd)} ${unit}: ${formatInteger.format(count)} zonas`;
    bar.append(title);
  });

  appendSvg(svg, "text", {
    x: left,
    y: height - 16,
    class: "chart-tick",
    "text-anchor": "start",
  }, formatValue(minimum));
  appendSvg(svg, "text", {
    x: width - right,
    y: height - 16,
    class: "chart-tick",
    "text-anchor": "end",
  }, formatValue(maximum));
  appendSvg(svg, "text", {
    x: left + plotWidth / 2,
    y: height - 2,
    class: "chart-axis-title",
    "text-anchor": "middle",
  }, unit);
  appendSvg(svg, "text", {
    x: 14,
    y: top + plotHeight / 2,
    class: "chart-axis-title",
    "text-anchor": "middle",
    transform: `rotate(-90 14 ${top + plotHeight / 2})`,
  }, COPY.histogramFrequency);
  elements.distributionCaption.textContent = COPY.histogramZoneCount
    .replace("{count}", formatInteger.format(values.length));
}

function renderCustomChart(features) {
  const xMetric = metricDetails(elements.xAxis.value);
  const yMetric = metricDetails(elements.yAxis.value);
  const chartType = elements.chartType.value;
  const points = features
    .map(({ properties }) => ({
      properties,
      x: properties[xMetric[0]],
      y: properties[yMetric[0]],
    }))
    .filter((point) => isNumber(point.x) && isNumber(point.y))
    .sort((left, right) => left.x - right.x);

  elements.customTitle.textContent = `${yMetric[1]} × ${xMetric[1]}`;
  if (!points.length) {
    elements.customCaption.textContent = COPY.noAxisCount;
    elements.customChart.textContent = COPY.noAxisData;
    return;
  }

  const width = 760;
  const height = 330;
  const left = 64;
  const right = 22;
  const top = 22;
  const bottom = 54;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const xValues = points.map(({ x }) => x);
  const yValues = points.map(({ y }) => y);
  let xMinimum = Math.min(...xValues);
  let xMaximum = Math.max(...xValues);
  let yMinimum = Math.min(...yValues);
  let yMaximum = Math.max(...yValues);
  if (chartType === "bar") {
    yMinimum = Math.min(0, yMinimum);
    yMaximum = Math.max(0, yMaximum);
  }
  if (xMinimum === xMaximum) {
    const padding = Math.max(Math.abs(xMinimum) * 0.05, 1);
    xMinimum -= padding;
    xMaximum += padding;
  }
  if (yMinimum === yMaximum) {
    const padding = Math.max(Math.abs(yMinimum) * 0.05, 1);
    yMinimum -= padding;
    yMaximum += padding;
  }
  const xRange = xMaximum - xMinimum || 1;
  const yRange = yMaximum - yMinimum || 1;
  const scaleX = (value) => left + ((value - xMinimum) / xRange) * plotWidth;
  const scaleY = (value) => top + plotHeight - ((value - yMinimum) / yRange) * plotHeight;
  const svg = createSvg(
    elements.customChart,
    width,
    height,
    `${yMetric[1]} por ${xMetric[1]}, ${COPY[chartType === "scatter" ? "scatter" : chartType === "line" ? "line" : "binnedBars"]}, ${points.length} zonas.`,
  );
  [0, 0.5, 1].forEach((ratio) => {
    const y = top + plotHeight * (1 - ratio);
    const x = left + plotWidth * ratio;
    appendSvg(svg, "line", { x1: left, y1: y, x2: width - right, y2: y, class: "chart-gridline" });
    appendSvg(svg, "line", { x1: x, y1: top, x2: x, y2: height - bottom, class: "chart-gridline" });
    appendSvg(svg, "text", {
      x: left - 8,
      y: y + 4,
      class: "chart-tick",
      "text-anchor": "end",
    }, formatValue(yMinimum + yRange * ratio));
    appendSvg(svg, "text", {
      x,
      y: height - 31,
      class: "chart-tick",
      "text-anchor": ratio === 0 ? "start" : ratio === 1 ? "end" : "middle",
    }, formatValue(xMinimum + xRange * ratio));
  });

  if (chartType === "bar") {
    const binCount = Math.min(8, Math.max(1, Math.ceil(Math.sqrt(points.length))));
    const bins = Array.from({ length: binCount }, () => ({ total: 0, count: 0 }));
    points.forEach(({ x, y }) => {
      const index = Math.min(binCount - 1, Math.floor(((x - xMinimum) / xRange) * binCount));
      bins[index].total += y;
      bins[index].count += 1;
    });
    const barWidth = (plotWidth / binCount) * 0.68;
    const baseline = scaleY(0);
    bins.forEach((bin, index) => {
      if (!bin.count) return;
      const average = bin.total / bin.count;
      const centerX = left + (index + 0.5) * (plotWidth / binCount);
      const rect = appendSvg(svg, "rect", {
        x: centerX - barWidth / 2,
        y: Math.min(baseline, scaleY(average)),
        width: barWidth,
        height: Math.max(1, Math.abs(baseline - scaleY(average))),
        rx: 5,
        class: "custom-chart-bar",
      });
      const title = document.createElementNS(SVG_NS, "title");
      const rangeStart = xMinimum + (index / binCount) * xRange;
      const rangeEnd = xMinimum + ((index + 1) / binCount) * xRange;
      title.textContent = `${COPY.binRange} ${formatValue(rangeStart)}–${formatValue(rangeEnd)} ${xMetric[2]}: média ${formatValue(average)} ${yMetric[2]} · ${bin.count} zonas`;
      rect.append(title);
    });
    elements.customCaption.textContent = COPY.barSummary
      .replace("{count}", formatInteger.format(points.length))
      .replace("{bins}", String(binCount));
  } else {
    if (chartType === "line") {
      appendSvg(svg, "polyline", {
        points: points.map(({ x, y }) => `${scaleX(x)},${scaleY(y)}`).join(" "),
        class: "custom-chart-line",
      });
    }
    points.forEach(({ properties, x, y }) => {
      const mark = appendSvg(svg, "circle", {
        cx: scaleX(x),
        cy: scaleY(y),
        r: chartType === "line" ? 3 : 3.5,
        class: "custom-chart-point",
      });
      const title = document.createElementNS(SVG_NS, "title");
      title.textContent = `${properties.id_zona || COPY.unknownZone} · ${properties.bairro_referencia || COPY.unknownNeighborhood}\n${xMetric[1]}: ${formatValue(x)} ${xMetric[2]}\n${yMetric[1]}: ${formatValue(y)} ${yMetric[2]}`;
      mark.append(title);
    });
    elements.customCaption.textContent = chartType === "line"
      ? COPY.lineSummary.replace("{count}", formatInteger.format(points.length))
      : COPY.scatterSummary.replace("{count}", formatInteger.format(points.length));
  }

  appendSvg(svg, "text", {
    x: left + plotWidth / 2,
    y: height - 5,
    class: "chart-axis-title",
    "text-anchor": "middle",
  }, `${xMetric[1]} (${xMetric[2]})`);
  appendSvg(svg, "text", {
    x: 16,
    y: top + plotHeight / 2,
    class: "chart-axis-title",
    "text-anchor": "middle",
    transform: `rotate(-90 16 ${top + plotHeight / 2})`,
  }, `${yMetric[1]} (${yMetric[2]})`);
}

function renderDashboard() {
  const features = getFilteredFeatures();
  updateKpis(features);
  renderInsightCharts(features);
  renderHistograms(features);
  renderCustomChart(features);
}

function populateControls(features) {
  availableMetrics = METRICS.filter(([key]) =>
    features.some(({ properties }) => isNumber(properties[key])),
  );
  if (!availableMetrics.length) {
    throw new Error("O GeoJSON não contém nenhuma métrica numérica reconhecida pelo painel.");
  }
  availableMetrics.forEach(([key, label, unit]) => {
    [elements.xAxis, elements.yAxis].forEach((select) => {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = `${label} (${unit})`;
      select.append(option);
    });
  });
  defaultYAxis = availableMetrics.some(([key]) => key === "qtd_acidentes_ciclistas")
    ? "qtd_acidentes_ciclistas"
    : availableMetrics[0][0];
  defaultXAxis = availableMetrics.some(([key]) => key === "km_ciclovias_existentes")
    ? "km_ciclovias_existentes"
    : availableMetrics[0][0];
  elements.xAxis.value = defaultXAxis;
  elements.yAxis.value = defaultYAxis;
  populateDistributionMetric();

  const neighborhoods = [...new Set(
    features.map(({ properties }) => properties.bairro_referencia).filter(Boolean),
  )].sort((left, right) => left.localeCompare(right, "pt-BR"));
  neighborhoods.forEach((name) => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    elements.neighborhood.append(option);
  });

  const priorities = [...new Set(
    features.map(({ properties }) => properties.nivel_prioridade).filter(Boolean),
  )].sort((left, right) => left.localeCompare(right, "pt-BR"));
  elements.priorityField.hidden = priorities.length === 0;
  priorities.forEach((priority) => {
    const option = document.createElement("option");
    option.value = priority;
    option.textContent = priority;
    elements.priority.append(option);
  });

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
  elements.clusterField.hidden = clusters.size === 0;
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
      elements.cluster.append(option);
    });
}

async function loadChartGeoJSON() {
  let missingDashboardFields = [];
  for (const source of window.POA_DATA_CONFIG.zones) {
    const response = await fetch(source);
    if (response.status === 404) continue;
    if (!response.ok) {
      throw new Error(`O servidor respondeu ${response.status} ao abrir ${source}.`);
    }
    const payload = await response.json();
    if (payload.type !== "FeatureCollection" || !Array.isArray(payload.features) || !payload.features.length) {
      throw new Error(`O arquivo ${source} não contém uma FeatureCollection GeoJSON válida.`);
    }
    const properties = payload.features[0].properties;
    missingDashboardFields = REQUIRED_DASHBOARD_FIELDS.filter(
      (field) => !Object.hasOwn(properties, field),
    );
    if (missingDashboardFields.length) continue;
    return { features: payload.features, source };
  }
  if (missingDashboardFields.length) {
    throw new Error(`Os GeoJSONs disponíveis não contêm os campos necessários ao painel: ${missingDashboardFields.join(", ")}.`);
  }
  throw new Error(`Nenhum GeoJSON foi encontrado. Arquivos verificados: ${window.POA_DATA_CONFIG.zones.join(", ")}.`);
}

async function startDashboard() {
  try {
    const { features, source } = await loadChartGeoJSON();
    allFeatures = features;
    populateControls(allFeatures);
    initializeChartCatalog();
    const isFinalModel = source.includes("mapa_prioridade_poa.geojson");
    elements.status.querySelector("span:last-child").textContent = isFinalModel
      ? COPY.modelStatus.replace("{count}", formatInteger.format(features.length))
      : COPY.goldStatus.replace("{count}", formatInteger.format(features.length));
    elements.footerNote.textContent = elements.status.querySelector("span:last-child").textContent;
    elements.status.classList.add("is-ready");

    elements.neighborhood.addEventListener("change", renderDashboard);
    elements.priority.addEventListener("change", renderDashboard);
    elements.cluster.addEventListener("change", renderDashboard);
    elements.distributionMetric.addEventListener("change", renderDashboard);
    elements.xAxis.addEventListener("change", renderDashboard);
    elements.yAxis.addEventListener("change", renderDashboard);
    elements.chartType.addEventListener("change", renderDashboard);
    elements.reset.addEventListener("click", () => {
      elements.xAxis.value = defaultXAxis;
      elements.yAxis.value = defaultYAxis;
      elements.chartType.value = "scatter";
      renderDashboard();
    });
    renderDashboard();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    elements.status.querySelector("span:last-child").textContent = `${COPY.chartLoadFailed} ${message}`;
    elements.status.setAttribute("role", "alert");
  }
}

startDashboard();

const DATA_SOURCES = [
  "./public/data/modelos.json",
  "./public/data/demo/modelos.json",
];
const EXPERIMENT_LABELS = {
  "01_clusterizacao_pilares": "Clusterização dos pilares",
  "02_assertividade_externa_risco": "Validação externa de risco",
  "03_rf_explicativo_clusters": "RF explicativo dos clusters",
  "Projeto_2_Segmentacao_Cicloviaria_POA": "Segmentação cicloviária de Porto Alegre",
};
const EXPERIMENT_ORDER = Object.keys(EXPERIMENT_LABELS);
const PILLAR_LABELS = {
  "indice_gravidade_total": "Gravidade de acidentes",
  "qtd_acidentes_ciclistas": "Acidentes com ciclistas",
  "velocidade_media_vias_kmh": "Velocidade média das vias",
  "score_fluxo_motorizado": "Fluxo motorizado",
  "indice_vulnerabilidade_social": "Vulnerabilidade social",
  "distancia_ciclovia_km": "Distância até ciclovia",
  "qtd_paradas_terminais_tp": "Paradas de transporte",
  "qtd_polos_geradores": "Polos geradores",
  "comercios_por_km2_bairro": "Comércios por km²",
  "km_ciclovias_existentes": "Ciclovias existentes",
  "pct_area_verde": "Área verde",
  "declividade_media_pct": "Declividade média",
};
const formatInteger = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const formatDecimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const formatPercent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });
const elements = {
  status: document.getElementById("modelsDataStatus"),
  notice: document.getElementById("modelsDemoNotice"),
  experimentCount: document.getElementById("modelsExperimentCount"),
  runCount: document.getElementById("modelsRunCount"),
  algorithmCount: document.getElementById("modelsAlgorithmCount"),
  generatedAt: document.getElementById("modelsGeneratedAt"),
  runsTable: document.getElementById("modelsRunsTable"),
  clusterSelect: document.getElementById("clusterRunSelect"),
  clusterProfiles: document.getElementById("clusterProfiles"),
  rfProfiles: document.getElementById("rfProfiles"),
  error: document.getElementById("modelsLoadError"),
  errorMessage: document.getElementById("modelsLoadErrorMessage"),
};

let summary;
let profileRuns = [];

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function getRuns() {
  return summary.experiments.flatMap((experiment) =>
    experiment.runs.map((run) => ({
      ...run,
      experiment: experiment.name,
      experimentLabel: EXPERIMENT_LABELS[experiment.name] || experiment.name,
    })),
  ).sort((left, right) => (left.start_time || "").localeCompare(right.start_time || ""));
}

function getAlgorithm(run) {
  return run.params.algorithm || run.params.algoritmo || run.params.model || "Não informado";
}

function formatDate(value, includeTime = false) {
  if (!value) return "Data não registrada";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Data inválida";
  return new Intl.DateTimeFormat("pt-BR", includeTime
    ? { dateStyle: "short", timeStyle: "short" }
    : { dateStyle: "medium" }).format(date);
}

function setStatus(source, generatedAt) {
  const isDemo = source === "demo";
  const label = isDemo ? "Demonstração · valores fictícios" : "MLflow · resumo exportado";
  elements.status.querySelector("span:last-child").textContent = label;
  elements.status.classList.toggle("is-demo", isDemo);
  elements.status.classList.add("is-ready");
  elements.notice.hidden = !isDemo;

  elements.generatedAt.dateTime = generatedAt || "";
  elements.generatedAt.textContent = formatDate(generatedAt, true);
}

function updateOverview(experiments, runs) {
  const algorithms = new Set(runs.map(getAlgorithm).filter((name) => name !== "Não informado"));
  elements.experimentCount.textContent = formatInteger.format(
    experiments.filter((experiment) => experiment.runs.length > 0).length,
  );
  elements.runCount.textContent = formatInteger.format(runs.length);
  elements.algorithmCount.textContent = formatInteger.format(algorithms.size);
}

function metricText(value) {
  return typeof value === "number" && Number.isFinite(value) ? formatDecimal.format(value) : "—";
}

function statusLabel(status) {
  return {
    FINISHED: "Concluída",
    FAILED: "Falhou",
    RUNNING: "Em execução",
    KILLED: "Interrompida",
  }[status] || status || "Sem estado";
}

function renderRuns(runs) {
  elements.runsTable.replaceChildren();
  if (!runs.length) {
    const row = makeElement("tr");
    const cell = makeElement("td", "empty-table-cell", "Nenhuma execução registrada para os experimentos.");
    cell.colSpan = 7;
    row.append(cell);
    elements.runsTable.append(row);
    return;
  }

  [...runs].reverse().forEach((run) => {
    const row = makeElement("tr");
    const nameCell = makeElement("td");
    const name = makeElement("span", "run-name", run.name || run.run_id);
    name.append(makeElement("small", "", `${run.experimentLabel} · ${formatDate(run.start_time, true)}`));
    nameCell.append(name);

    const paramsCell = makeElement("td");
    const params = Object.entries(run.params)
      .filter(([key]) => !["algorithm", "algoritmo", "model"].includes(key))
      .map(([key, value]) => `${key}=${value}`);
    paramsCell.append(makeElement("span", "run-params", `${getAlgorithm(run)}${params.length ? ` · ${params.join(" · ")}` : ""}`));

    const metrics = run.metrics || {};
    const valueFor = (keys) => metricText(keys.map((key) => metrics[key]).find((value) => value != null));
    const cells = [
      valueFor(["silhouette_score", "silhouette"]),
      valueFor(["davies_bouldin_score", "davies_bouldin"]),
      valueFor(["calinski_harabasz_score", "calinski_harabasz"]),
      valueFor(["inertia"]),
    ].map((value) => makeElement("td", "", value));
    const statusCell = makeElement("td");
    const status = makeElement("span", `run-status ${run.status === "FAILED" ? "is-failed" : run.status === "RUNNING" ? "is-running" : ""}`, statusLabel(run.status));
    statusCell.append(status);
    row.append(nameCell, paramsCell, ...cells, statusCell);
    elements.runsTable.append(row);
  });
}

function renderClusterProfiles(run) {
  elements.clusterProfiles.replaceChildren();
  const clusters = run?.clusters || [];
  if (!clusters.length) {
    elements.clusterProfiles.append(makeElement("p", "empty-state", "Esta execução não contém perfis de cluster publicados."));
    return;
  }

  clusters.forEach((cluster) => {
    const card = makeElement("article", "cluster-item");
    const heading = makeElement("div", "cluster-card-heading");
    const title = makeElement("div");
    title.append(
      makeElement("h3", "", cluster.name || `Cluster ${cluster.cluster_id}`),
      makeElement("small", "", `ID ${cluster.cluster_id}`),
    );
    heading.append(title, makeElement("span", "cluster-count", cluster.count == null ? "Contagem não informada" : `${formatInteger.format(cluster.count)} zonas`));
    card.append(heading);

    const profileRows = makeElement("div", "profile-rows");
    const entries = Object.entries(cluster.profile || {});
    if (!entries.length) {
      profileRows.append(makeElement("p", "empty-state", "Perfil médio não publicado para este grupo."));
    } else {
      entries.forEach(([label, rawValue]) => {
        if (typeof rawValue !== "number" || !Number.isFinite(rawValue)) return;
        const value = Math.min(1, Math.max(0, rawValue));
        const row = makeElement("div", "profile-row");
        const valueLabel = makeElement("span", "profile-label");
        valueLabel.append(makeElement("span", "", label), makeElement("output", "", formatPercent.format(rawValue)));
        const meter = makeElement("progress");
        meter.max = 1;
        meter.value = value;
        meter.setAttribute("aria-label", `${label}: ${formatPercent.format(rawValue)}`);
        row.append(valueLabel, meter);
        profileRows.append(row);
      });
    }
    card.append(profileRows);
    elements.clusterProfiles.append(card);
  });
}

function renderProfileSelector(runs) {
  profileRuns = runs.filter((run) =>
    run.experiment === "01_clusterizacao_pilares"
    && run.clusters.some((cluster) => Object.keys(cluster.profile || {}).length > 0),
  ).reverse();
  elements.clusterSelect.replaceChildren();

  if (!profileRuns.length) {
    elements.clusterSelect.disabled = true;
    elements.clusterSelect.append(new Option("Nenhum perfil disponível", ""));
    renderClusterProfiles(null);
    return;
  }

  elements.clusterSelect.disabled = false;
  profileRuns.forEach((run, index) => {
    const label = `${run.name} · ${formatDate(run.start_time)}`;
    elements.clusterSelect.append(new Option(label, String(index)));
  });
  elements.clusterSelect.value = "0";
  renderClusterProfiles(profileRuns[0]);
}

function renderRfProfiles(runs) {
  elements.rfProfiles.replaceChildren();
  const rfRuns = runs.filter((run) => run.experiment === "03_rf_explicativo_clusters").reverse();
  const clusters = rfRuns.flatMap((run) => run.clusters || [])
    .filter((cluster) => cluster.feature_importance?.length);
  if (!clusters.length) {
    elements.rfProfiles.append(makeElement("p", "empty-state", "Importâncias por cluster serão exibidas quando houver artefato de explicabilidade publicado."));
    return;
  }

  clusters.forEach((cluster) => {
    const card = makeElement("article", "rf-item");
    card.append(makeElement("h3", "", cluster.name || `Cluster ${cluster.cluster_id}`));
    const list = makeElement("ol", "importance-list");
    cluster.feature_importance.slice(0, 5).forEach(({ feature, importance }) => {
      const item = makeElement("li");
      const label = PILLAR_LABELS[feature] || feature;
      item.append(makeElement("span", "", label), makeElement("strong", "", metricText(importance)));
      list.append(item);
    });
    card.append(list);
    elements.rfProfiles.append(card);
  });
}

function showLoadError(error) {
  elements.errorMessage.textContent = error instanceof Error ? error.message : String(error);
  elements.error.hidden = false;
  elements.status.classList.remove("is-ready");
  elements.status.querySelector("span:last-child").textContent = "Dados indisponíveis";
  elements.runsTable.replaceChildren();
  const row = makeElement("tr");
  const cell = makeElement("td", "", "Não foi possível ler o arquivo de resumo.");
  cell.colSpan = 7;
  row.append(cell);
  elements.runsTable.append(row);
  elements.clusterProfiles.replaceChildren(makeElement("p", "empty-state", "Perfis indisponíveis."));
  elements.rfProfiles.replaceChildren(makeElement("p", "empty-state", "Explicações indisponíveis."));
}

async function loadSummary() {
  let payload;
  for (const source of DATA_SOURCES) {
    const response = await fetch(source);
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`O servidor respondeu ${response.status} ao abrir ${source}.`);
    payload = await response.json();
    break;
  }
  if (!payload) throw new Error(`Nenhum resumo foi encontrado: ${DATA_SOURCES.join(", ")}.`);
  if (payload.schema_version !== 1 || !["demo", "mlflow"].includes(payload.source) || !Array.isArray(payload.experiments)) {
    throw new Error("O arquivo não corresponde ao contrato de resumo de modelos v1.");
  }
  summary = payload;
  const runs = getRuns();
  setStatus(payload.source, payload.generated_at);
  updateOverview(payload.experiments, runs);
  renderRuns(runs);
  renderProfileSelector(runs);
  renderRfProfiles(runs);
}

elements.clusterSelect.addEventListener("change", () => {
  const selectedRun = profileRuns[Number(elements.clusterSelect.value)];
  renderClusterProfiles(selectedRun);
});

loadSummary().catch(showLoadError);
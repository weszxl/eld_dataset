"""Gera e abre um mapa web interativo simples para explorar os hexágonos do dataset.

Uso:
    .venv/bin/python -m src.pipeline.preview_map
    .venv/bin/python -m src.pipeline.preview_map --no-open
    .venv/bin/python -m src.pipeline.preview_map --input data/4_gold/mapa_prioridade_poa.geojson

Saída:
    - data/4_gold/preview_dataset.html (autocontido; ignorado pelo .gitignore)
"""

from __future__ import annotations

import argparse
import json
import webbrowser
from pathlib import Path

import geopandas as gpd

ROOT = Path(__file__).resolve().parents[2]
GOLD = ROOT / "data" / "4_gold"
DEFAULT_INPUT = GOLD / "dataset_zonas_poa.gpkg"
FALLBACK_INPUT = GOLD / "tabela_mestra_zonas_poa.geojson"
DEFAULT_OUTPUT = GOLD / "preview_dataset.html"

CRS_METRIC = "EPSG:31982"
CRS_WEB = "EPSG:4326"

# Métricas disponíveis no seletor do mapa (mostra automaticamente apenas as que existirem no arquivo)
METRIC_CATALOG: list[tuple[str, str]] = [
    ("score_prioridade", "Score de Prioridade (ML, 0–100)"),
    ("indice_gravidade_total", "Gravidade de Acidentes (Pilar 1)"),
    ("qtd_acidentes_ciclistas", "Qtd. Acidentes com Ciclistas (Pilar 1)"),
    ("velocidade_media_vias_kmh", "Velocidade Média das Vias km/h (Pilar 1)"),
    ("densidade_cruzamentos_km2", "Densidade de Cruzamentos / km² (Pilar 1)"),
    ("score_fluxo_motorizado", "Score de Fluxo Motorizado (Pilar 1)"),
    ("indice_vulnerabilidade_social", "Vulnerabilidade Social 0–1 (Pilar 2)"),
    ("populacao_total", "População Total (Pilar 2)"),
    ("densidade_hab_km2", "Densidade Habitacional / km² (Pilar 2)"),
    ("renda_mediana_resp", "Renda Mediana Responsável R$ (Pilar 2)"),
    ("pct_area_fcu", "% Área em FCU (Pilar 2)"),
    ("pct_idosos", "% Idosos 60+ (Pilar 2)"),
    ("qtd_paradas_terminais_tp", "Paradas e Terminais TP (Pilar 3)"),
    ("qtd_polos_geradores", "Polos Geradores Totais (Pilar 2/5)"),
    ("comercios_por_km2_bairro", "Comércios / km² no Bairro (Pilar 5)"),
    ("km_ciclovias_existentes", "Ciclovias Existentes km (Pilar 1/6)"),
    ("distancia_ciclovia_km", "Distância até Ciclovia km (Pilar 6)"),
    ("declividade_media_pct_imputada", "Declividade Média Imputada % — IDW (Pilar 4/5)"),
    ("declividade_media_pct", "Declividade Média Original % (Pilar 4/5)"),
    ("pct_area_verde", "% Área Verde (Pilar 4)"),
]

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mapa Interativo — Priorização de Ciclovias POA</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { display: flex; height: 100vh; overflow: hidden; background: #0f172a; color: #0f172a; }
    #sidebar {
      width: 340px; background: #ffffff; border-right: 1px solid #e2e8f0;
      padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; z-index: 1000;
    }
    #map { flex: 1; height: 100vh; }
    h1 { font-size: 16px; font-weight: 700; color: #0f172a; }
    .sub { font-size: 12px; color: #64748b; margin-top: 2px; }
    .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; }
    label { display: block; font-size: 12px; font-weight: 600; color: #334155; margin-bottom: 5px; }
    select {
      width: 100%; padding: 7px 8px; border-radius: 6px; border: 1px solid #cbd5e1;
      background: #fff; font-size: 13px; color: #0f172a; margin-bottom: 10px;
    }
    .check { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: #334155; margin-top: 6px; cursor: pointer; }
    .kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; }
    .kpi-val { font-size: 16px; font-weight: 700; color: #0f172a; }
    .kpi-lbl { font-size: 11px; color: #64748b; }
    .legend-bar { height: 10px; border-radius: 4px; background: linear-gradient(90deg, #ffffcc, #fd8d3c, #bd0026); margin: 6px 0; }
    .legend-labels { display: flex; justify-content: space-between; font-size: 11px; color: #475569; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; }
    .badge-ok { background: #dcfce7; color: #166534; }
    .badge-hill { background: #e2e8f0; color: #334155; }
    .badge-off { background: #f1f5f9; color: #64748b; }
    .detail-grid { display: grid; grid-template-columns: 1fr auto; gap: 5px 10px; font-size: 12px; margin-top: 8px; }
    .detail-k { color: #64748b; }
    .detail-v { font-weight: 600; color: #0f172a; text-align: right; }
    .hint { font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <aside id="sidebar">
    <div>
      <h1>Ciclovias POA — Preview Gold</h1>
      <div class="sub">Hexágonos terrestres (R = 250 m · 3.166 zonas)</div>
    </div>

    <div class="card">
      <label for="metricSelect">Colorir mapa por:</label>
      <select id="metricSelect"></select>

      <label for="bairroSelect">Filtrar bairro:</label>
      <select id="bairroSelect"><option value="__ALL__">Todos os bairros (94)</option></select>

      <label class="check"><input type="checkbox" id="chkZeroCiclo" /> Somente zonas sem ciclovia (0 km)</label>
      <label class="check"><input type="checkbox" id="chkHideRural" /> Ocultar zonas rurais</label>
      <label class="check"><input type="checkbox" id="chkShowInviable" checked /> Mostrar morros inviáveis (&gt; 8%)</label>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="kpi-val" id="kpiZones">-</div><div class="kpi-lbl">Zonas exibidas</div></div>
      <div class="kpi"><div class="kpi-val" id="kpiPop">-</div><div class="kpi-lbl">População (hab)</div></div>
      <div class="kpi"><div class="kpi-val" id="kpiAcid">-</div><div class="kpi-lbl">Acidentes</div></div>
      <div class="kpi"><div class="kpi-val" id="kpiStops">-</div><div class="kpi-lbl">Paradas TP</div></div>
    </div>

    <div class="card">
      <label id="legendTitle">Escala da métrica</label>
      <div class="legend-bar"></div>
      <div class="legend-labels"><span id="legMin">0</span><span id="legMid">-</span><span id="legMax">-</span></div>
      <div class="hint" style="margin-top:6px;">Cinza escuro: inviável por relevo (&gt; 8%). Sem preenchimento: sem dado.</div>
    </div>

    <div class="card" id="detailCard">
      <label>Detalhes da Zona</label>
      <div class="hint">Clique em qualquer hexágono no mapa para inspecionar os indicadores dos 6 pilares.</div>
    </div>
  </aside>

  <div id="map"></div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const GEOJSON_DATA = __GEOJSON_DATA__;
    const METRICS = __METRICS_JSON__;

    const map = L.map("map", { preferCanvas: true }).setView([-30.05, -51.18], 12);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap &copy; CARTO"
    }).addTo(map);

    const metricSelect = document.getElementById("metricSelect");
    const bairroSelect = document.getElementById("bairroSelect");
    const chkZeroCiclo = document.getElementById("chkZeroCiclo");
    const chkHideRural = document.getElementById("chkHideRural");
    const chkShowInviable = document.getElementById("chkShowInviable");

    METRICS.forEach(([key, label]) => {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = label;
      metricSelect.appendChild(opt);
    });

    const bairros = [...new Set(GEOJSON_DATA.features.map(f => f.properties.bairro_referencia))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    bairros.forEach(b => {
      const opt = document.createElement("option");
      opt.value = b;
      opt.textContent = b;
      bairroSelect.appendChild(opt);
    });

    const COLORS = ["#ffffcc", "#ffeda0", "#fed976", "#feb24c", "#fd8d3c", "#fc4e2a", "#e31a1c", "#bd0026"];
    function getColor(val, minV, maxV) {
      if (val === null || val === undefined || Number.isNaN(val)) return "#f1f5f9";
      if (maxV <= minV) return COLORS[0];
      const t = Math.max(0, Math.min(1, (val - minV) / (maxV - minV)));
      const idx = Math.min(COLORS.length - 1, Math.floor(t * COLORS.length));
      return COLORS[idx];
    }

    function fmt(v, dec = 1) {
      if (v === null || v === undefined || Number.isNaN(v)) return "N/D";
      return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: dec });
    }

    function renderDetail(p) {
      const badge = p.viavel_ml
        ? '<span class="badge badge-ok">Viável ML</span>'
        : (p.inviavel_relevo ? '<span class="badge badge-hill">Inviável - Relevo &gt; 8%</span>' : '<span class="badge badge-off">Sem Malha Viária</span>');

      const extraMl = p.score_prioridade !== undefined
        ? `<div class="detail-k">Score Prioridade</div><div class="detail-v">${fmt(p.score_prioridade, 1)} (${p.nivel_prioridade || "-"})</div>
           <div class="detail-k">Perfil</div><div class="detail-v">${p.perfil_zona || "-"}</div>`
        : "";

      document.getElementById("detailCard").innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <strong>${p.id_zona} · ${p.bairro_referencia}</strong>${badge}
        </div>
        <div class="detail-grid">
          ${extraMl}
          <div class="detail-k">Acidentes / Gravidade</div><div class="detail-v">${fmt(p.qtd_acidentes_ciclistas, 0)} / ${fmt(p.indice_gravidade_total, 0)}</div>
          <div class="detail-k">Velocidade / Fluxo</div><div class="detail-v">${fmt(p.velocidade_media_vias_kmh, 1)} km/h · ${fmt(p.score_fluxo_motorizado, 2)}</div>
          <div class="detail-k">População / Densidade</div><div class="detail-v">${fmt(p.populacao_total, 0)} hab · ${fmt(p.densidade_hab_km2, 0)}/km²</div>
          <div class="detail-k">Renda / Vulnerab.</div><div class="detail-v">R$ ${fmt(p.renda_mediana_resp, 0)} · ${fmt(p.indice_vulnerabilidade_social, 2)}</div>
          <div class="detail-k">% FCU / % Idosos</div><div class="detail-v">${fmt(p.pct_area_fcu, 1)}% · ${fmt(p.pct_idosos, 1)}%</div>
          <div class="detail-k">Paradas TP / Polos</div><div class="detail-v">${fmt(p.qtd_paradas_terminais_tp, 0)} · ${fmt(p.qtd_polos_geradores, 0)}</div>
          <div class="detail-k">Ciclovias / Distância</div><div class="detail-v">${fmt(p.km_ciclovias_existentes, 2)} km · ${fmt(p.distancia_ciclovia_km, 2)} km</div>
          <div class="detail-k">Declividade / Verde</div><div class="detail-v">${fmt(p.declividade_media_pct, 2)}% · ${fmt(p.pct_area_verde, 1)}%</div>
        </div>`;
    }

    let currentLayer = null;
    let selectedLayer = null;

    function updateMap(fitToBairro = false) {
      const metric = metricSelect.value;
      const bairro = bairroSelect.value;
      const onlyZeroCiclo = chkZeroCiclo.checked;
      const hideRural = chkHideRural.checked;
      const showInviable = chkShowInviable.checked;

      const filtered = GEOJSON_DATA.features.filter(f => {
        const p = f.properties;
        if (!p.viavel_ml && !(showInviable && p.inviavel_relevo)) return false;
        if (bairro !== "__ALL__" && p.bairro_referencia !== bairro) return false;
        if (onlyZeroCiclo && (p.km_ciclovias_existentes || 0) > 0) return false;
        if (hideRural && p.is_rural) return false;
        return true;
      });

      const vals = filtered
        .filter(f => f.properties.viavel_ml)
        .map(f => f.properties[metric])
        .filter(v => v !== null && v !== undefined && !Number.isNaN(v))
        .sort((a, b) => a - b);

      const minV = vals.length ? vals[0] : 0;
      // Usa P98 como teto visual para outliers extremos não esmagarem a paleta
      const maxV = vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.98))] : 1;

      document.getElementById("legMin").textContent = fmt(minV, 2);
      document.getElementById("legMid").textContent = fmt((minV + maxV) / 2, 2);
      document.getElementById("legMax").textContent = fmt(maxV, 2) + "+";

      let popSum = 0, acidSum = 0, stopSum = 0;
      filtered.forEach(f => {
        popSum += f.properties.populacao_total || 0;
        acidSum += f.properties.qtd_acidentes_ciclistas || 0;
        stopSum += f.properties.qtd_paradas_terminais_tp || 0;
      });
      document.getElementById("kpiZones").textContent = filtered.length.toLocaleString("pt-BR");
      document.getElementById("kpiPop").textContent = Math.round(popSum).toLocaleString("pt-BR");
      document.getElementById("kpiAcid").textContent = Math.round(acidSum).toLocaleString("pt-BR");
      document.getElementById("kpiStops").textContent = Math.round(stopSum).toLocaleString("pt-BR");

      if (currentLayer) map.removeLayer(currentLayer);
      selectedLayer = null;

      currentLayer = L.geoJSON({ type: "FeatureCollection", features: filtered }, {
        style: f => {
          const p = f.properties;
          if (p.inviavel_relevo) {
            return { fillColor: "#475569", color: "#334155", weight: 0.6, fillOpacity: 0.65 };
          }
          return {
            fillColor: getColor(p[metric], minV, maxV),
            color: "#334155",
            weight: 0.4,
            fillOpacity: 0.72
          };
        },
        onEachFeature: (feature, layer) => {
          const p = feature.properties;
          layer.bindTooltip(
            `<strong>${p.id_zona} · ${p.bairro_referencia}</strong><br/>${metric}: <b>${fmt(p[metric], 2)}</b>`,
            { sticky: true }
          );
          layer.on("click", () => {
            if (selectedLayer) currentLayer.resetStyle(selectedLayer);
            selectedLayer = layer;
            layer.setStyle({ weight: 2.2, color: "#0f172a" });
            renderDetail(p);
          });
        }
      }).addTo(map);

      if (fitToBairro && filtered.length > 0) {
        map.fitBounds(currentLayer.getBounds(), { padding: [25, 25] });
      }
    }

    metricSelect.addEventListener("change", () => updateMap(false));
    bairroSelect.addEventListener("change", () => updateMap(true));
    chkZeroCiclo.addEventListener("change", () => updateMap(false));
    chkHideRural.addEventListener("change", () => updateMap(false));
    chkShowInviable.addEventListener("change", () => updateMap(false));

    updateMap(false);
  </script>
</body>
</html>
"""


def build_preview_html(
    input_path: Path,
    output_path: Path,
    simplify_m: float = 8.0,
) -> Path:
    """Gera o HTML interativo autocontido com seletor de métricas e filtros."""
    if not input_path.exists():
        raise FileNotFoundError(
            f"Arquivo de entrada não encontrado: {input_path}. "
            "Execute 'python -m src.pipeline.aggregate_pillars' primeiro."
        )

    gdf = gpd.read_file(input_path)
    if gdf.crs is None:
        gdf = gdf.set_crs(CRS_WEB)

    # Simplifica suavemente (8 m em UTM) para deixar o HTML leve e rápido no navegador
    gdf_m = gdf.to_crs(CRS_METRIC)
    gdf_m["geometry"] = gdf_m.geometry.simplify(simplify_m, preserve_topology=True)
    gdf_web = gdf_m.to_crs(CRS_WEB)

    # Filtra apenas zonas com vias ou morros inviáveis para manter o navegador super fluido
    if "viavel_ml" in gdf_web.columns and "inviavel_relevo" in gdf_web.columns:
        gdf_web = gdf_web.loc[gdf_web["viavel_ml"] | gdf_web["inviavel_relevo"]].copy()

    available_metrics = [(k, lbl) for k, lbl in METRIC_CATALOG if k in gdf_web.columns]
    geojson_str = gdf_web.to_json(drop_id=True, ensure_ascii=False)

    html = HTML_TEMPLATE.replace("__GEOJSON_DATA__", geojson_str).replace(
        "__METRICS_JSON__", json.dumps(available_metrics, ensure_ascii=False)
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(html, encoding="utf-8")
    return output_path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Gera e abre o mapa web interativo dos hexágonos de Porto Alegre."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=DEFAULT_INPUT if DEFAULT_INPUT.exists() else FALLBACK_INPUT,
        help="Caminho do GPKG ou GeoJSON (padrão: data/4_gold/dataset_zonas_poa.gpkg).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Caminho do HTML gerado (padrão: data/4_gold/preview_dataset.html).",
    )
    parser.add_argument(
        "--no-open",
        action="store_true",
        help="Gera o HTML sem abrir automaticamente o navegador.",
    )
    args = parser.parse_args()

    out = build_preview_html(args.input, args.output)
    size_mb = out.stat().st_size / (1024 * 1024)
    print(f"Mapa interativo gerado: {out} ({size_mb:.2f} MB)")
    if not args.no_open:
        webbrowser.open(out.resolve().as_uri())


if __name__ == "__main__":
    main()

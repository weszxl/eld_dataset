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

function createChartDemoFeatures() {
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

window.CHART_DEMO_FEATURES = createChartDemoFeatures();

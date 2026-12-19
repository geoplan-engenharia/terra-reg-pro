# Roadmap

## Pendências para ver depois

- [ ] **Segurança — `spatial_ref_sys` gravável por anon/authenticated.** A tabela do PostGIS pertence a
  `supabase_admin`; o `REVOKE` da migration 0010 foi ignorado. Pedir ao suporte da Lovable para revogar
  INSERT/UPDATE/DELETE/TRUNCATE de `anon` e `authenticated` em `public.spatial_ref_sys` (risco: vandalismo
  que quebra o mapa; não expõe dados de clientes).
- [ ] Segurança — marcar como "ignorar" o achado informativo de `search_properties` (EXECUTE format): a
  entrada só passa se casar com o formato de código CAR e vai com `%L`. Os 3 avisos de
  `st_estimatedextent` são funções do PostGIS (supabase_admin), sem ação possível.
- [ ] Mapa: versões simplificadas dos polígonos para escalas regionais (níveis 8–10), no lugar dos pontos
  agregados (exige mudar `get_vector_tile_bin`).
- [ ] Matrículas do GeoMart: conversa a retomar com o usuário (termos de uso proíbem extração; avaliar
  parceria/licença).
- [ ] Imagem de satélite do Google (Map Tiles API oficial, chave paga) como opção de mapa base.
- [ ] Crédito rural: atualizar periodicamente (o BCB publica mensalmente; operações vencem). Reimportar = limpar a camada
  e rodar o script na página do BCB de novo (o servidor do GeoTerra é barrado pelo BCB com HTTP 403).
- [ ] Novas bases: SNCI (certificações antigas do INCRA),
  outros estados (CAR + SIGEF; usuário decidiu em 18/12 ficar só em PR e AC por enquanto), DETER Cerrado.
- [ ] Finalização de importações grandes estoura o tempo do banco (`finalize_layer_import`): manter
  `feature_count`/`extent` incrementais para não depender de contagem total.
- [ ] Importações ainda rodam no navegador; avaliar execução no servidor (plano pago do Cloudflare Workers).
- [ ] Banco no plano Mini desde 17/12. Reavaliar (Mini x Small) quando houver clientes ou mais estados.

## Feito

- [x] 19/12: crédito rural do PR importado — só operações VIGENTES (vencimento ≥ data da importação), anos 2013–2026:
  443 mil operações, 236.425 glebas (16.655 reúnem operações de anos diferentes), município preenchido pelo CAR
  (6 mil sem CAR por baixo ficaram sem município). Feito pelo navegador na página de dados abertos do BCB, com código de
  uso único na execução (integration_jobs.storage_path, já apagado). Banco foi para ~4,7 GB.

- [x] 18/12: foco só no PR. Outorgas federais da ANA (922 no PR). Mapa desenha pontos (outorgas) ao aproximar e
  ficha própria de outorga. Lista de municípios por cima do quadro de camadas.
- [x] 18/12: crédito rural pelo SICOR (Banco Central): provedor "bcb-sicor-credito-rural" (anos 2025–2026), o navegador
  lê os arquivos do BCB pela rota /api/public/sicor-file e grava as glebas (desenhos repetidos viram uma feição com
  todas as operações). Ficha própria da gleba. PR 2025: ~160 mil operações, ~100 mil com gleba.

- [x] Embargos IBAMA AC: os 35 que faltam (de 4.230) não têm polígono na própria base do IBAMA (conferido em 18/12).
- [x] Provedor novo "INPE — PRODES Amazônia Legal" (prodes-legal-amz:yearly_deforestation); importação do AC em 18/12.

- [x] Diagnose preview tile logs and document the route's silent error paths.
- [x] Assess database pressure, compare costs, and save the evidence report.
- [x] Resize from Tiny to Mini through the approval card.
- [x] Migration 0010: escrita só com acesso ativo (RLS restritiva) e checagem nas funções de importar/monitorar.
- [ ] Verify recovery and query/resource metrics — waiting for Lovable Cloud startup to finish.
- [ ] Test a tile with a real super-admin session — waiting for an authorized session; no test user was created.

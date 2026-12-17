-- =====================================================================
-- 0008 — Desempenho da busca e da ficha do imóvel
--   * busca por CAR usa o índice (antes lia a tabela inteira: 7,7 s no AC)
--   * busca por certificação sem função sobre a coluna (usa o índice)
--   * ficha do imóvel com um único filtro espacial indexável
-- =====================================================================
CREATE INDEX IF NOT EXISTS idx_dlf_external_id_pattern
  ON public.data_layer_features (external_id text_pattern_ops);

CREATE OR REPLACE FUNCTION public._intel_core(_subj geometry, _exclude uuid DEFAULT NULL, _include_hidden boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  s geometry;
  s_area numeric;
  s_buf geometry;      -- envelope de busca dos vizinhos (~30 m)
  s_center geometry;
  v_fund jsonb; v_car jsonb; v_restr jsonb; v_cred jsonb; v_outo jsonb; v_conf jsonb; v_cands jsonb;
  own jsonb;
BEGIN
  s := ST_CollectionExtract(ST_MakeValid(_subj), 3);
  IF s IS NULL OR ST_IsEmpty(s) THEN
    RETURN jsonb_build_object('error', 'Geometria do imóvel inválida ou não poligonal');
  END IF;
  s_area := ST_Area(s::geography) / 10000.0;
  s_buf := ST_Expand(s, 0.0004);
  s_center := ST_PointOnSurface(s);

  -- a própria feição (quando a ficha parte de um CAR/SIGEF)
  SELECT jsonb_build_object('feature_id', f.id, 'kind', l.kind, 'layer', l.name, 'external_id', f.external_id,
           'matriculas', to_jsonb(f.matriculas), 'ccir', f.ccir, 'certificacao', f.certificacao,
           'denominacao', f.denominacao, 'status', f.status_label, 'area_ha', f.area_ha,
           'municipio', f.municipality, 'uf', f.uf, 'properties', f.properties_json)
  INTO own
  FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
  WHERE f.id = _exclude;

  -- interseções com todas as camadas, numa passada
  CREATE TEMP TABLE IF NOT EXISTS _intel_hits (
    feature_id uuid, layer_id uuid, kind text, layer_name text, color text,
    external_id text, matriculas text[], ccir text, certificacao text, denominacao text,
    status_label text, municipality text, uf text, area_ha numeric, props jsonb,
    inter_ha numeric, feat_ha numeric, dist_m numeric, geom geometry
  ) ON COMMIT DROP;
  TRUNCATE _intel_hits;

  INSERT INTO _intel_hits
  SELECT f.id, l.id, l.kind, l.name, l.color, f.external_id, f.matriculas, f.ccir, f.certificacao,
         f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha, f.properties_json,
         CASE WHEN ST_Dimension(f.geometry) = 2 AND ST_Intersects(f.geometry, s)
              THEN ST_Area(ST_Intersection(ST_MakeValid(f.geometry), s)::geography) / 10000.0 ELSE 0 END,
         CASE WHEN ST_Dimension(f.geometry) = 2 THEN ST_Area(f.geometry::geography) / 10000.0 ELSE NULL END,
         CASE WHEN ST_Intersects(f.geometry, s) THEN 0 ELSE ST_Distance(f.geometry::geography, s::geography) END,
         f.geometry
  FROM public.data_layer_features f
  JOIN public.data_layers l ON l.id = f.layer_id
  WHERE l.status = 'ativa'
    AND (l.visible_to_users OR _include_hidden)
    AND f.id IS DISTINCT FROM _exclude
    AND f.geometry IS NOT NULL
    AND f.geometry && ST_Expand(s, 0.02)          -- usa o índice GIST uma vez só
    AND (
      l.kind = 'outorga'
      OR (l.kind IN ('sigef','snci','car') AND f.geometry && s_buf)
      OR (l.kind NOT IN ('outorga','sigef','snci','car') AND f.geometry && s)
    )
  LIMIT 5000;

  -- registros fundiários que se sobrepõem ao imóvel
  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'inter_ha')::numeric DESC), '[]') INTO v_fund FROM (
    SELECT jsonb_build_object('feature_id', feature_id, 'kind', kind, 'layer', layer_name,
      'external_id', external_id, 'matriculas', to_jsonb(matriculas), 'ccir', ccir,
      'certificacao', certificacao, 'denominacao', denominacao, 'status', status_label,
      'area_ha', round(COALESCE(feat_ha, area_ha), 4), 'inter_ha', round(inter_ha, 4),
      'pct_imovel', round(100 * inter_ha / NULLIF(s_area, 0), 1),
      'pct_parcela', round(100 * inter_ha / NULLIF(feat_ha, 0), 1)) AS x
    FROM _intel_hits WHERE kind IN ('sigef','snci') AND inter_ha > 0.0001
  ) q;

  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'inter_ha')::numeric DESC), '[]') INTO v_car FROM (
    SELECT jsonb_build_object('feature_id', feature_id, 'layer', layer_name, 'external_id', external_id,
      'matriculas', to_jsonb(matriculas), 'denominacao', denominacao, 'status', status_label,
      'area_ha', round(COALESCE(area_ha, feat_ha), 4), 'inter_ha', round(inter_ha, 4),
      'pct_imovel', round(100 * inter_ha / NULLIF(s_area, 0), 1),
      'pct_car', round(100 * inter_ha / NULLIF(feat_ha, 0), 1)) AS x
    FROM _intel_hits WHERE kind = 'car' AND inter_ha > 0.0001
  ) q;

  -- candidatos de matrícula, com confiança
  WITH c AS (
    SELECT m AS matricula, 'alta'::text AS conf, 3 AS score, own->>'kind' AS fonte,
           (own->>'feature_id')::uuid AS feature_id, own->>'ccir' AS ccir, own->>'certificacao' AS certificacao,
           own->>'denominacao' AS denominacao, 100::numeric AS pct
    FROM jsonb_array_elements_text(COALESCE(NULLIF(own->'matriculas', 'null'::jsonb), '[]')) m
    WHERE own->>'kind' IN ('sigef','snci')
    UNION ALL
    SELECT m, 'media', 2, 'car', (own->>'feature_id')::uuid, NULL, NULL, own->>'denominacao', 100
    FROM jsonb_array_elements_text(COALESCE(NULLIF(own->'matriculas', 'null'::jsonb), '[]')) m
    WHERE own->>'kind' = 'car'
    UNION ALL
    SELECT unnest(h.matriculas),
      CASE WHEN h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.8 AND h.inter_ha / NULLIF(s_area, 0) >= 0.3 THEN 'alta'
           WHEN h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.5 THEN 'media' ELSE 'baixa' END,
      CASE WHEN h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.8 AND h.inter_ha / NULLIF(s_area, 0) >= 0.3 THEN 3
           WHEN h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.5 THEN 2 ELSE 1 END,
      h.kind, h.feature_id, h.ccir, h.certificacao, h.denominacao,
      round(100 * h.inter_ha / NULLIF(h.feat_ha, 0), 1)
    FROM _intel_hits h
    WHERE h.kind IN ('sigef','snci') AND h.matriculas IS NOT NULL
      AND (h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.2 OR h.inter_ha / NULLIF(s_area, 0) >= 0.2)
    UNION ALL
    SELECT unnest(h.matriculas),
      CASE WHEN h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.8 AND h.inter_ha / NULLIF(s_area, 0) >= 0.8 THEN 'media' ELSE 'baixa' END,
      CASE WHEN h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.8 AND h.inter_ha / NULLIF(s_area, 0) >= 0.8 THEN 2 ELSE 1 END,
      'car', h.feature_id, NULL, NULL, h.denominacao,
      round(100 * h.inter_ha / NULLIF(h.feat_ha, 0), 1)
    FROM _intel_hits h
    WHERE h.kind = 'car' AND h.matriculas IS NOT NULL AND h.inter_ha / NULLIF(h.feat_ha, 0) >= 0.5
  ), best AS (
    SELECT DISTINCT ON (matricula) * FROM c WHERE matricula IS NOT NULL
    ORDER BY matricula, score DESC, pct DESC NULLS LAST
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('matricula', matricula, 'confianca', conf, 'fonte', fonte,
           'feature_id', feature_id, 'ccir', ccir, 'certificacao', certificacao,
           'denominacao', denominacao, 'sobreposicao_pct', pct) ORDER BY score DESC, pct DESC NULLS LAST), '[]')
  INTO v_cands FROM best;

  -- restrições ambientais e territoriais
  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'inter_ha')::numeric DESC NULLS LAST), '[]') INTO v_restr FROM (
    SELECT jsonb_build_object('feature_id', feature_id, 'kind', kind, 'layer', layer_name, 'color', color,
      'external_id', external_id, 'denominacao', denominacao, 'status', status_label,
      'inter_ha', round(inter_ha, 4), 'pct_imovel', round(100 * inter_ha / NULLIF(s_area, 0), 2),
      'properties', props) AS x
    FROM _intel_hits
    WHERE kind IN ('embargo','auto_infracao','desmatamento','alerta_desmatamento','uc','terra_indigena',
                   'quilombola','assentamento','supressao','manejo')
      AND dist_m = 0
  ) q;

  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'inter_ha')::numeric DESC), '[]') INTO v_cred FROM (
    SELECT jsonb_build_object('feature_id', feature_id, 'layer', layer_name, 'external_id', external_id,
      'inter_ha', round(inter_ha, 4), 'area_ha', round(COALESCE(feat_ha, area_ha), 4),
      'pct_imovel', round(100 * inter_ha / NULLIF(s_area, 0), 1), 'properties', props) AS x
    FROM _intel_hits WHERE kind = 'credito_rural' AND dist_m = 0
  ) q;

  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'dist_m')::numeric), '[]') INTO v_outo FROM (
    SELECT jsonb_build_object('feature_id', feature_id, 'layer', layer_name, 'external_id', external_id,
      'denominacao', denominacao, 'status', status_label, 'dist_m', round(dist_m), 'dentro', dist_m = 0,
      'properties', props) AS x
    FROM _intel_hits WHERE kind = 'outorga' AND dist_m <= 2000
  ) q;

  -- confrontantes: parcelas que encostam (até 25 m) mas não são o próprio imóvel.
  -- Prioridade: georreferenciamento (SIGEF/SNCI) antes do CAR.
  WITH n AS (
    SELECT h.*, ST_Intersection(ST_MakeValid(h.geom), ST_Buffer(s::geography, 30)::geometry) AS contato
    FROM _intel_hits h
    WHERE h.kind IN ('sigef','snci','car')
      AND h.dist_m <= 25
      AND COALESCE(h.inter_ha / NULLIF(h.feat_ha, 0), 0) < 0.3
      AND COALESCE(h.inter_ha / NULLIF(s_area, 0), 0) < 0.3
  ), geo AS (
    SELECT * FROM n WHERE kind IN ('sigef','snci')
  ), carn AS (
    SELECT n.* FROM n
    WHERE n.kind = 'car'
      AND NOT EXISTS (
        SELECT 1 FROM geo g
        WHERE ST_Intersects(g.geom, n.geom)
          AND ST_Area(ST_Intersection(ST_MakeValid(g.geom), ST_MakeValid(n.geom))::geography)
              >= 0.5 * LEAST(ST_Area(g.geom::geography), ST_Area(n.geom::geography))
      )
  ), allc AS (
    SELECT * FROM geo UNION ALL SELECT * FROM carn
  )
  SELECT COALESCE(jsonb_agg(x ORDER BY x->>'lado', x->>'base'), '[]') INTO v_conf FROM (
    SELECT jsonb_build_object(
      'feature_id', feature_id, 'base', kind, 'layer', layer_name,
      'lado', CASE
        WHEN contato IS NULL OR ST_IsEmpty(contato) THEN NULL
        ELSE (ARRAY['Norte','Nordeste','Leste','Sudeste','Sul','Sudoeste','Oeste','Noroeste'])[
          (floor(((degrees(ST_Azimuth(s_center, ST_PointOnSurface(contato))) + 22.5)::numeric % 360) / 45))::int + 1] END,
      'external_id', external_id, 'matriculas', to_jsonb(matriculas), 'ccir', ccir,
      'certificacao', certificacao, 'denominacao', denominacao, 'status', status_label,
      'area_ha', round(COALESCE(feat_ha, area_ha), 4), 'dist_m', round(dist_m, 1)) AS x
    FROM allc
    LIMIT 80
  ) q;

  RETURN jsonb_build_object(
    'area_ha', round(s_area, 4),
    'centroide', jsonb_build_array(round(ST_X(s_center)::numeric, 7), round(ST_Y(s_center)::numeric, 7)),
    'bbox', jsonb_build_array(ST_XMin(s), ST_YMin(s), ST_XMax(s), ST_YMax(s)),
    'imovel', own,
    'matriculas', v_cands,
    'fundiario', v_fund,
    'car', v_car,
    'restricoes', v_restr,
    'credito_rural', v_cred,
    'outorgas', v_outo,
    'confrontantes', v_conf,
    'resumo', jsonb_build_object(
      'matriculas', jsonb_array_length(v_cands),
      'restricoes', jsonb_array_length(v_restr),
      'embargos', (SELECT count(*) FROM jsonb_array_elements(v_restr) r WHERE r->>'kind' IN ('embargo','auto_infracao')),
      'desmatamento', (SELECT count(*) FROM jsonb_array_elements(v_restr) r WHERE r->>'kind' IN ('desmatamento','alerta_desmatamento')),
      'areas_protegidas', (SELECT count(*) FROM jsonb_array_elements(v_restr) r WHERE r->>'kind' IN ('uc','terra_indigena','quilombola')),
      'credito_rural', jsonb_array_length(v_cred),
      'outorgas', jsonb_array_length(v_outo),
      'confrontantes', jsonb_array_length(v_conf)
    ),
    'gerado_em', now()
  );
END $$;
REVOKE ALL ON FUNCTION public._intel_core(geometry, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._intel_core(geometry, uuid, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.search_properties(
  _q text, _uf text DEFAULT NULL, _municipio text DEFAULT NULL, _limit int DEFAULT 30)
RETURNS TABLE (
  feature_id uuid, layer_id uuid, layer_name text, kind text, match_type text,
  external_id text, matriculas text[], ccir text, certificacao text, denominacao text,
  status_label text, municipality text, uf text, area_ha numeric, bbox double precision[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  q text := btrim(COALESCE(_q, ''));
  qd text := regexp_replace(COALESCE(_q, ''), '\D', '', 'g');
  m text[];
  sa boolean := public.is_super_admin();
  lim int := LEAST(GREATEST(COALESCE(_limit, 30), 1), 100);
  muni text := public.norm_txt(_municipio);
  ufu text := NULLIF(upper(btrim(COALESCE(_uf, ''))), '');
  qn text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.has_active_access() THEN
    RAISE EXCEPTION 'Assinatura inativa ou período de teste encerrado' USING ERRCODE = '42501';
  END IF;
  IF length(q) < 2 THEN RETURN; END IF;
  INSERT INTO public.intel_usage (user_id, organization_id, action, ref)
  VALUES (auth.uid(), public.current_org_id(), 'search', left(q, 80));

  -- CAR: UF-1234567-HASH (igualdade usa o índice; prefixo usa o índice de padrão)
  IF q ~* '^[A-Z]{2}-?\d{7}-?[0-9A-F]{4,32}$' THEN
    qn := upper(regexp_replace(q, '^([A-Za-z]{2})-?(\d{7})-?', '\1-\2-'));
    RETURN QUERY EXECUTE format($q$
      SELECT f.id, l.id, l.name, l.kind, 'car'::text, f.external_id, f.matriculas, f.ccir, f.certificacao,
             f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha,
             ARRAY[ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry)]
      FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
      WHERE (l.visible_to_users OR %L::boolean) AND %s
      LIMIT %s$q$,
      sa,
      CASE WHEN length(qn) >= 43 THEN format('f.external_id = %L', qn)
           ELSE format('f.external_id LIKE %L', qn || '%') END,
      lim);
    RETURN;
  END IF;

  -- certificação SIGEF (UUID)
  IF q ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN QUERY
      SELECT f.id, l.id, l.name, l.kind, 'certificacao'::text, f.external_id, f.matriculas, f.ccir, f.certificacao,
             f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha,
             ARRAY[ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry)]
      FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
      WHERE (l.visible_to_users OR sa) AND f.certificacao IN (q, lower(q), upper(q))
      LIMIT lim;
    RETURN;
  END IF;

  -- CCIR / código INCRA (13 dígitos)
  IF length(qd) = 13 AND q ~ '^[\d.\-\s/]+$' THEN
    RETURN QUERY
      SELECT f.id, l.id, l.name, l.kind, 'ccir'::text, f.external_id, f.matriculas, f.ccir, f.certificacao,
             f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha,
             ARRAY[ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry)]
      FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
      WHERE (l.visible_to_users OR sa) AND f.ccir = qd
      LIMIT lim;
    RETURN;
  END IF;

  -- matrícula (número, com ou sem pontos)
  IF q ~ '^[\d.\s\-/]+$' THEN
    m := public.normalize_matriculas(q);
    IF m IS NULL THEN RETURN; END IF;
    RETURN QUERY
      SELECT f.id, l.id, l.name, l.kind, 'matricula'::text, f.external_id, f.matriculas, f.ccir, f.certificacao,
             f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha,
             ARRAY[ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry)]
      FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
      WHERE (l.visible_to_users OR sa)
        AND f.matriculas && m
        AND (ufu IS NULL OR upper(f.uf) = ufu)
        AND (muni IS NULL OR f.municipality_norm = muni)
      ORDER BY CASE l.kind WHEN 'sigef' THEN 0 WHEN 'snci' THEN 1 WHEN 'car' THEN 2 ELSE 3 END
      LIMIT lim;
    RETURN;
  END IF;

  -- nome / denominação
  RETURN QUERY
    SELECT f.id, l.id, l.name, l.kind, 'nome'::text, f.external_id, f.matriculas, f.ccir, f.certificacao,
           f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha,
           ARRAY[ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry)]
    FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
    WHERE (l.visible_to_users OR sa)
      AND l.kind IN ('sigef','snci','car','uc','terra_indigena','assentamento','quilombola')
      AND f.denominacao ILIKE '%' || q || '%'
      AND (ufu IS NULL OR upper(f.uf) = ufu)
      AND (muni IS NULL OR f.municipality_norm = muni)
    LIMIT lim;
END $$;
REVOKE ALL ON FUNCTION public.search_properties(text, text, text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_properties(text, text, text, int) TO authenticated, service_role;

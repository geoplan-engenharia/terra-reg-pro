-- =====================================================================
-- 0005 — Motor de inteligência do imóvel
--   * catálogo de camadas (kind/grupo) para SIGEF, SNCI, CAR, IBAMA, INPE,
--     UC, TI, quilombolas, assentamentos, outorgas e crédito rural
--   * normalização de matrícula / CCIR / certificação / denominação nas feições
--   * GeoJSON deixa de ser duplicado no banco (geometria PostGIS é a fonte)
--   * ficha do imóvel (property_intel): matrícula inferida, confrontantes,
--     restrições, crédito rural e outorgas
--   * busca por matrícula, CAR, CCIR, certificação ou nome
--   * monitoramento automático com alertas sem duplicidade
-- =====================================================================

-- ---------- utilitários ----------------------------------------------
CREATE OR REPLACE FUNCTION public.norm_txt(_t text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT NULLIF(btrim(regexp_replace(lower(translate(COALESCE(_t, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')), '\s+', ' ', 'g')), '')
$$;

-- "12.345", "Mat. 6746 e 8242", "R-3/1.234" -> {12345} / {6746,8242} / {1234}
CREATE OR REPLACE FUNCTION public.normalize_matriculas(_raw text)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  parts text[];
  p text;
  d text;
  out text[] := '{}';
BEGIN
  IF _raw IS NULL OR btrim(_raw) = '' THEN RETURN NULL; END IF;
  -- remove pontos de milhar entre dígitos ("12.345" -> "12345")
  _raw := regexp_replace(_raw, '(\d)\.(?=\d{3}(\D|$))', '\1', 'g');
  parts := regexp_split_to_array(_raw, '\s*(,|;|\||/|\s+e\s+|\s+E\s+|\n)\s*');
  FOREACH p IN ARRAY parts LOOP
    -- ignora prefixos de ato registral ("R-3", "AV-2") e pega o maior grupo numérico
    p := regexp_replace(p, '\m(R|AV|Av|av|r)\s*-\s*\d+\M', '', 'g');
    SELECT m[1] INTO d
    FROM regexp_matches(p, '(\d+)', 'g') AS m
    ORDER BY length(m[1]) DESC LIMIT 1;
    IF d IS NOT NULL THEN
      d := ltrim(d, '0');
      IF d <> '' AND length(d) <= 9 AND NOT (d = ANY(out)) THEN
        out := out || d;
      END IF;
    END IF;
  END LOOP;
  RETURN NULLIF(out, '{}');
END $$;

-- primeiro valor não vazio entre chaves (case-insensitive) de um jsonb
CREATE OR REPLACE FUNCTION public.jsonb_pick(_j jsonb, _keys text[])
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT v FROM (
    SELECT NULLIF(btrim(e.value #>> '{}'), '') AS v, array_position(_keys, lower(e.key)) AS pos
    FROM jsonb_each(COALESCE(_j, '{}'::jsonb)) e
    WHERE lower(e.key) = ANY(_keys)
  ) s WHERE v IS NOT NULL AND v NOT IN ('null', 'NULL', '-', '0')
  ORDER BY pos LIMIT 1
$$;

-- ---------- catálogo de camadas ---------------------------------------
ALTER TABLE public.data_layers
  ADD COLUMN IF NOT EXISTS kind text,
  ADD COLUMN IF NOT EXISTS group_key text,
  ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS uf text,
  ADD COLUMN IF NOT EXISTS attribution text;

UPDATE public.data_layers SET kind = CASE layer_type::text
    WHEN 'car' THEN 'car'
    WHEN 'sigef' THEN 'sigef'
    WHEN 'embargo' THEN 'embargo'
    WHEN 'desmatamento' THEN 'desmatamento'
    WHEN 'uso_solo' THEN 'uso_solo'
    ELSE 'outros' END
WHERE kind IS NULL;

ALTER TABLE public.data_layers
  ADD COLUMN IF NOT EXISTS feature_count int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extent jsonb;

ALTER TABLE public.data_layers ALTER COLUMN kind SET DEFAULT 'outros';
ALTER TABLE public.data_layers ALTER COLUMN kind SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE public.data_layers ADD CONSTRAINT data_layers_kind_chk CHECK (kind IN (
    'car','sigef','snci','embargo','auto_infracao','desmatamento','alerta_desmatamento',
    'uc','terra_indigena','quilombola','assentamento','outorga','credito_rural',
    'supressao','manejo','uso_solo','outros'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.layer_kind_group(_kind text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN _kind IN ('sigef','snci','assentamento','quilombola') THEN 'fundiario'
    WHEN _kind = 'car' THEN 'car'
    WHEN _kind IN ('embargo','auto_infracao','desmatamento','alerta_desmatamento','uc','supressao','manejo') THEN 'ambiental'
    WHEN _kind = 'terra_indigena' THEN 'indigena'
    WHEN _kind = 'outorga' THEN 'agua'
    WHEN _kind = 'credito_rural' THEN 'credito'
    ELSE 'outros' END
$$;

UPDATE public.data_layers SET group_key = public.layer_kind_group(kind) WHERE group_key IS NULL;

CREATE OR REPLACE FUNCTION public.tg_data_layers_kind()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.kind IS NULL OR (TG_OP = 'INSERT' AND NEW.kind = 'outros' AND NEW.layer_type::text <> 'outros') THEN
    NEW.kind := CASE NEW.layer_type::text
      WHEN 'car' THEN 'car' WHEN 'sigef' THEN 'sigef' WHEN 'embargo' THEN 'embargo'
      WHEN 'desmatamento' THEN 'desmatamento' WHEN 'uso_solo' THEN 'uso_solo' ELSE 'outros' END;
  END IF;
  NEW.group_key := public.layer_kind_group(NEW.kind);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_data_layers_kind ON public.data_layers;
CREATE TRIGGER trg_data_layers_kind BEFORE INSERT OR UPDATE OF kind, layer_type ON public.data_layers
FOR EACH ROW EXECUTE FUNCTION public.tg_data_layers_kind();

-- provedores de integração passam a dizer o "kind" da camada que geram
ALTER TABLE public.integration_providers ADD COLUMN IF NOT EXISTS layer_kind text;
UPDATE public.integration_providers SET layer_kind = CASE layer_type::text
  WHEN 'car' THEN 'car' WHEN 'sigef' THEN 'sigef' WHEN 'embargo' THEN 'embargo'
  WHEN 'desmatamento' THEN 'desmatamento' ELSE 'outros' END
WHERE layer_kind IS NULL;

-- ---------- feições: atributos normalizados ----------------------------
ALTER TABLE public.data_layer_features
  ADD COLUMN IF NOT EXISTS matriculas text[],
  ADD COLUMN IF NOT EXISTS ccir text,
  ADD COLUMN IF NOT EXISTS certificacao text,
  ADD COLUMN IF NOT EXISTS denominacao text,
  ADD COLUMN IF NOT EXISTS status_label text,
  ADD COLUMN IF NOT EXISTS cns text,
  ADD COLUMN IF NOT EXISTS municipality_norm text;

ALTER TABLE public.data_layer_features ALTER COLUMN geometry_geojson DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.tg_dlf_normalize()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  _kind text;
  _p jsonb := COALESCE(NEW.properties_json, '{}'::jsonb);
  _mat text;
BEGIN
  SELECT kind INTO _kind FROM public.data_layers WHERE id = NEW.layer_id;
  _kind := COALESCE(_kind, 'outros');

  -- matrícula: campos explícitos + qualquer chave que contenha "matric"
  _mat := public.jsonb_pick(_p, ARRAY['registro_matricula','registro_m','matricula','matriculas','nr_matricula','num_matricula',
           'numero_matricula','nu_matricula','matricula_imovel','des_matricula','matric']);
  IF _mat IS NULL THEN
    SELECT string_agg(NULLIF(btrim(e.value #>> '{}'), ''), ',') INTO _mat
    FROM jsonb_each(_p) e WHERE lower(e.key) LIKE '%matric%';
  END IF;
  NEW.matriculas := public.normalize_matriculas(_mat);

  IF _kind IN ('sigef','snci','assentamento','quilombola') THEN
    NEW.ccir := regexp_replace(COALESCE(public.jsonb_pick(_p, ARRAY['codigo_imovel','codigo_imo','cod_imovel','ccir','cod_incra',
                 'codigo_inc','cod_ccir','codigo_incra','sncr']), ''), '\D', '', 'g');
    NEW.ccir := NULLIF(NEW.ccir, '');
    NEW.certificacao := public.jsonb_pick(_p, ARRAY['parcela_codigo','parcela_co','cod_parcela','parcela','num_certif',
                 'nu_certif','certificac','certificacao','num_certificacao','cod_certif']);
    NEW.cns := public.jsonb_pick(_p, ARRAY['registro_cns','cns','cod_cns','cns_serventia']);
  END IF;

  NEW.denominacao := public.jsonb_pick(_p, ARRAY['nome_area','nom_imovel','denominaca','denominacao',
                 'nome_imovel','nm_imovel','nome','nome_uc','nome_ti','terrai_nome','terrai_nom','no_comunidade',
                 'nm_assenta','nome_proje','int_nm_corpohidrico','des_tad']);
  NEW.status_label := public.jsonb_pick(_p, ARRAY['des_condic','condicao','situacao_analise','status_imovel',
                 'status','situacao_informada','situacao_i','situacao','ind_status','des_status','fase_ti',
                 'categoria','classname','class_name','main_class','sit_desembargo','outorga_valida','tin_ds']);

  IF NEW.external_id IS NULL OR btrim(NEW.external_id) = '' THEN
    NEW.external_id := COALESCE(NEW.certificacao, NEW.ccir,
      public.jsonb_pick(_p, ARRAY['cod_imovel','num_tad','numero_tad','num_auto_infracao','nu_auto','num_auto',
        'terrai_codigo','cd_cnuc','cd_quilomb','out_nu_ato','uuid','id','fid','gid','objectid']));
  END IF;
  NEW.municipality_norm := public.norm_txt(NEW.municipality);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_dlf_normalize ON public.data_layer_features;
CREATE TRIGGER trg_dlf_normalize BEFORE INSERT OR UPDATE OF properties_json, external_id, municipality, layer_id
ON public.data_layer_features FOR EACH ROW EXECUTE FUNCTION public.tg_dlf_normalize();

-- Depois que a geometria PostGIS foi calculada, o GeoJSON não precisa ficar
-- duplicado no banco (economiza ~40% de espaço). O nome "zz_" garante que
-- este gatilho rode por último entre os BEFORE.
CREATE OR REPLACE FUNCTION public.tg_dlf_strip_geojson()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.geometry IS NOT NULL THEN NEW.geometry_geojson := NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_dlf_strip_geojson ON public.data_layer_features;
CREATE TRIGGER zz_dlf_strip_geojson BEFORE INSERT OR UPDATE ON public.data_layer_features
FOR EACH ROW EXECUTE FUNCTION public.tg_dlf_strip_geojson();

-- O gatilho antigo de bbox lia o GeoJSON; não é mais usado por nenhuma consulta.
DROP TRIGGER IF EXISTS data_layer_features_bbox_trg ON public.data_layer_features;

-- backfill (dispara normalização e remoção do GeoJSON duplicado)
UPDATE public.data_layer_features SET properties_json = properties_json;

CREATE INDEX IF NOT EXISTS idx_dlf_matriculas ON public.data_layer_features USING gin (matriculas);
CREATE INDEX IF NOT EXISTS idx_dlf_ccir ON public.data_layer_features (ccir) WHERE ccir IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dlf_certificacao ON public.data_layer_features (certificacao) WHERE certificacao IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dlf_external_id ON public.data_layer_features (external_id);
CREATE INDEX IF NOT EXISTS idx_dlf_muni_norm ON public.data_layer_features (uf, municipality_norm);
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXECUTE 'CREATE INDEX IF NOT EXISTS idx_dlf_denominacao_trgm ON public.data_layer_features USING gin (denominacao gin_trgm_ops)';
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'pg_trgm indisponível: busca por nome sem índice';
END $$;

-- ---------- geometria dos imóveis da carteira --------------------------
ALTER TABLE public.property_geometries ADD COLUMN IF NOT EXISTS geom geometry(Geometry, 4326);

CREATE OR REPLACE FUNCTION public.geojson_to_geom(_g jsonb)
RETURNS geometry LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE _r geometry;
BEGIN
  IF _g IS NULL THEN RETURN NULL; END IF;
  IF _g->>'type' = 'Feature' THEN _g := _g->'geometry'; END IF;
  IF _g->>'type' = 'FeatureCollection' THEN
    SELECT ST_Union(ST_SetSRID(ST_GeomFromGeoJSON((f->'geometry')::text), 4326)) INTO _r
    FROM jsonb_array_elements(_g->'features') f WHERE f->'geometry' IS NOT NULL;
  ELSE
    _r := ST_SetSRID(ST_GeomFromGeoJSON(_g::text), 4326);
  END IF;
  IF ST_SRID(_r) = 0 THEN _r := ST_SetSRID(_r, 4326); END IF;
  RETURN ST_MakeValid(ST_Force2D(_r));
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.tg_property_geom()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.geom := public.geojson_to_geom(NEW.geojson);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_property_geom ON public.property_geometries;
CREATE TRIGGER trg_property_geom BEFORE INSERT OR UPDATE OF geojson ON public.property_geometries
FOR EACH ROW EXECUTE FUNCTION public.tg_property_geom();
UPDATE public.property_geometries SET geom = public.geojson_to_geom(geojson) WHERE geom IS NULL;
CREATE INDEX IF NOT EXISTS idx_property_geometries_geom ON public.property_geometries USING gist (geom);
CREATE INDEX IF NOT EXISTS idx_rural_properties_car_code ON public.rural_properties (car_code) WHERE car_code IS NOT NULL;

-- ---------- leitura de feição (GeoJSON gerado a partir do PostGIS) ------
CREATE OR REPLACE FUNCTION public.get_feature_by_id(_feature_id uuid)
RETURNS SETOF public.data_layer_features
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _allowed boolean;
BEGIN
  SELECT (l.visible_to_users = true) OR public.is_super_admin() INTO _allowed
  FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
  WHERE f.id = _feature_id;
  IF auth.uid() IS NULL OR NOT COALESCE(_allowed, false) OR NOT public.has_active_access() THEN RETURN; END IF;
  RETURN QUERY
    SELECT (jsonb_populate_record(f, jsonb_build_object('geometry_geojson',
             COALESCE(f.geometry_geojson, ST_AsGeoJSON(f.geometry, 7)::jsonb)))).*
    FROM public.data_layer_features f WHERE f.id = _feature_id;
END $$;
REVOKE ALL ON FUNCTION public.get_feature_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_feature_by_id(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_feature_details(_feature_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _r jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_active_access() THEN RETURN NULL; END IF;
  SELECT jsonb_build_object(
    'id', f.id, 'layer_id', f.layer_id, 'data_source_key', f.data_source_key,
    'layer_name', l.name, 'kind', l.kind, 'group_key', l.group_key, 'color', l.color,
    'external_id', f.external_id, 'municipality', f.municipality, 'uf', f.uf,
    'area_ha', f.area_ha, 'properties_json', f.properties_json,
    'matriculas', to_jsonb(f.matriculas), 'ccir', f.ccir, 'certificacao', f.certificacao,
    'denominacao', f.denominacao, 'status_label', f.status_label,
    'source_updated_at', f.source_updated_at, 'created_at', f.created_at,
    'geometry_geojson', COALESCE(f.geometry_geojson, ST_AsGeoJSON(f.geometry, 7)::jsonb),
    'bbox', jsonb_build_array(ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry))
  ) INTO _r
  FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
  WHERE f.id = _feature_id AND (l.visible_to_users OR public.is_super_admin());
  RETURN _r;
END $$;
REVOKE ALL ON FUNCTION public.get_feature_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_feature_details(uuid) TO authenticated, service_role;

-- ---------- consumo (base para limites de plano) ----------------------
CREATE TABLE IF NOT EXISTS public.intel_usage (
  id bigserial PRIMARY KEY,
  user_id uuid,
  organization_id uuid,
  action text NOT NULL,
  ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.intel_usage ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_intel_usage_org_time ON public.intel_usage (organization_id, created_at DESC);
DROP POLICY IF EXISTS "org reads own usage" ON public.intel_usage;
CREATE POLICY "org reads own usage" ON public.intel_usage FOR SELECT TO authenticated
  USING (organization_id = public.current_org_id() OR public.is_super_admin());

-- ---------- núcleo de cruzamento (interno) ----------------------------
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
    AND (
      (l.kind = 'outorga' AND f.geometry && ST_Expand(s, 0.02))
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

-- geometria de referência de um imóvel da carteira
CREATE OR REPLACE FUNCTION public._property_subject(_property_id uuid)
RETURNS geometry LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT g.geom FROM public.property_geometries g
      WHERE g.property_id = _property_id AND g.geom IS NOT NULL
      ORDER BY g.created_at DESC LIMIT 1),
    (SELECT f.geometry FROM public.rural_properties p
      JOIN public.data_layer_features f ON f.external_id = p.car_code
      JOIN public.data_layers l ON l.id = f.layer_id AND l.kind = 'car'
      WHERE p.id = _property_id AND p.car_code IS NOT NULL
      ORDER BY f.created_at DESC LIMIT 1)
  )
$$;
REVOKE ALL ON FUNCTION public._property_subject(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._property_subject(uuid) TO service_role;

-- ---------- ficha do imóvel (API pública para o app) -------------------
CREATE OR REPLACE FUNCTION public.property_intel(
  _feature_id uuid DEFAULT NULL, _property_id uuid DEFAULT NULL, _geojson jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  subj geometry;
  org uuid;
  sa boolean := public.is_super_admin();
  res jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.has_active_access() THEN
    RAISE EXCEPTION 'Assinatura inativa ou período de teste encerrado' USING ERRCODE = '42501';
  END IF;

  IF _feature_id IS NOT NULL THEN
    SELECT f.geometry INTO subj FROM public.data_layer_features f
    JOIN public.data_layers l ON l.id = f.layer_id
    WHERE f.id = _feature_id AND (l.visible_to_users OR sa);
    IF subj IS NULL THEN RAISE EXCEPTION 'Feição não encontrada'; END IF;
  ELSIF _property_id IS NOT NULL THEN
    SELECT organization_id INTO org FROM public.rural_properties WHERE id = _property_id;
    IF org IS NULL OR NOT (public.is_org_member(org) OR sa) THEN RAISE EXCEPTION 'Imóvel não encontrado'; END IF;
    subj := public._property_subject(_property_id);
    IF subj IS NULL THEN RAISE EXCEPTION 'Imóvel sem geometria: importe o perímetro ou informe o código do CAR'; END IF;
  ELSIF _geojson IS NOT NULL THEN
    subj := public.geojson_to_geom(_geojson);
    IF subj IS NULL THEN RAISE EXCEPTION 'Geometria inválida'; END IF;
    IF ST_NPoints(subj) > 20000 THEN RAISE EXCEPTION 'Geometria muito detalhada (máx. 20.000 vértices)'; END IF;
    IF ST_Area(subj::geography) / 10000.0 > 100000 THEN RAISE EXCEPTION 'Área muito grande (máx. 100.000 ha)'; END IF;
  ELSE
    RAISE EXCEPTION 'Informe _feature_id, _property_id ou _geojson';
  END IF;

  res := public._intel_core(subj, _feature_id, sa);

  INSERT INTO public.intel_usage (user_id, organization_id, action, ref)
  VALUES (auth.uid(), public.current_org_id(), 'property_intel',
          COALESCE(_feature_id::text, _property_id::text, 'geojson'));

  IF _property_id IS NOT NULL THEN
    UPDATE public.rural_properties SET last_consultation_at = now() WHERE id = _property_id;
  END IF;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.property_intel(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.property_intel(uuid, uuid, jsonb) TO authenticated, service_role;

-- ---------- busca por matrícula / CAR / CCIR / certificação / nome -------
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
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.has_active_access() THEN
    RAISE EXCEPTION 'Assinatura inativa ou período de teste encerrado' USING ERRCODE = '42501';
  END IF;
  IF length(q) < 2 THEN RETURN; END IF;
  INSERT INTO public.intel_usage (user_id, organization_id, action, ref)
  VALUES (auth.uid(), public.current_org_id(), 'search', left(q, 80));

  -- CAR: UF-1234567-HASH
  IF q ~* '^[A-Z]{2}-?\d{7}-?[0-9A-F]{4,32}$' THEN
    RETURN QUERY
      SELECT f.id, l.id, l.name, l.kind, 'car'::text, f.external_id, f.matriculas, f.ccir, f.certificacao,
             f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha,
             ARRAY[ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry)]
      FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
      WHERE (l.visible_to_users OR sa) AND upper(replace(f.external_id, '.', '')) LIKE upper(q) || '%'
      LIMIT lim;
    RETURN;
  END IF;

  -- certificação SIGEF (UUID)
  IF q ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN QUERY
      SELECT f.id, l.id, l.name, l.kind, 'certificacao'::text, f.external_id, f.matriculas, f.ccir, f.certificacao,
             f.denominacao, f.status_label, f.municipality, f.uf, f.area_ha,
             ARRAY[ST_XMin(f.geometry), ST_YMin(f.geometry), ST_XMax(f.geometry), ST_YMax(f.geometry)]
      FROM public.data_layer_features f JOIN public.data_layers l ON l.id = f.layer_id
      WHERE (l.visible_to_users OR sa) AND lower(f.certificacao) = lower(q)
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

-- ---------- monitoramento automático ----------------------------------
ALTER TABLE public.monitoring_alerts
  ADD COLUMN IF NOT EXISTS dedupe_key text,
  ADD COLUMN IF NOT EXISTS feature_id uuid,
  ADD COLUMN IF NOT EXISTS layer_id uuid,
  ADD COLUMN IF NOT EXISTS details jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS uq_monitoring_alerts_dedupe
  ON public.monitoring_alerts (property_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.property_monitor_state (
  property_id uuid PRIMARY KEY REFERENCES public.rural_properties(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  last_run_at timestamptz NOT NULL DEFAULT now(),
  car_status text,
  summary jsonb,
  intel jsonb
);
ALTER TABLE public.property_monitor_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "members read monitor state" ON public.property_monitor_state;
CREATE POLICY "members read monitor state" ON public.property_monitor_state FOR SELECT TO authenticated
  USING (organization_id = public.current_org_id() OR public.is_super_admin());

CREATE OR REPLACE FUNCTION public._run_property_monitoring(_property_id uuid)
RETURNS int LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p record;
  subj geometry;
  intel jsonb;
  r jsonb;
  prev_car text;
  cur_car text;
  n int := 0;
  sev text;
  label text;
BEGIN
  SELECT * INTO p FROM public.rural_properties WHERE id = _property_id;
  IF NOT FOUND THEN RETURN 0; END IF;
  subj := public._property_subject(_property_id);
  IF subj IS NULL THEN RETURN 0; END IF;

  intel := public._intel_core(subj, NULL, false);
  IF intel ? 'error' THEN RETURN 0; END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(intel->'restricoes') LOOP
    sev := CASE WHEN r->>'kind' IN ('embargo','auto_infracao','terra_indigena') THEN 'alta'
                WHEN r->>'kind' IN ('desmatamento','alerta_desmatamento','uc','quilombola') THEN 'alta'
                ELSE 'media' END;
    label := CASE r->>'kind'
      WHEN 'embargo' THEN 'Área embargada' WHEN 'auto_infracao' THEN 'Auto de infração'
      WHEN 'desmatamento' THEN 'Desmatamento detectado' WHEN 'alerta_desmatamento' THEN 'Alerta de desmatamento'
      WHEN 'uc' THEN 'Sobreposição com Unidade de Conservação' WHEN 'terra_indigena' THEN 'Sobreposição com Terra Indígena'
      WHEN 'quilombola' THEN 'Sobreposição com território quilombola' WHEN 'assentamento' THEN 'Sobreposição com assentamento'
      WHEN 'supressao' THEN 'Autorização de supressão' WHEN 'manejo' THEN 'Plano de manejo florestal'
      ELSE 'Restrição territorial' END;
    INSERT INTO public.monitoring_alerts
      (property_id, organization_id, alert_type, title, description, severidade, status, source,
       alert_date, dedupe_key, feature_id, details)
    VALUES (p.id, p.organization_id, r->>'kind', label,
      concat_ws(' · ', r->>'layer', NULLIF(r->>'denominacao', ''),
        CASE WHEN (r->>'inter_ha')::numeric > 0 THEN round((r->>'inter_ha')::numeric, 2) || ' ha sobre o imóvel' END),
      sev::severidade, 'novo'::alert_status, r->>'layer', now(),
      'feat:' || (r->>'feature_id'), (r->>'feature_id')::uuid, r)
    ON CONFLICT (property_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
    IF FOUND THEN n := n + 1; END IF;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(intel->'credito_rural') LOOP
    INSERT INTO public.monitoring_alerts
      (property_id, organization_id, alert_type, title, description, severidade, status, source,
       alert_date, dedupe_key, feature_id, details)
    VALUES (p.id, p.organization_id, 'credito_rural', 'Gleba de crédito rural sobre o imóvel',
      concat_ws(' · ', r->>'layer', round((r->>'inter_ha')::numeric, 2) || ' ha'),
      'baixa'::severidade, 'novo'::alert_status, r->>'layer', now(),
      'feat:' || (r->>'feature_id'), (r->>'feature_id')::uuid, r)
    ON CONFLICT (property_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
    IF FOUND THEN n := n + 1; END IF;
  END LOOP;

  -- mudança na condição do CAR do imóvel
  IF p.car_code IS NOT NULL THEN
    SELECT f.status_label INTO cur_car FROM public.data_layer_features f
    JOIN public.data_layers l ON l.id = f.layer_id AND l.kind = 'car'
    WHERE f.external_id = p.car_code ORDER BY f.created_at DESC LIMIT 1;
    SELECT car_status INTO prev_car FROM public.property_monitor_state WHERE property_id = p.id;
    IF cur_car IS NOT NULL AND prev_car IS NOT NULL AND cur_car IS DISTINCT FROM prev_car THEN
      INSERT INTO public.monitoring_alerts
        (property_id, organization_id, alert_type, title, description, severidade, status, source,
         alert_date, dedupe_key, details)
      VALUES (p.id, p.organization_id, 'car_status', 'Condição do CAR mudou',
        prev_car || ' → ' || cur_car,
        (CASE WHEN cur_car ILIKE '%cancel%' OR cur_car ILIKE '%suspen%' THEN 'alta' ELSE 'media' END)::severidade,
        'novo'::alert_status, 'SICAR', now(),
        'car:' || md5(COALESCE(prev_car, '') || '>' || cur_car || '@' || now()::date::text),
        jsonb_build_object('de', prev_car, 'para', cur_car, 'car', p.car_code))
      ON CONFLICT (property_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
      IF FOUND THEN n := n + 1; END IF;
    END IF;
  END IF;

  INSERT INTO public.property_monitor_state (property_id, organization_id, last_run_at, car_status, summary, intel)
  VALUES (p.id, p.organization_id, now(), COALESCE(cur_car, prev_car), intel->'resumo', intel)
  ON CONFLICT (property_id) DO UPDATE
    SET last_run_at = now(), car_status = COALESCE(EXCLUDED.car_status, property_monitor_state.car_status),
        summary = EXCLUDED.summary, intel = EXCLUDED.intel;

  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public._run_property_monitoring(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._run_property_monitoring(uuid) TO service_role;

-- verificação sob demanda de um imóvel (botão "Verificar agora")
CREATE OR REPLACE FUNCTION public.run_property_monitoring(_property_id uuid)
RETURNS int LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid;
BEGIN
  SELECT organization_id INTO org FROM public.rural_properties WHERE id = _property_id;
  IF org IS NULL THEN RAISE EXCEPTION 'Imóvel não encontrado'; END IF;
  IF NOT (public.is_org_member(org) OR public.is_super_admin()) THEN RAISE EXCEPTION 'Permissão negada'; END IF;
  RETURN public._run_property_monitoring(_property_id);
END $$;
REVOKE ALL ON FUNCTION public.run_property_monitoring(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_property_monitoring(uuid) TO authenticated, service_role;

-- todos os imóveis monitorados da organização do usuário
CREATE OR REPLACE FUNCTION public.run_org_monitoring()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid := public.current_org_id(); pid uuid; total int := 0; props int := 0;
BEGIN
  IF org IS NULL THEN RAISE EXCEPTION 'Sem organização ativa'; END IF;
  FOR pid IN SELECT id FROM public.rural_properties WHERE organization_id = org AND monitorado LOOP
    total := total + public._run_property_monitoring(pid);
    props := props + 1;
  END LOOP;
  RETURN jsonb_build_object('imoveis', props, 'novos_alertas', total);
END $$;
REVOKE ALL ON FUNCTION public.run_org_monitoring() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_org_monitoring() TO authenticated, service_role;

-- rotina global (agendador / service role / super admin)
CREATE OR REPLACE FUNCTION public.run_monitoring_all(_layer_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid; total int := 0; props int := 0; ext geometry;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN RAISE EXCEPTION 'Apenas super admin'; END IF;
  IF _layer_id IS NOT NULL THEN
    SELECT ST_Extent(geometry)::geometry INTO ext FROM public.data_layer_features WHERE layer_id = _layer_id;
    IF ext IS NULL THEN RETURN jsonb_build_object('imoveis', 0, 'novos_alertas', 0); END IF;
    ext := ST_SetSRID(ext, 4326);
  END IF;
  FOR pid IN
    SELECT p.id FROM public.rural_properties p WHERE p.monitorado
      AND (ext IS NULL OR EXISTS (
        SELECT 1 FROM public.property_geometries g WHERE g.property_id = p.id AND g.geom && ext)
        OR (p.car_code IS NOT NULL AND ext IS NOT NULL))
  LOOP
    total := total + public._run_property_monitoring(pid);
    props := props + 1;
  END LOOP;
  RETURN jsonb_build_object('imoveis', props, 'novos_alertas', total);
END $$;
REVOKE ALL ON FUNCTION public.run_monitoring_all(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_monitoring_all(uuid) TO authenticated, service_role;

-- ligar o monitoramento já roda a primeira verificação
CREATE OR REPLACE FUNCTION public.tg_property_monitor_on()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.monitorado AND (TG_OP = 'INSERT' OR NOT COALESCE(OLD.monitorado, false)) THEN
    BEGIN
      PERFORM public._run_property_monitoring(NEW.id);
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'monitoramento inicial falhou: %', SQLERRM;
    END;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_property_monitor_on ON public.rural_properties;
CREATE TRIGGER trg_property_monitor_on AFTER INSERT OR UPDATE OF monitorado ON public.rural_properties
FOR EACH ROW EXECUTE FUNCTION public.tg_property_monitor_on();

-- agenda diária (se pg_cron estiver disponível)
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'geoterra-monitoramento-diario';
  PERFORM cron.schedule('geoterra-monitoramento-diario', '17 9 * * *', 'select public.run_monitoring_all(null)');
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'pg_cron indisponível: monitoramento roda ao importar camadas e sob demanda';
END $$;

-- ---------- importação: vínculo CAR → imóveis em lote (set-based) -------
CREATE OR REPLACE FUNCTION public.link_car_features_to_properties(_layer_id uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN RAISE EXCEPTION 'Apenas super admin'; END IF;
  WITH f AS (
    SELECT DISTINCT ON (external_id) external_id, area_ha, municipality, uf,
      lower(COALESCE(status_label, properties_json->>'situacao', properties_json->>'des_condic', '')) AS st
    FROM public.data_layer_features WHERE layer_id = _layer_id AND external_id IS NOT NULL
    ORDER BY external_id, created_at DESC
  )
  UPDATE public.rural_properties p SET
    car_status = (CASE
      WHEN f.st LIKE '%cancel%' THEN 'cancelado'
      WHEN f.st LIKE '%suspen%' THEN 'suspenso'
      WHEN f.st LIKE '%pend%' OR f.st LIKE '%anal%' OR f.st = 'pe' THEN 'pendente'
      WHEN f.st LIKE '%ativ%' OR f.st LIKE '%conformidade%' OR f.st = 'at' THEN 'ativo'
      ELSE p.car_status::text END)::car_status,
    municipio = COALESCE(p.municipio, f.municipality),
    uf = COALESCE(p.uf, f.uf),
    area_ha = COALESCE(p.area_ha, f.area_ha),
    last_consultation_at = now()
  FROM f WHERE p.car_code = f.external_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- limpeza de camada em lotes (evita estourar o tempo limite em camadas grandes)
CREATE OR REPLACE FUNCTION public.clear_layer_features_batch(_layer_id uuid, _limit int DEFAULT 5000)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Apenas super admin'; END IF;
  DELETE FROM public.data_layer_features
  WHERE id IN (SELECT id FROM public.data_layer_features WHERE layer_id = _layer_id
               LIMIT LEAST(GREATEST(_limit, 100), 20000));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.clear_layer_features_batch(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_layer_features_batch(uuid, int) TO authenticated, service_role;

-- ---------- importar feição como imóvel da carteira ---------------------
CREATE OR REPLACE FUNCTION public.import_layer_feature_as_property(
  _feature_id uuid, _client_id uuid DEFAULT NULL, _name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  feat record; layer record; org_id uuid; new_prop_id uuid; c geometry; mat text;
BEGIN
  org_id := public.current_org_id();
  IF org_id IS NULL THEN RAISE EXCEPTION 'Sem organização ativa'; END IF;
  IF NOT public.has_any_role(auth.uid(), ARRAY['admin'::app_role, 'tecnico'::app_role]) THEN
    RAISE EXCEPTION 'Permissão negada';
  END IF;
  IF _client_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.clients WHERE id = _client_id AND organization_id = org_id) THEN
    RAISE EXCEPTION 'Cliente inválido';
  END IF;

  SELECT f.* INTO feat FROM public.data_layer_features f
  JOIN public.data_layers l ON l.id = f.layer_id
  WHERE f.id = _feature_id AND (l.visible_to_users OR public.is_super_admin());
  IF NOT FOUND THEN RAISE EXCEPTION 'Feição não encontrada'; END IF;
  SELECT * INTO layer FROM public.data_layers WHERE id = feat.layer_id;

  c := ST_PointOnSurface(feat.geometry);
  mat := array_to_string(feat.matriculas, ', ');

  INSERT INTO public.rural_properties
    (organization_id, client_id, name, area_ha, municipio, uf, centroid_lat, centroid_lng,
     car_code, matricula_number, matricula_source, matricula_confiabilidade, sigef_status, created_by)
  VALUES (
    org_id, _client_id,
    COALESCE(NULLIF(_name, ''), feat.denominacao, layer.name || ' — ' || COALESCE(feat.external_id, left(_feature_id::text, 8))),
    feat.area_ha, feat.municipality, feat.uf, ST_Y(c), ST_X(c),
    CASE WHEN layer.kind = 'car' THEN feat.external_id END,
    mat,
    CASE WHEN mat IS NULL THEN 'desconhecida'
         WHEN layer.kind IN ('sigef','snci') THEN 'sigef'
         WHEN layer.kind = 'car' THEN 'car' ELSE 'declarado' END::matricula_source,
    CASE WHEN mat IS NOT NULL AND layer.kind IN ('sigef','snci') THEN 'alta'
         WHEN mat IS NOT NULL THEN 'media' ELSE 'baixa' END::confiabilidade,
    CASE WHEN layer.kind IN ('sigef','snci') THEN 'certificado' ELSE 'desconhecido' END::sigef_status,
    auth.uid()
  ) RETURNING id INTO new_prop_id;

  INSERT INTO public.property_geometries (property_id, organization_id, geojson, source)
  VALUES (new_prop_id, org_id,
    jsonb_build_object('type', 'Feature',
      'geometry', COALESCE(feat.geometry_geojson, ST_AsGeoJSON(feat.geometry, 7)::jsonb),
      'properties', feat.properties_json,
      '_meta', jsonb_build_object('filename', 'importado-de-' || layer.name, 'filetype', 'geojson')),
    layer.data_source_key);

  IF mat IS NULL THEN
    PERFORM public._autofill_matricula(new_prop_id, public._intel_core(feat.geometry, _feature_id, false));
  END IF;

  PERFORM public.run_property_diagnostics(new_prop_id);

  BEGIN
    UPDATE public.organization_onboarding SET has_created_property = true, updated_at = now()
    WHERE organization_id = org_id;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN new_prop_id;
END $$;
REVOKE ALL ON FUNCTION public.import_layer_feature_as_property(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_layer_feature_as_property(uuid, uuid, text) TO authenticated;

-- ---------- tiles: atributos úteis no zoom alto -------------------------
CREATE OR REPLACE FUNCTION public.get_vector_tile_bin(_layer_id uuid, _z integer, _x integer, _y integer)
RETURNS bytea LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _allowed boolean; _tile bytea; _env geometry; _px double precision;
BEGIN
  -- service_role (rota de tiles) chega sem auth.uid(): a rota faz a checagem de assinatura
  IF auth.uid() IS NOT NULL AND NOT public.has_active_access() THEN RETURN NULL; END IF;
  SELECT (l.visible_to_users = true) OR public.is_super_admin() INTO _allowed
  FROM public.data_layers l WHERE l.id = _layer_id;
  IF NOT COALESCE(_allowed, false) THEN RETURN NULL; END IF;
  _env := ST_TileEnvelope(_z, _x, _y);
  IF _z < 8 THEN
    _px := (ST_XMax(_env) - ST_XMin(_env)) / 512;
    SELECT ST_AsMVT(m.*, 'points', 512, 'geom') INTO _tile FROM (
      SELECT ST_AsMVTGeom(g, _env, 512, 0, false) AS geom, n FROM (
        SELECT ST_SnapToGrid(p.geom, _px) AS g, count(*)::int AS n
        FROM public.data_layer_points p
        WHERE p.layer_id = _layer_id AND p.geom && _env
        GROUP BY 1
      ) s
    ) m WHERE m.geom IS NOT NULL;
  ELSIF _z < 11 THEN
    SELECT ST_AsMVT(m.*, 'features', 2048, 'geom') INTO _tile FROM (
      SELECT ST_AsMVTGeom(f.geometry_3857_low, _env, 2048, 16, true) AS geom,
             f.id::text AS id, COALESCE(f.external_id,'') AS cod_imovel,
             COALESCE(f.status_label,'') AS cond
      FROM public.data_layer_features f
      WHERE f.layer_id = _layer_id AND f.geometry_3857_low && _env
    ) m WHERE m.geom IS NOT NULL;
  ELSE
    SELECT ST_AsMVT(m.*, 'features', 4096, 'geom') INTO _tile FROM (
      SELECT ST_AsMVTGeom(f.geometry_3857, _env, 4096, 64, true) AS geom,
             f.id::text AS id, COALESCE(f.external_id,'') AS cod_imovel,
             COALESCE(f.area_ha,0)::float AS area_ha, COALESCE(f.municipality,'') AS municipio,
             COALESCE(f.status_label,'') AS cond,
             COALESCE(f.denominacao,'') AS nome,
             COALESCE(array_to_string(f.matriculas, ', '),'') AS mat
      FROM public.data_layer_features f
      WHERE f.layer_id = _layer_id AND f.geometry_3857 && _env
    ) m WHERE m.geom IS NOT NULL;
  END IF;
  RETURN COALESCE(_tile, ''::bytea);
END $$;
REVOKE EXECUTE ON FUNCTION public.get_vector_tile_bin(uuid,integer,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vector_tile_bin(uuid,integer,integer,integer) TO authenticated, service_role;

-- funções antigas/obsoletas que liam o GeoJSON duplicado
DROP FUNCTION IF EXISTS public.get_features_in_bbox(uuid, numeric, numeric, numeric, numeric, int);

-- ---------- matrícula automática no imóvel da carteira ------------------
-- Quando o imóvel não tem matrícula e a ficha encontra uma com confiança
-- alta (parcela SIGEF que coincide com o imóvel), ela é preenchida.
CREATE OR REPLACE FUNCTION public._autofill_matricula(_property_id uuid, _intel jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c jsonb; mats text;
BEGIN
  SELECT string_agg(x->>'matricula', ', ' ORDER BY x->>'matricula') INTO mats
  FROM jsonb_array_elements(COALESCE(_intel->'matriculas', '[]')) x
  WHERE x->>'confianca' = 'alta';
  IF mats IS NULL THEN RETURN; END IF;
  SELECT x INTO c FROM jsonb_array_elements(_intel->'matriculas') x WHERE x->>'confianca' = 'alta' LIMIT 1;
  UPDATE public.rural_properties SET
    matricula_number = mats,
    matricula_source = 'sigef'::matricula_source,
    matricula_confiabilidade = 'alta'::confiabilidade,
    sigef_status = 'certificado'::sigef_status
  WHERE id = _property_id AND (matricula_number IS NULL OR btrim(matricula_number) = '');
END $$;
REVOKE ALL ON FUNCTION public._autofill_matricula(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._autofill_matricula(uuid, jsonb) TO service_role;

-- liga o preenchimento à verificação do monitoramento
CREATE OR REPLACE FUNCTION public.tg_monitor_state_autofill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.intel IS NOT NULL THEN PERFORM public._autofill_matricula(NEW.property_id, NEW.intel); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_monitor_state_autofill ON public.property_monitor_state;
CREATE TRIGGER trg_monitor_state_autofill AFTER INSERT OR UPDATE OF intel ON public.property_monitor_state
FOR EACH ROW EXECUTE FUNCTION public.tg_monitor_state_autofill();

-- ficha completa salva no imóvel (sem custo de consulta para quem só vê)
CREATE OR REPLACE FUNCTION public.refresh_property_intel(_property_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid; subj geometry; res jsonb;
BEGIN
  SELECT organization_id INTO org FROM public.rural_properties WHERE id = _property_id;
  IF org IS NULL OR NOT (public.is_org_member(org) OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Imóvel não encontrado';
  END IF;
  IF NOT public.has_active_access() THEN
    RAISE EXCEPTION 'Assinatura inativa ou período de teste encerrado' USING ERRCODE = '42501';
  END IF;
  subj := public._property_subject(_property_id);
  IF subj IS NULL THEN RAISE EXCEPTION 'Imóvel sem geometria: importe o perímetro ou informe o código do CAR'; END IF;
  res := public._intel_core(subj, NULL, false);
  INSERT INTO public.property_monitor_state (property_id, organization_id, last_run_at, summary, intel)
  VALUES (_property_id, org, now(), res->'resumo', res)
  ON CONFLICT (property_id) DO UPDATE SET last_run_at = now(), summary = EXCLUDED.summary, intel = EXCLUDED.intel;
  INSERT INTO public.intel_usage (user_id, organization_id, action, ref)
  VALUES (auth.uid(), org, 'refresh_property_intel', _property_id::text);
  UPDATE public.rural_properties SET last_consultation_at = now() WHERE id = _property_id;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.refresh_property_intel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_property_intel(uuid) TO authenticated, service_role;

-- ---------- estatísticas da camada (contagem e extensão) ---------------
CREATE OR REPLACE FUNCTION public.refresh_layer_stats(_layer_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e geometry; n int;
BEGIN
  SELECT count(*), ST_SetSRID(ST_Extent(geometry)::geometry, 4326) INTO n, e
  FROM public.data_layer_features WHERE layer_id = _layer_id;
  UPDATE public.data_layers SET feature_count = COALESCE(n, 0),
    extent = CASE WHEN e IS NULL THEN NULL
                  ELSE jsonb_build_array(ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e)) END
  WHERE id = _layer_id;
END $$;
REVOKE ALL ON FUNCTION public.refresh_layer_stats(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_layer_stats(uuid) TO service_role;
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT id FROM public.data_layers LOOP PERFORM public.refresh_layer_stats(r.id); END LOOP;
END $$;

-- ---------- fim de importação (substitui o trabalho da edge function) -----
CREATE OR REPLACE FUNCTION public.finalize_layer_import(_job_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE j record; k text; n_feat int; n_link int := 0; mon jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN RAISE EXCEPTION 'Apenas super admin'; END IF;
  SELECT * INTO j FROM public.integration_jobs WHERE id = _job_id;
  IF NOT FOUND OR j.layer_id IS NULL THEN RAISE EXCEPTION 'Execução sem camada'; END IF;
  SELECT kind INTO k FROM public.data_layers WHERE id = j.layer_id;
  SELECT count(*) INTO n_feat FROM public.data_layer_features WHERE layer_id = j.layer_id;
  PERFORM public.refresh_layer_stats(j.layer_id);
  IF k = 'car' THEN n_link := public.link_car_features_to_properties(j.layer_id); END IF;
  UPDATE public.data_layers SET last_sync_at = now(), status = 'ativa' WHERE id = j.layer_id;
  BEGIN
    mon := public.run_monitoring_all(j.layer_id);
  EXCEPTION WHEN OTHERS THEN mon := jsonb_build_object('erro', SQLERRM);
  END;
  UPDATE public.integration_jobs SET
    status = CASE WHEN n_feat = 0 THEN 'erro' ELSE 'sucesso' END::integration_job_status,
    features_imported = n_feat, properties_linked = n_link, finished_at = now(),
    tiles_status = NULL, tiles_done = 0, tiles_saved = 0, tiles_total = NULL,
    log = format('%s feições na camada, %s imóveis vinculados, %s alertas novos no monitoramento.',
                 n_feat, n_link, COALESCE(mon->>'novos_alertas', '0'))
  WHERE id = _job_id;
  RETURN jsonb_build_object('features', n_feat, 'linked', n_link, 'monitoramento', mon,
                            'failed', COALESCE(j.failed_features, 0));
END $$;
REVOKE ALL ON FUNCTION public.finalize_layer_import(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_layer_import(uuid) TO authenticated, service_role;

-- ---------- catálogo de fontes oficiais (importação automática) ----------
-- protocol: wfs | arcgis. uf_filter: campo e formato (ibge = código numérico).
-- drop_pattern: campos com dado pessoal que não são gravados (LGPD).
ALTER TABLE public.integration_jobs ADD COLUMN IF NOT EXISTS remote_offset int NOT NULL DEFAULT 0;

INSERT INTO public.integration_providers (key, name, description, kind, layer_type, layer_kind, default_color, status, config) VALUES
 ('sigef-incra', 'SIGEF — INCRA (Geoportal)',
  'Parcelas certificadas com número de matrícula, cartório (CNS) e data de registro. Base da matrícula do imóvel e dos confrontantes.',
  'wms_wfs', 'sigef', 'sigef', '#e11d48', 'ativo',
  '{"protocol":"wfs","url":"https://geoportal.incra.gov.br/geoserver/ows","type_name":"geonode:sigef_geo","srs":"EPSG:4674","uf_filter":{"field":"uf_id","format":"ibge"},"page_size":1000,"name_template":"SIGEF — {UF}","attribution":"INCRA / SIGEF","drop_pattern":"cpf|cnpj"}'),
 ('car-consulta-publica', 'CAR — Consulta pública (SICAR)',
  'Perímetros dos imóveis do CAR com condição e situação da análise.',
  'wms_wfs', 'car', 'car', '#22c55e', 'ativo',
  '{"protocol":"wfs","url":"https://consulta.car.gov.br/geoserver/consulta_publica/wfs","type_name":"consulta_publica:iru","srs":"EPSG:4674","uf_filter":{"field":"cod_imovel","format":"car_prefix"},"page_size":1000,"name_template":"CAR — {UF}","attribution":"SFB / SICAR","drop_pattern":"cpf|cnpj"}'),
 ('ibama-embargos', 'IBAMA — Áreas embargadas',
  'Termos de embargo do IBAMA com polígono, data e infração.',
  'rest_api', 'embargo', 'embargo', '#f97316', 'ativo',
  '{"protocol":"arcgis","url":"https://pamgia.ibama.gov.br/server/rest/services/SISCOM/publico/MapServer/3","uf_filter":{"field":"uf","format":"sigla"},"page_size":1000,"name_template":"IBAMA Embargos — {UF}","attribution":"IBAMA","drop_pattern":"cpf|cnpj|nom_pessoa|nome_pessoa|infrator|autuado|responsavel"}'),
 ('inpe-deter-amz', 'INPE — DETER Amazônia',
  'Alertas diários de desmatamento e degradação na Amazônia Legal.',
  'wms_wfs', 'desmatamento', 'alerta_desmatamento', '#dc2626', 'ativo',
  '{"protocol":"wfs","url":"https://terrabrasilis.dpi.inpe.br/geoserver/ows","type_name":"deter-amz:deter_amz","srs":"EPSG:4674","uf_filter":{"field":"uf","format":"sigla"},"page_size":1000,"name_template":"DETER Amazônia — {UF}","attribution":"INPE / TerraBrasilis (CC BY-SA 4.0)"}'),
 ('inpe-deter-cerrado', 'INPE — DETER Cerrado',
  'Alertas de desmatamento no Cerrado.',
  'wms_wfs', 'desmatamento', 'alerta_desmatamento', '#ef4444', 'ativo',
  '{"protocol":"wfs","url":"https://terrabrasilis.dpi.inpe.br/geoserver/ows","type_name":"deter-cerrado-nb:deter_cerrado","srs":"EPSG:4674","uf_filter":{"field":"uf","format":"sigla"},"page_size":1000,"name_template":"DETER Cerrado — {UF}","attribution":"INPE / TerraBrasilis (CC BY-SA 4.0)"}'),
 ('inpe-prodes-mata-atlantica', 'INPE — PRODES Mata Atlântica',
  'Desmatamento anual mapeado na Mata Atlântica.',
  'wms_wfs', 'desmatamento', 'desmatamento', '#b91c1c', 'ativo',
  '{"protocol":"wfs","url":"https://terrabrasilis.dpi.inpe.br/geoserver/ows","type_name":"prodes-mata-atlantica-nb:yearly_deforestation","srs":"EPSG:4674","uf_filter":{"field":"state","format":"sigla"},"page_size":1000,"name_template":"PRODES Mata Atlântica — {UF}","attribution":"INPE / TerraBrasilis (CC BY-SA 4.0)"}'),
 ('funai-terras-indigenas', 'FUNAI — Terras indígenas',
  'Polígonos das terras indígenas com fase do processo.',
  'wms_wfs', 'outros', 'terra_indigena', '#a855f7', 'ativo',
  '{"protocol":"wfs","url":"https://geoserver.funai.gov.br/geoserver/Funai/ows","type_name":"Funai:tis_poligonais","srs":"EPSG:4674","national":true,"page_size":1000,"name_template":"Terras indígenas — Brasil","attribution":"FUNAI"}'),
 ('mma-unidades-conservacao', 'MMA — Unidades de conservação (CNUC)',
  'Unidades de conservação federais, estaduais e municipais.',
  'rest_api', 'outros', 'uc', '#16a34a', 'ativo',
  '{"protocol":"arcgis","url":"https://geo.infrasa.gov.br/server/rest/services/Hosted/ucs_cnuc/FeatureServer/0","national":true,"page_size":1000,"name_template":"Unidades de conservação — Brasil","attribution":"MMA / CNUC"}'),
 ('incra-quilombolas', 'Territórios quilombolas',
  'Comunidades quilombolas com fase do processo de titulação.',
  'wms_wfs', 'outros', 'quilombola', '#b45309', 'ativo',
  '{"protocol":"wfs","url":"https://cmr.funai.gov.br/geoserver/ows","type_name":"CMR-PUBLICO:lim_quilombolas_a","srs":"EPSG:4674","national":true,"page_size":1000,"name_template":"Quilombolas — Brasil","attribution":"INCRA / FUNAI CMR"}'),
 ('ana-outorgas-subterraneas', 'ANA — Outorgas subterrâneas (estaduais)',
  'Poços outorgados pelos órgãos estaduais (pontos).',
  'rest_api', 'outros', 'outorga', '#0ea5e9', 'ativo',
  '{"protocol":"arcgis","url":"https://portal1.snirh.gov.br/server/rest/services/Hosted/outorgas_estaduais_subterraneas/FeatureServer/0","uf_filter":{"field":"ing_sg_ufmunicipio","format":"sigla"},"page_size":1000,"name_template":"Outorgas subterrâneas — {UF}","attribution":"ANA / SNIRH","drop_pattern":"cpf|cnpj|emp_nm_responsavel"}'),
 ('ana-outorgas-superficiais', 'ANA — Outorgas superficiais (estaduais)',
  'Captações superficiais outorgadas pelos órgãos estaduais (pontos).',
  'rest_api', 'outros', 'outorga', '#38bdf8', 'ativo',
  '{"protocol":"arcgis","url":"https://portal1.snirh.gov.br/arcgis/rest/services/DADOSABERTOS/outorgas_estaduais_superficial/MapServer/0","uf_filter":{"field":"ing_sg_ufmunicipio","format":"sigla"},"page_size":1000,"name_template":"Outorgas superficiais — {UF}","attribution":"ANA / SNIRH","drop_pattern":"cpf|cnpj|emp_nm_responsavel"}')
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name, description = EXCLUDED.description, kind = EXCLUDED.kind,
  layer_type = EXCLUDED.layer_type, layer_kind = EXCLUDED.layer_kind,
  default_color = EXCLUDED.default_color, config = EXCLUDED.config;

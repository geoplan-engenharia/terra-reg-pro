-- 0010 — Acesso pago também no banco (achados da verificação de segurança da Lovable)
--
-- 1) Escritas só com assinatura ativa ou período de teste válido. Antes, a tela bloqueava
--    (TrialGuard), mas pela API um membro com teste vencido ainda conseguia criar e editar
--    imóveis, licenças, clientes etc. Políticas RESTRITIVAS somam-se (AND) às atuais por
--    papel/organização. Leitura continua liberada, para o cliente ver e exportar o que é dele.
--    Super admin passa (has_active_access() já inclui is_super_admin()). Funções SECURITY
--    DEFINER do sistema (monitoramento diário etc.) não passam por RLS.
DO $$ BEGIN
  IF to_regclass('public.rural_properties') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.rural_properties';
    EXECUTE 'CREATE POLICY "active access insert" ON public.rural_properties AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.rural_properties') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.rural_properties';
    EXECUTE 'CREATE POLICY "active access update" ON public.rural_properties AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.rural_properties') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.rural_properties';
    EXECUTE 'CREATE POLICY "active access delete" ON public.rural_properties AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_geometries') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.property_geometries';
    EXECUTE 'CREATE POLICY "active access insert" ON public.property_geometries AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_geometries') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.property_geometries';
    EXECUTE 'CREATE POLICY "active access update" ON public.property_geometries AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_geometries') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.property_geometries';
    EXECUTE 'CREATE POLICY "active access delete" ON public.property_geometries AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_registry_data') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.property_registry_data';
    EXECUTE 'CREATE POLICY "active access insert" ON public.property_registry_data AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_registry_data') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.property_registry_data';
    EXECUTE 'CREATE POLICY "active access update" ON public.property_registry_data AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_registry_data') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.property_registry_data';
    EXECUTE 'CREATE POLICY "active access delete" ON public.property_registry_data AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_diagnostics') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.property_diagnostics';
    EXECUTE 'CREATE POLICY "active access insert" ON public.property_diagnostics AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_diagnostics') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.property_diagnostics';
    EXECUTE 'CREATE POLICY "active access update" ON public.property_diagnostics AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.property_diagnostics') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.property_diagnostics';
    EXECUTE 'CREATE POLICY "active access delete" ON public.property_diagnostics AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.environmental_analysis') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.environmental_analysis';
    EXECUTE 'CREATE POLICY "active access insert" ON public.environmental_analysis AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.environmental_analysis') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.environmental_analysis';
    EXECUTE 'CREATE POLICY "active access update" ON public.environmental_analysis AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.environmental_analysis') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.environmental_analysis';
    EXECUTE 'CREATE POLICY "active access delete" ON public.environmental_analysis AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.environmental_licenses') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.environmental_licenses';
    EXECUTE 'CREATE POLICY "active access insert" ON public.environmental_licenses AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.environmental_licenses') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.environmental_licenses';
    EXECUTE 'CREATE POLICY "active access update" ON public.environmental_licenses AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.environmental_licenses') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.environmental_licenses';
    EXECUTE 'CREATE POLICY "active access delete" ON public.environmental_licenses AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.license_alerts') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.license_alerts';
    EXECUTE 'CREATE POLICY "active access insert" ON public.license_alerts AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.license_alerts') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.license_alerts';
    EXECUTE 'CREATE POLICY "active access update" ON public.license_alerts AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.license_alerts') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.license_alerts';
    EXECUTE 'CREATE POLICY "active access delete" ON public.license_alerts AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.monitoring_alerts') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.monitoring_alerts';
    EXECUTE 'CREATE POLICY "active access insert" ON public.monitoring_alerts AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.monitoring_alerts') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.monitoring_alerts';
    EXECUTE 'CREATE POLICY "active access update" ON public.monitoring_alerts AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.monitoring_alerts') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.monitoring_alerts';
    EXECUTE 'CREATE POLICY "active access delete" ON public.monitoring_alerts AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.clients') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.clients';
    EXECUTE 'CREATE POLICY "active access insert" ON public.clients AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.clients') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.clients';
    EXECUTE 'CREATE POLICY "active access update" ON public.clients AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.clients') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.clients';
    EXECUTE 'CREATE POLICY "active access delete" ON public.clients AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.diagnostic_rules') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.diagnostic_rules';
    EXECUTE 'CREATE POLICY "active access insert" ON public.diagnostic_rules AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.diagnostic_rules') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.diagnostic_rules';
    EXECUTE 'CREATE POLICY "active access update" ON public.diagnostic_rules AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.diagnostic_rules') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.diagnostic_rules';
    EXECUTE 'CREATE POLICY "active access delete" ON public.diagnostic_rules AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.consultation_history') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access insert" ON public.consultation_history';
    EXECUTE 'CREATE POLICY "active access insert" ON public.consultation_history AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.consultation_history') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access update" ON public.consultation_history';
    EXECUTE 'CREATE POLICY "active access update" ON public.consultation_history AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.has_active_access()) WITH CHECK (public.has_active_access())';
  END IF;
END $$;
DO $$ BEGIN
  IF to_regclass('public.consultation_history') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "active access delete" ON public.consultation_history';
    EXECUTE 'CREATE POLICY "active access delete" ON public.consultation_history AS RESTRICTIVE FOR DELETE TO authenticated USING (public.has_active_access())';
  END IF;
END $$;

-- 2) Funções chamadas pelo usuário que gravam dados: mesma regra.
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
  IF NOT public.has_active_access() THEN
    RAISE EXCEPTION 'Assinatura inativa ou período de teste encerrado' USING ERRCODE = '42501';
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

CREATE OR REPLACE FUNCTION public.run_property_monitoring(_property_id uuid)
RETURNS int LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid;
BEGIN
  SELECT organization_id INTO org FROM public.rural_properties WHERE id = _property_id;
  IF org IS NULL THEN RAISE EXCEPTION 'Imóvel não encontrado'; END IF;
  IF NOT (public.is_org_member(org) OR public.is_super_admin()) THEN RAISE EXCEPTION 'Permissão negada'; END IF;
  IF NOT public.has_active_access() THEN
    RAISE EXCEPTION 'Assinatura inativa ou período de teste encerrado' USING ERRCODE = '42501';
  END IF;
  RETURN public._run_property_monitoring(_property_id);
END $$;

-- 3) spatial_ref_sys (tabela do PostGIS no schema public) estava gravável por anon e
--    authenticated pela API. Só leitura.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES ON public.spatial_ref_sys FROM anon, authenticated;

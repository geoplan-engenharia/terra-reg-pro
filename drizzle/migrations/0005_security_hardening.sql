-- =====================================================================
-- 0005 — Endurecimento de segurança (auditoria de 16/12/2026)
--   C1  usuário não pode se promover a super admin nem trocar de organização
--   C2  assinatura só é alterada por super admin / service role
--   A1  papéis valem só na organização do próprio perfil
--   A2  planos e fontes de dados são globais: só super admin altera
--   A3  base geoespacial não pode ser baixada em massa pela API
--   A4  trial e limites de plano reforçados no servidor
--   M2  funções SECURITY DEFINER sem checagem de organização
--   B1  convite amarrado ao e-mail convidado
-- =====================================================================

-- ---------- helpers de autorização ------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT p.is_super_admin FROM public.profiles p
                   WHERE p.id = _user_id AND _user_id = auth.uid()), false)
$$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id AND p.organization_id = ur.organization_id
    WHERE ur.user_id = _user_id AND ur.role = _role)
$$;

CREATE OR REPLACE FUNCTION public.has_any_role(_user_id uuid, _roles public.app_role[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id AND p.organization_id = ur.organization_id
    WHERE ur.user_id = _user_id AND ur.role = ANY(_roles))
$$;

CREATE OR REPLACE FUNCTION public.is_user_in_org(_user_id uuid, _org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND organization_id = _org_id)
$$;

-- acesso pago: assinatura ativa ou teste dentro do prazo
CREATE OR REPLACE FUNCTION public._org_has_access(_org_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.organization_subscriptions s
    WHERE s.organization_id = _org_id
      AND (s.status::text IN ('ativo', 'vitalicio')
           OR (s.status::text = 'trial' AND (s.expires_at IS NULL OR s.expires_at > now()))))
$$;

CREATE OR REPLACE FUNCTION public.has_active_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin() OR public._org_has_access(public.current_org_id())
$$;

REVOKE ALL ON FUNCTION public.is_user_in_org(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._org_has_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_user_in_org(uuid, uuid), public._org_has_access(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.has_active_access() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_super_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_active_access(), public.is_super_admin(uuid) TO authenticated, service_role;

-- ---------- C1: profiles ----------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NOT public.is_super_admin() AND (
       NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin
    OR NEW.email IS DISTINCT FROM OLD.email) THEN
    RAISE EXCEPTION 'Alteração não permitida' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_protect_profile_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_columns BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

DROP POLICY IF EXISTS "user updates own profile" ON public.profiles;
CREATE POLICY "user updates own profile" ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- ---------- A1: user_roles --------------------------------------------
DROP POLICY IF EXISTS "admin manages roles" ON public.user_roles;
CREATE POLICY "admin manages roles" ON public.user_roles FOR ALL TO authenticated
  USING (organization_id = public.current_org_id() AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (organization_id = public.current_org_id() AND public.has_role(auth.uid(), 'admin')
              AND public.is_user_in_org(user_id, organization_id));

-- ---------- C2 / A2: assinaturas, planos, fontes ----------------------
DROP POLICY IF EXISTS "admin updates own subscription" ON public.organization_subscriptions;
DROP POLICY IF EXISTS "admin inserts own subscription" ON public.organization_subscriptions;
DROP POLICY IF EXISTS "admin manages plans" ON public.subscription_plans;
DROP POLICY IF EXISTS "admin manages data sources" ON public.data_sources;
DROP POLICY IF EXISTS "super_admin manages data sources" ON public.data_sources;
CREATE POLICY "super_admin manages data sources" ON public.data_sources FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- ---------- A3: base geoespacial sem leitura direta -------------------
-- O app lê feições só por funções (get_feature_details, property_intel,
-- search_properties) e por tiles; o super admin mantém acesso total.
DROP POLICY IF EXISTS "auth reads features of visible layers" ON public.data_layer_features;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.get_features_density(uuid, integer) FROM PUBLIC, anon, authenticated;
EXCEPTION WHEN undefined_function THEN NULL; END $$;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.get_features_in_bbox(uuid, numeric, numeric, numeric, numeric, integer) FROM PUBLIC, anon, authenticated;
EXCEPTION WHEN undefined_function THEN NULL; END $$;

-- ---------- M2: funções expostas --------------------------------------
REVOKE ALL ON FUNCTION public.link_car_features_to_properties(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_car_features_to_properties(uuid) TO service_role;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.seed_default_diagnostic_rules(uuid) FROM PUBLIC, anon, authenticated;
EXCEPTION WHEN undefined_function THEN NULL; END $$;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.sync_data_layer_simulated(text, public.layer_type, text, text) FROM PUBLIC, anon;
EXCEPTION WHEN undefined_function THEN NULL; END $$;

DO $$ BEGIN
  IF to_regprocedure('public._run_property_diagnostics_impl(uuid)') IS NULL THEN
    ALTER FUNCTION public.run_property_diagnostics(uuid) RENAME TO _run_property_diagnostics_impl;
  END IF;
  IF to_regprocedure('public._refresh_license_alerts_impl(uuid)') IS NULL THEN
    ALTER FUNCTION public.refresh_license_alerts(uuid) RENAME TO _refresh_license_alerts_impl;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._run_property_diagnostics_impl(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._refresh_license_alerts_impl(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.run_property_diagnostics(_property_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() AND NOT EXISTS (
     SELECT 1 FROM public.rural_properties
      WHERE id = _property_id AND organization_id = public.current_org_id()) THEN
    RAISE EXCEPTION 'Imóvel não encontrado nesta organização' USING ERRCODE = '42501';
  END IF;
  PERFORM public._run_property_diagnostics_impl(_property_id);
END $$;

CREATE OR REPLACE FUNCTION public.refresh_license_alerts(_license_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() AND NOT EXISTS (
     SELECT 1 FROM public.environmental_licenses
      WHERE id = _license_id AND organization_id = public.current_org_id()) THEN
    RETURN;
  END IF;
  PERFORM public._refresh_license_alerts_impl(_license_id);
END $$;
REVOKE ALL ON FUNCTION public.run_property_diagnostics(uuid), public.refresh_license_alerts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_property_diagnostics(uuid), public.refresh_license_alerts(uuid) TO authenticated, service_role;

-- ---------- A4: trial e limites no servidor ----------------------------
CREATE OR REPLACE FUNCTION public.enforce_plan_limits()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _max int; _used int;
BEGIN
  IF auth.uid() IS NULL OR public.is_super_admin() THEN RETURN NEW; END IF;
  IF NOT public._org_has_access(NEW.organization_id) THEN
    RAISE EXCEPTION 'Assinatura inativa ou período de teste encerrado' USING ERRCODE = '42501';
  END IF;
  SELECT CASE TG_TABLE_NAME WHEN 'rural_properties' THEN sp.max_properties ELSE sp.max_licenses END
    INTO _max
  FROM public.organization_subscriptions s JOIN public.subscription_plans sp ON sp.key = s.plan_key
  WHERE s.organization_id = NEW.organization_id;
  IF TG_TABLE_NAME = 'rural_properties' THEN
    SELECT count(*) INTO _used FROM public.rural_properties WHERE organization_id = NEW.organization_id;
  ELSE
    SELECT count(*) INTO _used FROM public.environmental_licenses WHERE organization_id = NEW.organization_id;
  END IF;
  IF _max IS NOT NULL AND _max > 0 AND _used >= _max THEN
    RAISE EXCEPTION 'Limite do plano atingido (% de %)', _used, _max USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_plan_limits() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_enforce_plan_limits ON public.rural_properties;
CREATE TRIGGER trg_enforce_plan_limits BEFORE INSERT ON public.rural_properties
  FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();
DROP TRIGGER IF EXISTS trg_enforce_plan_limits ON public.environmental_licenses;
CREATE TRIGGER trg_enforce_plan_limits BEFORE INSERT ON public.environmental_licenses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();

-- ---------- M1: cache de tiles sempre privado --------------------------
DO $$ BEGIN
  INSERT INTO storage.buckets (id, name, public) VALUES ('vector-tiles-cache', 'vector-tiles-cache', false)
  ON CONFLICT (id) DO UPDATE SET public = false;
EXCEPTION WHEN undefined_table THEN NULL; END $$;

-- ---------- B1: convites ----------------------------------------------
CREATE OR REPLACE FUNCTION public.get_invite_preview(_token text)
RETURNS TABLE(email text, role public.app_role, status public.invite_status,
              expires_at timestamptz, organization_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.email, i.role, i.status, i.expires_at, o.name
  FROM public.org_invites i JOIN public.organizations o ON o.id = i.organization_id
  WHERE length(_token) >= 32 AND i.token = _token LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.get_invite_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_org_id uuid; org_name text; org_slug text; invite_token text;
        invite_row public.org_invites%ROWTYPE;
BEGIN
  invite_token := NEW.raw_user_meta_data->>'invite_token';
  IF invite_token IS NOT NULL AND invite_token <> '' THEN
    SELECT * INTO invite_row FROM public.org_invites
     WHERE token = invite_token AND status = 'pendente' AND expires_at > now()
       AND lower(email) = lower(NEW.email)
     LIMIT 1;
    IF invite_row.id IS NOT NULL THEN
      INSERT INTO public.profiles (id, organization_id, full_name, email)
      VALUES (NEW.id, invite_row.organization_id,
              COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email), NEW.email);
      INSERT INTO public.user_roles (user_id, organization_id, role)
      VALUES (NEW.id, invite_row.organization_id, invite_row.role);
      UPDATE public.org_invites SET status = 'aceito' WHERE id = invite_row.id;
      RETURN NEW;
    END IF;
  END IF;
  org_name := COALESCE(NULLIF(NEW.raw_user_meta_data->>'org_name', ''), NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
                       'Escritório de ' || split_part(NEW.email, '@', 1));
  org_slug := lower(regexp_replace(org_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(NEW.id::text, 1, 8);
  INSERT INTO public.organizations (name, slug) VALUES (org_name, org_slug) RETURNING id INTO new_org_id;
  INSERT INTO public.profiles (id, organization_id, full_name, email)
  VALUES (NEW.id, new_org_id, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email), NEW.email);
  INSERT INTO public.user_roles (user_id, organization_id, role) VALUES (NEW.id, new_org_id, 'admin');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

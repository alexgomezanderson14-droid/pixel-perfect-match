CREATE TABLE public.municipios (id text PRIMARY KEY, nombre text NOT NULL);
INSERT INTO public.municipios VALUES ('alfas-del-pi','l’Alfàs del Pi'),('la-nucia','La Nucía');
GRANT SELECT ON public.municipios TO anon, authenticated; GRANT ALL ON public.municipios TO service_role;
ALTER TABLE public.municipios ENABLE ROW LEVEL SECURITY;
CREATE POLICY municipios_read ON public.municipios FOR SELECT TO anon, authenticated USING (true);
ALTER TABLE public.penyes ADD COLUMN municipio_id text NOT NULL DEFAULT 'alfas-del-pi' REFERENCES public.municipios(id);
CREATE INDEX penyes_municipio_nombre_idx ON public.penyes(municipio_id,nombre,id);
ALTER TABLE public.actos ADD COLUMN origen text NOT NULL DEFAULT 'app';
ALTER TABLE public.actos ADD COLUMN municipio_id text REFERENCES public.municipios(id);
ALTER TABLE public.actos ADD COLUMN fuente_oficial_url text;
CREATE INDEX actos_municipio_dia_idx ON public.actos(municipio_id,dia,id);
CREATE TABLE public.municipio_content (municipio_id text NOT NULL REFERENCES public.municipios(id), clave text NOT NULL, valor text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(municipio_id,clave));
GRANT SELECT ON public.municipio_content TO anon; GRANT SELECT,INSERT,UPDATE,DELETE ON public.municipio_content TO authenticated; GRANT ALL ON public.municipio_content TO service_role;
ALTER TABLE public.municipio_content ENABLE ROW LEVEL SECURITY;
CREATE POLICY municipio_content_read_anon ON public.municipio_content FOR SELECT TO anon USING (left(clave,8)<>'private_');
CREATE POLICY municipio_content_read_auth ON public.municipio_content FOR SELECT TO authenticated USING (left(clave,8)<>'private_' OR (select private.es_admin_penyera()));
CREATE POLICY municipio_content_insert ON public.municipio_content FOR INSERT TO authenticated WITH CHECK ((select private.es_admin_penyera()));
CREATE POLICY municipio_content_update ON public.municipio_content FOR UPDATE TO authenticated USING ((select private.es_admin_penyera())) WITH CHECK ((select private.es_admin_penyera()));
CREATE POLICY municipio_content_delete ON public.municipio_content FOR DELETE TO authenticated USING ((select private.es_admin_penyera()));
INSERT INTO public.municipio_content(municipio_id,clave,valor,updated_at) SELECT 'alfas-del-pi',clave,valor,updated_at FROM public.site_content;
INSERT INTO public.municipio_content(municipio_id,clave,valor) VALUES ('la-nucia','penyes_premios_json','[]'),('la-nucia','premios_categorias_json','[]'),('la-nucia','penyes_insignias_json','{}'),('la-nucia','mayorales_titulo','Comisión festera · La Nucía'),('la-nucia','mayorales_texto','Información pendiente de confirmación por fuentes oficiales.'),('la-nucia','hero_titulo','Fiestas de La Nucía'),('la-nucia','hero_subtitulo','LA NUCÍA'),('la-nucia','hero_logo_hidden','true');
CREATE FUNCTION public.validar_municipio_entidad() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
IF TG_TABLE_NAME='penyes' THEN
 IF TG_OP='UPDATE' AND NEW.municipio_id<>OLD.municipio_id THEN RAISE EXCEPTION 'No se puede trasladar una peña entre municipios desde su ficha.'; END IF;
ELSE
 IF NEW.origen NOT IN ('app','oficial') THEN RAISE EXCEPTION 'Origen del acto no válido.'; END IF;
 IF NEW.origen='oficial' AND (NEW.municipio_id IS NULL OR nullif(btrim(NEW.fuente_oficial_url),'') IS NULL) THEN RAISE EXCEPTION 'El programa oficial necesita municipio y fuente oficial.'; END IF;
 IF NEW.origen='app' AND NEW.municipio_id IS NOT NULL THEN RAISE EXCEPTION 'Los eventos comunes no pertenecen a un único municipio.'; END IF;
 IF NEW.origen='oficial' AND NEW.penya_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.penyes WHERE id=NEW.penya_id AND municipio_id=NEW.municipio_id) THEN RAISE EXCEPTION 'La peña y el acto oficial deben ser del mismo municipio.'; END IF;
END IF; RETURN NEW; END $$;
CREATE TRIGGER validar_municipio_penya BEFORE INSERT OR UPDATE ON public.penyes FOR EACH ROW EXECUTE FUNCTION public.validar_municipio_entidad();
CREATE TRIGGER validar_municipio_acto BEFORE INSERT OR UPDATE ON public.actos FOR EACH ROW EXECUTE FUNCTION public.validar_municipio_entidad();
CREATE FUNCTION public.validar_configuracion_municipal() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ DECLARE v jsonb; k text; item jsonb; BEGIN
 IF TG_OP='UPDATE' AND NEW.municipio_id<>OLD.municipio_id THEN RAISE EXCEPTION 'No se pueden mover ajustes entre municipios.'; END IF;
 IF NEW.clave='mayorales_penya_id' AND nullif(NEW.valor,'') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.penyes WHERE id::text=NEW.valor AND municipio_id=NEW.municipio_id) THEN RAISE EXCEPTION 'Los Mayorales deben pertenecer al municipio seleccionado.'; END IF;
 ELSIF NEW.clave IN ('penyas_cards_json','penyes_logos_ficha_json','penyes_perfiles_json','penyes_visitas_json','penyes_miembros_actuales_json') THEN
  v:=NEW.valor::jsonb; IF jsonb_typeof(v)<>'object' THEN RAISE EXCEPTION 'La configuración de fichas debe ser un objeto.'; END IF;
  FOR k IN SELECT jsonb_object_keys(v) LOOP
   IF NOT (NEW.municipio_id='alfas-del-pi' AND k LIKE 'catalog-%') AND NOT EXISTS(SELECT 1 FROM public.penyes WHERE id::text=k AND municipio_id=NEW.municipio_id) THEN RAISE EXCEPTION 'La ficha contiene una peña de otro municipio o inexistente.'; END IF;
  END LOOP;
 ELSIF NEW.clave='penyes_premios_json' THEN
  v:=NEW.valor::jsonb; IF jsonb_typeof(v)<>'array' THEN RAISE EXCEPTION 'Los premios deben ser una lista.'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(v) LOOP
   IF coalesce(item->>'penya_id','')<>'' AND NOT (NEW.municipio_id='alfas-del-pi' AND item->>'penya_id' LIKE 'catalog-%') AND NOT EXISTS(SELECT 1 FROM public.penyes WHERE id::text=item->>'penya_id' AND municipio_id=NEW.municipio_id) THEN RAISE EXCEPTION 'El ganador debe pertenecer al municipio del premio.'; END IF;
   IF NEW.municipio_id<>'alfas-del-pi' AND coalesce(item->>'penya_id','')='' THEN RAISE EXCEPTION 'Selecciona una peña real de este municipio para el premio.'; END IF;
  END LOOP;
 END IF; RETURN NEW; END $$;
CREATE TRIGGER validar_configuracion_municipal BEFORE INSERT OR UPDATE ON public.municipio_content FOR EACH ROW EXECUTE FUNCTION public.validar_configuracion_municipal();
CREATE FUNCTION public.sincronizar_configuracion_alfas() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD); END IF;
 IF TG_TABLE_NAME='site_content' THEN
  IF TG_OP='DELETE' THEN DELETE FROM public.municipio_content WHERE municipio_id='alfas-del-pi' AND clave=OLD.clave; RETURN OLD; END IF;
  INSERT INTO public.municipio_content(municipio_id,clave,valor,updated_at) VALUES('alfas-del-pi',NEW.clave,NEW.valor,NEW.updated_at) ON CONFLICT(municipio_id,clave) DO UPDATE SET valor=excluded.valor,updated_at=excluded.updated_at;
 ELSE
  IF coalesce(NEW.municipio_id,OLD.municipio_id)<>'alfas-del-pi' THEN RETURN coalesce(NEW,OLD); END IF;
  IF TG_OP='DELETE' THEN DELETE FROM public.site_content WHERE clave=OLD.clave; RETURN OLD; END IF;
  INSERT INTO public.site_content(clave,valor,updated_at) VALUES(NEW.clave,NEW.valor,NEW.updated_at) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor,updated_at=excluded.updated_at;
 END IF; RETURN NEW; END $$;
CREATE TRIGGER sincronizar_legacy_alfas AFTER INSERT OR UPDATE OR DELETE ON public.site_content FOR EACH ROW EXECUTE FUNCTION public.sincronizar_configuracion_alfas();
CREATE TRIGGER sincronizar_municipio_alfas AFTER INSERT OR UPDATE OR DELETE ON public.municipio_content FOR EACH ROW EXECUTE FUNCTION public.sincronizar_configuracion_alfas();
DO $$ DECLARE p record; u text; c text; BEGIN FOR p IN SELECT * FROM pg_policies WHERE schemaname IN ('public','storage') AND (coalesce(qual,'') LIKE '%gomezandersonalex@gmail.com%' OR coalesce(with_check,'') LIKE '%gomezandersonalex@gmail.com%') LOOP
 u:=replace(p.qual,'gomezandersonalex@gmail.com','alexgomezanderson14@gmail.com'); c:=replace(p.with_check,'gomezandersonalex@gmail.com','alexgomezanderson14@gmail.com');
 EXECUTE format('ALTER POLICY %I ON %I.%I %s %s',p.policyname,p.schemaname,p.tablename,CASE WHEN u IS NOT NULL THEN 'USING ('||u||')' ELSE '' END,CASE WHEN c IS NOT NULL THEN 'WITH CHECK ('||c||')' ELSE '' END);
END LOOP; END $$;
CREATE OR REPLACE FUNCTION public.actualizar_configuracion_penya(p_penya_id uuid,p_clave text,p_valor jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ DECLARE v_municipio text; v_actual text; v_config jsonb:='{}'; v_result jsonb; BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesión para modificar la ficha.'; END IF;
IF NOT private.es_admin_penyera() AND NOT EXISTS(SELECT 1 FROM public.penya_miembros WHERE penya_id=p_penya_id AND user_id=auth.uid() AND estado='aprobado') THEN RAISE EXCEPTION 'Solo los miembros aprobados de esta peña pueden modificar su ficha.'; END IF;
IF p_clave NOT IN ('penyes_visitas_json','penyes_logos_ficha_json','penyes_perfiles_json','penyes_miembros_actuales_json') THEN RAISE EXCEPTION 'Esta clave no se puede modificar desde la ficha.'; END IF;
SELECT municipio_id INTO v_municipio FROM public.penyes WHERE id=p_penya_id; IF NOT FOUND THEN RAISE EXCEPTION 'No se ha encontrado la peña.'; END IF;
PERFORM pg_advisory_xact_lock(hashtext(v_municipio||':'||p_clave));
SELECT valor INTO v_actual FROM public.municipio_content WHERE municipio_id=v_municipio AND clave=p_clave FOR UPDATE;
BEGIN v_config:=coalesce(v_actual,'{}')::jsonb; IF jsonb_typeof(v_config)<>'object' THEN v_config:='{}'; END IF; EXCEPTION WHEN OTHERS THEN v_config:='{}'; END;
v_result:=jsonb_set(v_config,ARRAY[p_penya_id::text],coalesce(p_valor,'null'::jsonb),true);
INSERT INTO public.municipio_content(municipio_id,clave,valor,updated_at) VALUES(v_municipio,p_clave,v_result::text,now()) ON CONFLICT(municipio_id,clave) DO UPDATE SET valor=excluded.valor,updated_at=excluded.updated_at; RETURN v_result; END $$;
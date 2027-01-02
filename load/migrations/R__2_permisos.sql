-- Roles de la aplicación (repetible: se vuelve a aplicar con cada migración nueva y cubre las tablas nuevas).
--
--   alpa_web    solo lectura; escribe únicamente en el contador del asistente (chat_rate). No ve las conversaciones que
--               guardaba la web anterior (chat_session, chat_message) ni la bitácora de cargas (ingest_run), que guarda
--               errores internos: para mostrarla está v_ingest_run. Sus consultas se cancelan a los veinte segundos.
--   alpa_carga  lee y escribe datos (dim_*, fact_*, pred_*, model_version, fuente_dato, informe_precio_diario,
--               ingest_run); no crea ni borra tablas.
--   alpa_tableros  para Power BI: solo lee las vistas (v_*). Importa tablas enteras, así que tiene diez minutos por consulta.
--
-- También retira el acceso que Supabase da a los roles de su API pública (anon, authenticated): la web se
-- conecta por PostgreSQL y no usa esa API, así que las tablas no tienen por qué quedar expuestas en ella.
--
-- Una tabla con seguridad por filas (RLS) activa devuelve cero filas, sin error, a un rol sin política. Por eso cada
-- rol recibe una política abierta en esas tablas: lo que puede hacer lo limitan los GRANT.
--
-- Se crean sin contraseña y sin permiso de inicio de sesión. Se habilitan con
--   python -m load.migrate --clave-rol alpa_web     (lee ALPA_WEB_PASSWORD)
--   python -m load.migrate --clave-rol alpa_carga   (lee ALPA_CARGA_PASSWORD)
--   python -m load.migrate --clave-rol alpa_tableros   (lee ALPA_TABLEROS_PASSWORD)
-- Las migraciones se ejecutan con el usuario administrador, nunca con estos roles.

DO $permisos$
DECLARE
    rol   TEXT;
    tope  TEXT;
    obj   RECORD;
    chats CONSTANT TEXT[] := ARRAY['chat_session', 'chat_message', 'chat_rate'];
BEGIN
    FOREACH rol IN ARRAY ARRAY['alpa_web', 'alpa_carga', 'alpa_tableros'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = rol) THEN
            BEGIN
                EXECUTE format('CREATE ROLE %I NOLOGIN', rol);
            EXCEPTION WHEN insufficient_privilege THEN
                RAISE WARNING 'Sin permiso para crear el rol %: se omite. Créalo con un usuario administrador.', rol;
            END;
        END IF;
    END LOOP;
    FOR rol, tope IN SELECT r.rolname, x.tope FROM pg_roles r
                     JOIN (VALUES ('alpa_web', '20s'), ('alpa_tableros', '10min')) AS x(nombre, tope) ON x.nombre = r.rolname LOOP
        BEGIN
            EXECUTE format('ALTER ROLE %I SET statement_timeout = %L', rol, tope);
        EXCEPTION WHEN insufficient_privilege THEN
            RAISE WARNING 'Sin permiso para limitar la duración de las consultas de %.', rol;
        END;
    END LOOP;

    FOR obj IN
        SELECT c.relname AS nombre, c.relkind
        FROM pg_class c
        WHERE c.relnamespace = current_schema()::regnamespace
          AND c.relkind IN ('r', 'v')
          AND c.relname ~ '^(dim|fact|pred|chat|v)_|^(model_version|fuente_dato|informe_precio_diario|ingest_run)$'
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alpa_web') THEN
            EXECUTE format('REVOKE ALL ON %I FROM alpa_web', obj.nombre);
            IF obj.nombre = 'chat_rate' THEN
                EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO alpa_web', obj.nombre);
            ELSIF obj.nombre <> ALL (chats) AND obj.nombre <> 'ingest_run' THEN
                EXECUTE format('GRANT SELECT ON %I TO alpa_web', obj.nombre);
            END IF;
        END IF;

        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alpa_carga') THEN
            EXECUTE format('REVOKE ALL ON %I FROM alpa_carga', obj.nombre);
            -- La carga no lee conversaciones.
            IF obj.nombre <> ALL (chats) THEN
                EXECUTE format('GRANT SELECT ON %I TO alpa_carga', obj.nombre);
                IF obj.relkind = 'r' THEN
                    EXECUTE format('GRANT INSERT, UPDATE, DELETE ON %I TO alpa_carga', obj.nombre);
                END IF;
            END IF;
        END IF;

        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alpa_tableros') THEN
            EXECUTE format('REVOKE ALL ON %I FROM alpa_tableros', obj.nombre);
            IF obj.relkind = 'v' THEN
                EXECUTE format('GRANT SELECT ON %I TO alpa_tableros', obj.nombre);
            END IF;
        END IF;
    END LOOP;

    -- El ETL comprueba que la base esté al día antes de cargar.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alpa_carga') THEN
        GRANT SELECT ON schema_migrations, schema_repetibles TO alpa_carga;
    END IF;

    -- Políticas de RLS: solo las que falten, porque CREATE POLICY bloquea la tabla hasta el final de la transacción.
    -- La misma condición está en _faltan_permisos (load/migrate.py).
    FOR obj IN
        SELECT c.relname AS nombre, r.rolname AS rol
        FROM pg_class c JOIN pg_roles r ON r.rolname IN ('alpa_web', 'alpa_carga')
        WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r' AND c.relrowsecurity
          AND c.relname ~ '^(dim|fact|pred|chat)_|^(model_version|fuente_dato|informe_precio_diario|ingest_run|schema_.*)$'
          AND has_table_privilege(r.oid, c.oid, 'SELECT')
          AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = r.rolname)
        ORDER BY 1, 2
    LOOP
        EXECUTE format('CREATE POLICY %1$I ON %2$I TO %1$I USING (true) WITH CHECK (true)', obj.rol, obj.nombre);
    END LOOP;

    -- Secuencias de las columnas SERIAL sobre las que cada rol inserta.
    FOR obj IN
        SELECT s.relname AS secuencia, t.relname AS tabla
        FROM pg_class s
        JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a', 'i') AND d.classid = 'pg_class'::regclass
        JOIN pg_class t ON t.oid = d.refobjid
        WHERE s.relkind = 'S' AND s.relnamespace = current_schema()::regnamespace
          AND t.relname ~ '^(dim|fact|pred|chat)_|^(model_version|ingest_run)$'
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alpa_web') THEN
            EXECUTE format('REVOKE ALL ON SEQUENCE %I FROM alpa_web', obj.secuencia);
        END IF;
        IF obj.tabla <> ALL (chats) AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alpa_carga') THEN
            EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %I TO alpa_carga', obj.secuencia);
        END IF;
    END LOOP;

    -- Antes de PostgreSQL 15 cualquier rol podía crear tablas en el esquema public.
    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM PUBLIC', current_schema());

    FOREACH rol IN ARRAY ARRAY['alpa_web', 'alpa_carga', 'alpa_tableros'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = rol) THEN
            EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', current_schema(), rol);
        END IF;
    END LOOP;

    FOREACH rol IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = rol) THEN
            EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', current_schema(), rol);
            EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', current_schema(), rol);
            -- Tampoco sobre las tablas que este usuario cree después.
            EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM %I', current_schema(), rol);
            EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM %I', current_schema(), rol);
        END IF;
    END LOOP;
END
$permisos$;

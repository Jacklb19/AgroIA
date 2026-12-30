-- 007 · Memoria del asistente y contador diario de mensajes (protege el gasto de la API del modelo).

CREATE TABLE IF NOT EXISTS chat_session (
    id_session UUID PRIMARY KEY,
    user_label VARCHAR(120),
    creada_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ultima_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_message (
    id         SERIAL PRIMARY KEY,
    id_session UUID NOT NULL REFERENCES chat_session(id_session) ON DELETE CASCADE,
    role       VARCHAR(15) NOT NULL CHECK (role IN ('user','assistant','tool')),
    content    TEXT,
    metadata   JSONB,
    creada_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_message_session ON chat_message(id_session, creada_at);

-- clave = "global" o el hash con sal de la IP; la IP nunca se guarda.
CREATE TABLE IF NOT EXISTS chat_rate (
    clave TEXT NOT NULL,
    dia   DATE NOT NULL,
    n     INT  NOT NULL DEFAULT 0,
    PRIMARY KEY (clave, dia)
);

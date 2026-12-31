CREATE SCHEMA plugin_tips;
CREATE SCHEMA "plugin_tips-old";
CREATE TABLE plugin_tips.__drizzle_migrations (
    id integer NOT NULL,
    hash text NOT NULL,
    created_at bigint
);
CREATE SEQUENCE plugin_tips.__drizzle_migrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE plugin_tips.__drizzle_migrations_id_seq OWNED BY plugin_tips.__drizzle_migrations.id;
CREATE TABLE plugin_tips.user_tip_dismissal (
    user_id text NOT NULL,
    tip_id text NOT NULL,
    dismissed_at timestamp without time zone DEFAULT now() NOT NULL
);
CREATE TABLE "plugin_tips-old".__drizzle_migrations (
    id integer NOT NULL,
    hash text NOT NULL,
    created_at bigint
);
CREATE SEQUENCE "plugin_tips-old".__drizzle_migrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE "plugin_tips-old".__drizzle_migrations_id_seq OWNED BY "plugin_tips-old".__drizzle_migrations.id;
CREATE TABLE "plugin_tips-old".user_tip_dismissal (
    user_id text NOT NULL,
    tip_id text NOT NULL,
    dismissed_at timestamp without time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY plugin_tips.__drizzle_migrations ALTER COLUMN id SET DEFAULT nextval('plugin_tips.__drizzle_migrations_id_seq'::regclass);
ALTER TABLE ONLY "plugin_tips-old".__drizzle_migrations ALTER COLUMN id SET DEFAULT nextval('"plugin_tips-old".__drizzle_migrations_id_seq'::regclass);
INSERT INTO plugin_tips.__drizzle_migrations VALUES (1, '351bf0ed00b2a846ac21d16e0b206fbd0f8332c1cbec990248450636834af9dc', 1746316800000);
INSERT INTO "plugin_tips-old".__drizzle_migrations VALUES (1, '351bf0ed00b2a846ac21d16e0b206fbd0f8332c1cbec990248450636834af9dc', 1746316800000);
INSERT INTO "plugin_tips-old".user_tip_dismissal VALUES ('user-1', 'old-tip', '2026-01-02 03:04:05');
SELECT pg_catalog.setval('plugin_tips.__drizzle_migrations_id_seq', 1, true);
SELECT pg_catalog.setval('"plugin_tips-old".__drizzle_migrations_id_seq', 1, true);
ALTER TABLE ONLY plugin_tips.__drizzle_migrations
    ADD CONSTRAINT __drizzle_migrations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY plugin_tips.user_tip_dismissal
    ADD CONSTRAINT user_tip_dismissal_user_id_tip_id_pk PRIMARY KEY (user_id, tip_id);
ALTER TABLE ONLY "plugin_tips-old".__drizzle_migrations
    ADD CONSTRAINT __drizzle_migrations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY "plugin_tips-old".user_tip_dismissal
    ADD CONSTRAINT user_tip_dismissal_user_id_tip_id_pk PRIMARY KEY (user_id, tip_id);

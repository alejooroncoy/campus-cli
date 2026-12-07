-- Oferta pública de verano UPC leída de Banner (la escribe .github/workflows/verano-banner-sync.yml
-- y la lee el build del sitio con scripts/pull-verano-data.mjs). Las mallas no se guardan aquí:
-- siguen en src/data/upc-verano-2027.json y el build recalcula `en_verano` con los cursos de esta fila.
create table if not exists upc_verano_oferta (
  term        text primary key,
  cursos      jsonb       not null,
  secciones   integer     not null check (secciones > 0),
  actualizado timestamptz not null,
  updated_at  timestamptz not null default now()
);

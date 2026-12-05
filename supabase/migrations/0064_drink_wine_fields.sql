-- Wines by the glass get the same fields as a bottle (Sacha, 2026-12-05):
-- producer, wine, colour, country, region, grapes and year. Admin > Bar shows
-- them for wine sections only; beers, softs and the rest keep name + note.
-- The website still reads name ("Producer - Wine") and note ("Region,
-- Country · Grapes · Year"), which the admin builds from these fields.
--
-- Glass wines already on the list are filled in from their name and note.
-- Safe to run again: only rows with no producer yet are touched.

alter table drinks add column if not exists producer  text;
alter table drinks add column if not exists wine_name text;
alter table drinks add column if not exists colour    text;
alter table drinks add column if not exists country   text;
alter table drinks add column if not exists region    text;
alter table drinks add column if not exists grapes    text[] not null default '{}';
alter table drinks add column if not exists vintage   int;

with glass as (
  select d.id,
         d.name,
         d.section_id,
         string_to_array(coalesce(d.note, ''), ' · ') as parts
    from drinks d
    join drink_sections s on s.id = d.section_id
   where s.is_wine and d.producer is null
), parsed as (
  select id,
         -- "2024 Producer - Wine": the year goes to vintage.
         case when position(' - ' in name) > 0 then regexp_replace(split_part(name, ' - ', 1), '^\d{4}\s+', '') end as producer,
         substring(name from '^(\d{4})\s') as name_year,
         case when position(' - ' in name) > 0 then substr(name, position(' - ' in name) + 3) else name end as wine_name,
         case when section_id in ('sparkling', 'white', 'orange', 'rose', 'red', 'sweet') then section_id
              when section_id = 'chilled-red' then 'red' end as colour,
         nullif(parts[1], '') as place,
         (select p from unnest(parts[2:]) p where p ~ '^\d{4}$' limit 1) as year,
         (select p from unnest(parts[2:]) p where p !~ '^\d{4}$' and p <> '' limit 1) as grape_text
    from glass
)
update drinks d
   set producer  = coalesce(p.producer, ''),
       wine_name = p.wine_name,
       colour    = p.colour,
       country   = case when p.place like '%, %' then regexp_replace(p.place, '^.*, ', '') else p.place end,
       region    = case when p.place like '%, %' then regexp_replace(p.place, ', [^,]*$', '') end,
       vintage   = coalesce(p.year, p.name_year)::int,
       grapes    = coalesce(regexp_split_to_array(p.grape_text, '\s*,\s*'), '{}')
  from parsed p
 where d.id = p.id;

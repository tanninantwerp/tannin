-- Bar list sections staff can add, rename and reorder themselves.
--
-- Until now a bar section's id was a fixed list (the `drink_category` enum), so
-- a new heading such as "Hot drinks" needed a developer. The ids become plain
-- text, like `wine_sections`, and each section gets a Dutch and a French title
-- so the website no longer needs a translation in the code for every heading.
-- Admin > Bar > Sections adds, renames, moves and deletes them.

-- 1. Text ids. The foreign key has to go while both columns change type.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'drink_sections'
      and column_name = 'id' and udt_name = 'drink_category'
  ) then
    alter table drinks drop constraint if exists drinks_section_id_fkey;
    alter table drink_sections alter column id type text using id::text;
    alter table drinks alter column section_id type text using section_id::text;
  end if;
end $$;

-- A section with drinks in it (also hidden ones) cannot be deleted: deleting
-- used to take its drinks with it. The admin only offers Delete on an empty one.
alter table drinks drop constraint if exists drinks_section_id_fkey;
alter table drinks add constraint drinks_section_id_fkey
  foreign key (section_id) references drink_sections (id) on update cascade on delete restrict;

drop type if exists drink_category;

-- 2. Titles in Dutch and French (title stays English).
alter table drink_sections add column if not exists title_nl text;
alter table drink_sections add column if not exists title_fr text;

-- Filled from the website's own wording (packages/content/messages), or from
-- an edit made in Admin > Texts where there is one. Only empty titles, so
-- running this again never undoes a title changed in the admin.
with defaults (id, nl, fr) as (values
  ('sparkling',   'Bubbels',        'Bulles'),
  ('rose',        'Rosé',           'Rosé'),
  ('orange',      'Orange',         'Orange'),
  ('white',       'Wit',            'Blanc'),
  ('chilled-red', 'Gekoeld rood',   'Rouge frais'),
  ('red',         'Rood',           'Rouge'),
  ('beer',        'Bieren',         'Bières'),
  ('cocktails',   'Cocktails',      'Cocktails'),
  ('skinny',      'Skinny list',    'Skinny list'),
  ('sober',       'Zonder alcohol', 'Sans alcool'),
  ('gin',         'Gin o''clock',   'Gin o''clock'),
  ('digestives',  'Digestieven',    'Digestifs'),
  ('spirits',     'Sterke dranken', 'Spiritueux'),
  ('soft',        'Frisdrank',      'Softs')
)
update drink_sections s set
  title    = case when s.title_nl is null then coalesce(nullif(t.value ->> 'en', ''), s.title) else s.title end,
  title_nl = coalesce(s.title_nl, nullif(t.value ->> 'nl', ''), d.nl),
  title_fr = coalesce(s.title_fr, nullif(t.value ->> 'fr', ''), d.fr)
from defaults d
left join site_texts t on t.key = 'drinks.sections.' || d.id
where s.id = d.id;

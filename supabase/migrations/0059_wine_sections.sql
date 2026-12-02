-- Wine list sections, and a "Last bottles" corner.
--
-- Until now the wine list was grouped by colour only (sparkling, white, ...).
-- The paper list Sacha prints runs in more, named sections, in its own order.
-- `wine_sections` holds those headings in that order; every wine points at one.
-- A wine with no section falls back to the section named after its colour, so
-- the list never loses a bottle while sections are being set up.
--
-- `last_bottle` moves a bottle to the "Last bottles" section (id
-- 'last-bottles') on the website and the printed list without forgetting its
-- own section: switch it off and the bottle goes back where it was.

create table if not exists wine_sections (
  id       text primary key,
  title    text not null,
  title_nl text,
  title_fr text,
  position int  not null default 0
);

alter table wine_sections enable row level security;

drop policy if exists "wine sections are public" on wine_sections;
create policy "wine sections are public" on wine_sections for select using (true);

drop policy if exists "drinks write wine sections" on wine_sections;
create policy "drinks write wine sections" on wine_sections for all
  using (has_perm('drinks')) with check (has_perm('drinks'));

-- The colour sections the list used so far, plus Last bottles at the foot.
-- Sacha's own sections are added and ordered from the admin (or a data script).
insert into wine_sections (id, title, title_nl, title_fr, position) values
  ('sparkling',    'Sparkling',    'Bubbels',          'Pétillants',          10),
  ('white',        'White',        'Wit',              'Blanc',               20),
  ('orange',       'Orange',       'Oranje',           'Orange',              30),
  ('rose',         'Rosé',         'Rosé',             'Rosé',                40),
  ('red',          'Red',          'Rood',             'Rouge',               50),
  ('sweet',        'Sweet',        'Zoet',             'Doux',                60),
  ('last-bottles', 'Last bottles', 'Laatste flessen',  'Dernières bouteilles', 70)
on conflict (id) do nothing;

alter table wines add column if not exists section_id  text references wine_sections (id) on update cascade on delete set null;
alter table wines add column if not exists last_bottle boolean not null default false;

create index if not exists wines_section_idx on wines (section_id, position);

select audit_enable('wine_sections');

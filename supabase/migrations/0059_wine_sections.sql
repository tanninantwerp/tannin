-- Wine list sections, and a "Last bottles" corner.
--
-- Until now the wine list was grouped by colour only (sparkling, white, ...).
-- The paper list Sacha prints runs in more, named sections, in its own order.
-- `wine_sections` holds those headings in that order; every wine points at one.
-- A wine with no section falls back to the section named after its colour, so
-- the list never loses a bottle.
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

-- Sacha's sections, in the order of 'Winelist to print NOVEMBER 2026'. The
-- colour ids (sparkling, rose, orange, white, red, sweet) stay as sections too:
-- a wine without a section falls back to its colour, so 'white', 'red' and
-- 'sweet' sit after the regional sections and only show if something lands in
-- them. Last bottles goes at the foot; reorder in Admin > Wine > Sections.
insert into wine_sections (id, title, title_nl, title_fr, position) values
  ('sparkling',              'Sparkling Wines',                 'Mousserende wijnen',               'Vins effervescents',                  10),
  ('rose',                   'Rosé Wines',                      'Roséwijnen',                       'Vins rosés',                          20),
  ('orange',                 'Orange Wines',                    'Oranjewijnen',                     'Vins orange',                         30),
  ('aus-ger-white',          'Austrian and German White Wines', 'Oostenrijkse en Duitse witte wijnen', 'Vins blancs autrichiens et allemands', 40),
  ('aus-ger-red',            'Austrian and German Red Wines',   'Oostenrijkse en Duitse rode wijnen',  'Vins rouges autrichiens et allemands', 50),
  ('french-white',           'French White Wines',              'Franse witte wijnen',              'Vins blancs français',                60),
  ('french-red',             'French Red Wines',                'Franse rode wijnen',               'Vins rouges français',                70),
  ('spanish-white',          'Spanish White Wines',             'Spaanse witte wijnen',             'Vins blancs espagnols',               80),
  ('spanish-red',            'Spanish Red Wines',               'Spaanse rode wijnen',              'Vins rouges espagnols',               90),
  ('portuguese-white',       'Portuguese White Wines',          'Portugese witte wijnen',           'Vins blancs portugais',              100),
  ('portuguese-red',         'Portuguese Red Wines',            'Portugese rode wijnen',            'Vins rouges portugais',              110),
  ('italian-white',          'Italian White Wines',             'Italiaanse witte wijnen',          'Vins blancs italiens',               120),
  ('italian-red',            'Italian Red Wines',               'Italiaanse rode wijnen',           'Vins rouges italiens',               130),
  ('greek-cypriot-white',    'Greek & Cypriot White Wines',     'Griekse en Cypriotische witte wijnen', 'Vins blancs grecs et chypriotes', 140),
  ('greek-red',              'Greek Red Wines',                 'Griekse rode wijnen',              'Vins rouges grecs',                  150),
  ('eastern-european-white', 'Eastern European White Wines',    'Oost-Europese witte wijnen',       'Vins blancs d''Europe de l''Est',    160),
  ('eastern-european-red',   'Eastern European Red Wines',      'Oost-Europese rode wijnen',        'Vins rouges d''Europe de l''Est',    170),
  ('new-world-white',        'New World White Wines',           'Witte wijnen uit de Nieuwe Wereld', 'Vins blancs du Nouveau Monde',      180),
  ('new-world-red',          'New World Red Wines',             'Rode wijnen uit de Nieuwe Wereld',  'Vins rouges du Nouveau Monde',      190),
  ('white',                  'Other White Wines',               'Andere witte wijnen',              'Autres vins blancs',                 200),
  ('red',                    'Other Red Wines',                 'Andere rode wijnen',               'Autres vins rouges',                 210),
  ('sweet',                  'Sweet Wines',                     'Zoete wijnen',                     'Vins doux',                          220),
  ('last-bottles',           'Last bottles',                    'Laatste flessen',                  'Dernières bouteilles',               230)
on conflict (id) do nothing;

alter table wines add column if not exists section_id  text references wine_sections (id) on update cascade on delete set null;
alter table wines add column if not exists last_bottle boolean not null default false;

create index if not exists wines_section_idx on wines (section_id, position);

-- Every wine into its section: sparkling, rosé and orange by colour; whites and
-- reds by country, the way the paper list groups them. Only wines with no
-- section yet, so running this again never undoes a choice made in the admin.
-- Checked 2026-12-02 against the PDF: all 224 listed bottles land in the same
-- section as on paper, in the same order. Positions are kept (they already
-- follow the paper order within each colour).
update wines set section_id = case
    when colour = 'sparkling' then 'sparkling'
    when colour = 'rose'      then 'rose'
    when colour = 'orange'    then 'orange'
    when colour = 'sweet'     then 'sweet'
    when country in ('Austria', 'Germany')        then case when colour = 'red' then 'aus-ger-red' else 'aus-ger-white' end
    when country = 'France'                       then case when colour = 'red' then 'french-red' else 'french-white' end
    when country = 'Spain'                        then case when colour = 'red' then 'spanish-red' else 'spanish-white' end
    when country = 'Portugal'                     then case when colour = 'red' then 'portuguese-red' else 'portuguese-white' end
    when country = 'Italy'                        then case when colour = 'red' then 'italian-red' else 'italian-white' end
    when country in ('Greece', 'Cyprus')          then case when colour = 'red' then 'greek-red' else 'greek-cypriot-white' end
    when country in ('Slovakia', 'Czech Republic', 'Slovenia', 'Bulgaria', 'Georgia', 'Serbia', 'Hungary',
                     'Croatia', 'Romania', 'Moldova', 'North Macedonia', 'Macedonia')
                                                  then case when colour = 'red' then 'eastern-european-red' else 'eastern-european-white' end
    when country in ('Canada', 'Chile', 'South Africa', 'New Zealand', 'USA', 'Australia', 'Argentina', 'Uruguay')
                                                  then case when colour = 'red' then 'new-world-red' else 'new-world-white' end
    else null
  end
where section_id is null;

select audit_enable('wine_sections');

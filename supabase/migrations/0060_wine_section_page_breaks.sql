-- Page breaks on the printed wine list, as on Sacha's 'Winelist to print'.
--
-- Each section starts on a new page, except where the paper list puts two on
-- one page: Austrian and German reds under the whites, and the same for
-- Portugal and Greece. A section too long for one page still runs on to the
-- next. Switch it per section in Admin > Wine > Sections ("New page").

alter table wine_sections add column if not exists new_page boolean not null default true;

update wine_sections set new_page = false
where id in ('aus-ger-red', 'portuguese-red', 'greek-red');

-- A break inside a section, before one bottle (the paper list splits French
-- whites before Justin Girardin 'Les Terrasses de Bievaux' and French reds
-- before Château Branas Grand Poujeaux). Switch it per bottle in Admin > Wine.
alter table wines add column if not exists page_break_before boolean not null default false;

update wines set page_break_before = true
where on_menu
  and ((producer = 'Justin Girardin' and name = 'Les Terrasses de Bievaux')
    or (producer = 'Château Branas Grand Poujeaux' and name = 'Les Éclats de Branas'));

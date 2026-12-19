-- Our menu, for matching the Lightspeed products. Reads only, changes nothing.
-- Run it, then use the results' Export / Download CSV button and send me the file.
select 'bottle' as kind, w.id, w.producer || coalesce(' - ' || nullif(w.name, w.producer), '') as name,
       w.vintage::text as vintage, w.bottle::numeric as price, w.colour::text as section, w.on_menu
from wines w
union all
select 'glass', w.id, w.producer || coalesce(' - ' || nullif(w.name, w.producer), ''),
       w.vintage::text, w.glass::numeric, w.colour::text, w.on_menu
from wines w where w.glass is not null
union all
select 'drink', d.id, d.name, d.vintage::text, d.price::numeric, s.title::text, d.on_menu
from drinks d left join drink_sections s on s.id = d.section_id
union all
select 'food', m.id, m.name, null, m.price::numeric, s.title::text, m.on_menu
from menu_items m left join menu_sections s on s.id = m.section_id
order by 1, 3;

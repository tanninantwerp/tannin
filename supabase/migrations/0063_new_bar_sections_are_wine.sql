-- Bar sections staff added themselves are wine by the glass (Sacha,
-- 2026-12-05). The admin now adds new sections that way; this fixes the ones
-- added before it (Coravin), so adding to them offers Scan the label and a
-- tasting note and they show on the website's By the glass tab. The original
-- fourteen sections keep what they had. Safe to run again.

update drink_sections set is_wine = true
 where not is_wine
   and id not in ('sparkling', 'rose', 'orange', 'white', 'chilled-red', 'red',
                  'beer', 'cocktails', 'skinny', 'sober', 'gin', 'digestives', 'spirits', 'soft');

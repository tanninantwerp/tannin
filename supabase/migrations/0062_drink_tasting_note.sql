-- A tasting note on a drink, for wines by the glass.
--
-- Bottles have had one since the wine list moved into the admin; the glass
-- pours now get the same optional line (Admin > Bar, with the Suggest a
-- tasting note button), shown under the pour on the website. Empty for
-- everything else on the bar list.

alter table drinks add column if not exists tasting_note text;


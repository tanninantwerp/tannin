-- Year as text, so a wine or champagne can say NV instead of a year (Sacha,
-- 2026-12-13: "allow to put letters instead of numbers in the year of a wine
-- or champagne. Like NV").
--
-- wines.vintage and drinks.vintage (glass wines, 0064) were int. Now text:
-- a year like 2021, or letters like NV or MV, at most 12 characters. The
-- admin cleans what is typed before saving (packages/core/src/vintage.ts:
-- "nv", "N.V." and "non vintage" become NV); the check below only stops
-- what is plainly not a year.
--
-- Every year already on the list keeps its value (2021 becomes '2021').
-- Empty stays empty: the website already prints NV for a wine with no year.
-- No list is sorted by year, so nothing moves.
--
-- Safe with the admin and website that are live now: they send years as
-- numbers, which Postgres stores as the same text, and they print the value
-- as it comes. So this can run before or after the deploy.
--
-- Safe to run again.

alter table wines  alter column vintage type text using vintage::text;
alter table drinks alter column vintage type text using vintage::text;

alter table wines  drop constraint if exists wines_vintage_format;
alter table drinks drop constraint if exists drinks_vintage_format;

alter table wines add constraint wines_vintage_format check (
  vintage is null or (
    char_length(vintage) <= 12
    and vintage ~ '^((1[89]|20)[0-9]{2}|[[:alpha:]][[:alnum:] .''/-]*)$'
  )
);
alter table drinks add constraint drinks_vintage_format check (
  vintage is null or (
    char_length(vintage) <= 12
    and vintage ~ '^((1[89]|20)[0-9]{2}|[[:alpha:]][[:alnum:] .''/-]*)$'
  )
);

# Lightspeed auto-link (2026-12-09)

One-off tools that matched the 2,668 Lightspeed (L-Series) products to the menu
and wrote `2-load-and-link.sql`, which fills `pos_products` with the links
(kind + wine_id / drink_id / menu_item_id). Touches no stock and no sales.

Data is NOT in the repo (the repo is public). To run again:

1. `rows.json`: the Lightspeed Products export, parsed like the admin does
   (`readProducts` in apps/admin/lib/lightspeed.ts): list of
   `{product_id, name, category, price, visible}`.
2. `menu.md`: run `1-export-menu.sql` in the live SQL editor, save the result
   as a markdown table (`| kind | id | name | vintage | price | section | on_menu |`).
3. `pip install rapidfuzz`, then in this folder:
   `python3 match.py && python3 verdicts.py && python3 build_sql.py`

- `match.py`: scores producer + wine words (accents, Dom./Domaine, years,
  places ignored; colour or grape clash = no match), price as tie breaker, one
  Lightspeed product per menu line (exact price, then visible).
- `verdicts.py`: hand verdicts on the doubtful ones (REJECT / ASK / FORCE).
- `build_sql.py`: hand links (MANUAL), questions for Sacha (EXTRA_ASK), writes
  the SQL. Unmatched products get kind 'none' (not on our menu); questions get
  kind null so the Lightspeed page lists them as unlinked.

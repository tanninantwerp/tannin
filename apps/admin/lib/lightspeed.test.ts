import { describe, expect, it } from 'vitest';
import { check, fileKind, menuCsv, menuLines, parseCsv, readNumber, readProducts, readSales, suggest, type MenuData, type PosProduct } from './lightspeed';

/**
 * The Lightspeed files are read on Sacha's laptop, from whatever Excel or the
 * till made of them, so the reading has to be forgiving and the guessing
 * careful: a glass mistaken for a bottle takes a bottle off the shelf.
 */

describe('parseCsv', () => {
  it('reads quotes, doubled quotes, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });
  it('reads a semicolon file from Excel in Belgium', () => {
    expect(parseCsv('Name;Price\nRiesling;12,50\n')).toEqual([
      ['Name', 'Price'],
      ['Riesling', '12,50'],
    ]);
  });
});

describe('readNumber', () => {
  it('takes comma and dot decimals', () => {
    expect(readNumber('12,50')).toBe(12.5);
    expect(readNumber('12.50')).toBe(12.5);
    expect(readNumber('1.234,50')).toBe(1234.5);
    expect(readNumber('€ 9')).toBe(9);
    expect(readNumber('')).toBeNull();
  });
});

const PRODUCTS = `Company ID,Company Name,Product ID,Product Type,Name,Kitchen Name,PLU,Price,Category ID,Category Name,Visible
1,Tannin,501,product,Riesling Trocken glas,,,9,7,Wijn glas,true
1,Tannin,502,product,Riesling Trocken fles,,,48,8,Wijn fles,true
1,Tannin,503,product,Olijven,,,6,9,Bites,false
`;

const SALES = `Company ID,Company Name,Receipt ID,Creation Date,Created By,Modification Date,Last modified by,Product ID,Status,Item Name,Kitchen Name,Tax Exclusive Price,Tax Inclusive Price,Amount,Category
1,Tannin,R1,2026-12-06T20:01:00Z,x,,,502,Done,Riesling Trocken fles,,,48,1,Wijn
1,Tannin,R1,2026-12-06T20:30:00Z,x,,,502,Done,Riesling Trocken fles,,,48,1,Wijn
1,Tannin,R1,2026-12-06T20:31:00Z,x,,,501,Unsent,Riesling Trocken glas,,,9,2,Wijn
1,Tannin,R2,2026-12-06T21:00:00Z,x,,,503,Done,Olijven,,,6,1,Bites
`;

describe('the Lightspeed exports', () => {
  it('tells a Products file from a Receipt items file', () => {
    expect(fileKind(PRODUCTS)).toBe('products');
    expect(fileKind(SALES)).toBe('sales');
    expect(fileKind('a,b\n1,2')).toBe('unknown');
  });
  it('reads products with price and visibility', () => {
    expect(readProducts(PRODUCTS)[0]).toEqual({ product_id: '501', name: 'Riesling Trocken glas', category: 'Wijn glas', price: 9, visible: true });
    expect(readProducts(PRODUCTS)[2].visible).toBe(false);
  });

  it('drops NUL bytes, discounts and LINE separators from a real L-Series export', () => {
    const file =
      'Company ID;Company Name;Product ID;Product Type;Name;Kitchen Name;PLU;Price;Category Name;Visible;\n' +
      '38091;VS 50 BV;2109202;Normal;\u0000\u0000\u0000\u0000Henri Giraud Esprit Nature Brut;;F51;95.0;FRANCE;True;\n' +
      '38091;VS 50 BV;1940612;Normal;LINE;;;0.0;AFRICA N+S;True;\n' +
      '38091;VS 50 BV;1950001;Reduction Ticket Percentage;-10%;;;0.0;KORTING;True;\n';
    expect(fileKind(file)).toBe('products');
    expect(readProducts(file)).toEqual([
      { product_id: '2109202', name: 'Henri Giraud Esprit Nature Brut', category: 'FRANCE', price: 95, visible: true },
    ]);
  });
  it('adds sales up per receipt and product, and leaves unsent items out', () => {
    expect(readSales(SALES)).toEqual([
      { receipt: 'R1', product: '502', name: 'Riesling Trocken fles', quantity: 2, at: '2026-12-06T20:01:00.000Z' },
      { receipt: 'R2', product: '503', name: 'Olijven', quantity: 1, at: '2026-12-06T21:00:00.000Z' },
    ]);
  });
});

const MENU: MenuData = {
  wines: [
    { id: 'w1', producer: 'Weingut Riesling', name: 'Trocken', colour: 'white', country: 'Germany', region: 'Mosel', vintage: '2022', glass: 9, bottle: 52, available: true, last_bottle: false, on_menu: true, section_id: null, position: 1 },
    { id: 'w2', producer: 'Dom. Gone', name: 'Rouge', colour: 'red', country: 'France', region: null, vintage: null, glass: null, bottle: 40, available: false, last_bottle: false, on_menu: true, section_id: null, position: 2 },
  ],
  wineSections: [],
  drinks: [{ id: 'd1', section_id: 'beer', name: 'Duvel', note: null, price: 6, sold_out: false, on_menu: true, position: 1 }],
  drinkSections: [{ id: 'beer', title: 'Beer', position: 1 }],
  items: [
    { id: 'i1', section_id: 'bites', name: 'Olijven', note: null, price: 6, price_mid: null, price_max: null, sold_out: false, on_menu: true, position: 1 },
    { id: 'i2', section_id: 'cold', name: 'Iberico', note: 'cold cuts', price: 11, price_mid: null, price_max: 19, sold_out: false, on_menu: true, position: 1 },
  ],
  menuSections: [
    { id: 'cold', title: 'Cold', service: 'kitchen', position: 1 },
    { id: 'bites', title: 'Bites', service: 'afterhours', position: 2 },
  ],
};

describe('the menu as Lightspeed lines', () => {
  const lines = menuLines(MENU);
  it('gives a wine a glass line and a bottle line, and a ranged dish all its prices', () => {
    expect(lines.map((l) => l.key)).toEqual(['glass:w1', 'bottle:w1', 'bottle:w2', 'drink:d1', 'food:i2', 'food:i1']);
    expect(lines.find((l) => l.key === 'food:i2')?.prices).toEqual([11, 19]);
    expect(lines.find((l) => l.key === 'food:i1')?.type).toBe('Afterhours');
  });
  it('exports everything on the menu as a CSV', () => {
    const csv = menuCsv(lines);
    expect(csv.startsWith('﻿Type,Section,Name,Details,Price,Price 2,Price 3,Status\r\n')).toBe(true);
    expect(csv).toContain('Wine by the glass,White,Weingut Riesling - Trocken,2022 · Mosel · Germany,9.00,,,On the menu');
    expect(csv).toContain('Kitchen,Cold,Iberico,cold cuts,11.00,19.00,,On the menu');
    expect(csv).toContain('Wine by the bottle,Red,Dom. Gone - Rouge,France,40.00,,,Sold out');
  });
  it('suggests the glass for a glass product and the bottle for a bottle', () => {
    expect(suggest({ name: 'Riesling Trocken glas', price: 9 }, lines)?.key).toBe('glass:w1');
    expect(suggest({ name: 'Riesling Trocken fles', price: 48 }, lines)?.key).toBe('bottle:w1');
    expect(suggest({ name: 'Cola', price: 3 }, lines)).toBeNull();
  });
});

describe('check', () => {
  const lines = menuLines(MENU);
  const p = (id: string, kind: PosProduct['kind'], target: string | null, price: number | null, visible: boolean | null): PosProduct => ({
    product_id: id, name: id, category: null, price, visible, kind,
    wine_id: kind === 'bottle' || kind === 'glass' ? target : null,
    drink_id: kind === 'drink' ? target : null,
    menu_item_id: kind === 'food' ? target : null,
    seen_at: '',
  });
  it('lists price differences, products to hide or show, lines Lightspeed lacks, and unlinked products', () => {
    const c = check(
      [
        p('bottle-riesling', 'bottle', 'w1', 48, true),
        p('glass-riesling', 'glass', 'w1', 9, true),
        p('gone', 'bottle', 'w2', 40, true),
        p('iberico', 'food', 'i2', 19, false),
        p('mystery', null, null, 5, true),
        p('staff-meal', 'none', null, 0, true),
      ],
      lines,
    );
    expect(c.price.map((x) => x.product.product_id)).toEqual(['bottle-riesling']);
    expect(c.hide.map((x) => x.product.product_id)).toEqual(['gone']);
    expect(c.show.map((x) => x.product.product_id)).toEqual(['iberico']);
    expect(c.missing.map((l) => l.key)).toEqual(['drink:d1', 'food:i1']);
    expect(c.unlinked.map((x) => x.product_id)).toEqual(['mystery']);
  });
});

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ZXING_WASM_SHA256, ZXING_WASM_VERSION } from 'barcode-detector/ponyfill';
import { cleanBarcode, findBarcode, hasBarcode, sameBarcode, ScanGate } from './barcode';

describe('cleanBarcode', () => {
  it('takes out spaces and dashes typed by hand, like set_barcode in 0067', () => {
    expect(cleanBarcode(' 3 760-1234 56789 2 ')).toBe('37601234567892');
    expect(cleanBarcode('SKU-77')).toBe('SKU77');
  });

  it('keeps a long QR address short and always the same', () => {
    const url = 'https://e-label.example-wines.eu/products/domaine-de-la-tournelle-fleur-de-savagnin-2022?lang=en';
    const code = cleanBarcode(url);
    expect(code).toMatch(/^qr:[0-9a-f]{16}$/);
    expect(cleanBarcode(url)).toBe(code);
    expect(cleanBarcode(`${url}x`)).not.toBe(code);
    expect(cleanBarcode('https://x.eu/w/12')).toBe('https://x.eu/w/12');
  });
});

describe('sameBarcode', () => {
  it('treats a UPC-A and its EAN-13 spelling as one code', () => {
    expect(sameBarcode('012345678905', '0012345678905')).toBe(true);
    expect(sameBarcode('3760123456789', '3760123456788')).toBe(false);
    expect(hasBarcode(['SKU77'], 'SKU77')).toBe(true);
    expect(hasBarcode(null, 'SKU77')).toBe(false);
  });
});

describe('findBarcode', () => {
  const wines = [
    { id: 'a', producer: 'Dom. A', name: 'Rouge', vintage: '2021', barcodes: ['3760123456789'] },
    { id: 'b', producer: 'Dom. A', name: 'Rouge', vintage: '2022', barcodes: ['3760123456789'] },
    { id: 'c', producer: 'Dom. C', name: 'Dom. C', vintage: null, barcodes: [] },
  ];
  const drinks = [{ id: 'd', name: 'Tonic', barcodes: ['5449000000996'] }];

  it('finds every wine with the code, two vintages included', () => {
    expect(findBarcode('3760123456789', wines, drinks).map((h) => [h.kind, h.label])).toEqual([
      ['wine', 'Dom. A - Rouge 2021'],
      ['wine', 'Dom. A - Rouge 2022'],
    ]);
  });

  it('finds a bar drink, and nothing for an unknown code', () => {
    expect(findBarcode('5449000000996', wines, drinks)).toEqual([{ kind: 'drink', id: 'd', label: 'Tonic' }]);
    expect(findBarcode('999', wines, drinks)).toEqual([]);
  });
});

describe('ScanGate', () => {
  it('takes a code once it is read twice in a row', () => {
    const g = new ScanGate(900, 600);
    expect(g.see('A', 0)).toBeNull();
    expect(g.see('A', 120)).toBe('A');
  });

  it('does not count a bottle again while it stays in front of the camera', () => {
    const g = new ScanGate(900, 600);
    g.see('A', 0);
    g.see('A', 120);
    for (let t = 240; t < 5000; t += 120) expect(g.see('A', t)).toBeNull();
  });

  it('counts the next bottle with the same code once the first has left the picture', () => {
    const g = new ScanGate(900, 600);
    g.see('A', 0);
    expect(g.see('A', 120)).toBe('A');
    // Out of sight for 1.5 s, then the next bottle.
    expect(g.see('A', 1620)).toBeNull();
    expect(g.see('A', 1740)).toBe('A');
  });

  it('drops a single misread', () => {
    const g = new ScanGate(900, 600);
    expect(g.see('A', 0)).toBeNull();
    expect(g.see('B', 120)).toBeNull();
    expect(g.see('A', 2000)).toBeNull();
  });
});

describe('the barcode reader file', () => {
  it('is served from this site, and is the very file the reader expects', () => {
    const file = join(__dirname, '../public/zxing', `zxing_reader-${ZXING_WASM_VERSION}.wasm`);
    expect(existsSync(file)).toBe(true);
    expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe(ZXING_WASM_SHA256);
  });
});

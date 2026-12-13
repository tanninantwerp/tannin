import { describe, expect, it } from 'vitest';
import { applyLabel, buildLabelMessages, parseLabel, readLabel } from './labelScan';

const img = 'data:image/jpeg;base64,AAAA';

describe('label scan', () => {
  it('sends the photo to the model', () => {
    const m = buildLabelMessages(img);
    expect(JSON.stringify(m[1])).toContain(img);
  });

  it('turns the answer into form fields', () => {
    const raw = 'Here you go: {"producer":"DOMAINE DE LA TOURNELLE","name":"Fleur de Savagnin","vintage":"Vintage 2021","colour":"Blanc","country":"France","region":"Jura"}';
    expect(parseLabel(raw)).toEqual({
      producer: 'Domaine de la Tournelle',
      name: 'Fleur de Savagnin',
      vintage: '2021',
      colour: 'white',
      country: 'France',
      region: 'Jura',
    });
  });

  it('reads NV on a non-vintage label', () => {
    expect(parseLabel('{"producer":"Chartogne-Taillet","name":"Sainte Anne","vintage":"N.V.","colour":"sparkling"}')?.vintage).toBe('NV');
    expect(parseLabel('{"producer":"X","name":"Y","vintage":"Non vintage"}')?.vintage).toBe('NV');
    expect(parseLabel('{"producer":"X","name":"Y","vintage":"unknown"}')?.vintage).toBeUndefined();
  });

  it('leaves out what it could not read', () => {
    expect(parseLabel('{"producer":"Foo","name":"","vintage":"","colour":"unknown","country":"","region":""}')).toEqual({ producer: 'Foo' });
    expect(parseLabel('{"error":"not a label"}')).toBeNull();
    expect(parseLabel('no json')).toBeNull();
    expect(parseLabel('{"producer":"","name":""}')).toBeNull();
  });

  it('refuses anything that is not a photo, and says when it is not set up', async () => {
    expect(await readLabel('hello', {})).toMatchObject({ ok: false, error: 'That file is not a photo.' });
    expect(await readLabel(img, {})).toMatchObject({ ok: false });
  });

  it('reads a label through the AI binding', async () => {
    const ai = { run: async () => ({ response: '{"producer":"Foo","name":"Bar","colour":"red"}' }) };
    expect(await readLabel(img, { ai })).toEqual({ ok: true, fields: { producer: 'Foo', name: 'Bar', colour: 'red' } });
  });
});

describe('back label', () => {
  const blank = { producer: '', name: '', vintage: '', colour: 'red', country: '', region: '', tastingNote: '', bottle: '' };

  it('asks for a tasting note only on the back', () => {
    expect(JSON.stringify(buildLabelMessages(img, 'back'))).toContain('BACK label');
    expect(JSON.stringify(buildLabelMessages(img))).not.toContain('BACK label');
  });

  it('keeps a back label that only describes the taste', () => {
    expect(parseLabel('{"producer":"","name":"","note":"Ripe pear and hazelnut, round and dry."}')).toEqual({ tastingNote: 'Ripe pear and hazelnut, round and dry.' });
  });

  it('front fills everything, back only what is empty', () => {
    const front = applyLabel(blank, { producer: 'Foo', name: 'Bar', colour: 'white' }, 'front', false);
    expect(front).toMatchObject({ producer: 'Foo', name: 'Bar', colour: 'white' });
    const back = applyLabel(front, { producer: 'Other', region: 'Jura', colour: 'red', tastingNote: 'Pear.' }, 'back', true);
    expect(back).toMatchObject({ producer: 'Foo', region: 'Jura', colour: 'white', tastingNote: 'Pear.', bottle: '' });
    expect(applyLabel({ ...back, tastingNote: 'Mine.' }, { tastingNote: 'Theirs.' }, 'back', true).tastingNote).toBe('Mine.');
  });

  it('back alone sets the colour when no front was read', () => {
    expect(applyLabel(blank, { colour: 'white' }, 'back', false).colour).toBe('white');
  });
});

describe('grapes', () => {
  it('reads grapes and fills them only on forms that have the field', () => {
    const f = parseLabel('{"producer":"Domaine X","name":"Y","grapes":"Chardonnay, Savagnin"}');
    expect(f?.grapes).toBe('Chardonnay, Savagnin');
    const blank = { producer: '', name: '', vintage: '', colour: '', country: '', region: '', tastingNote: '' };
    expect(applyLabel({ ...blank, grapes: '' }, f!, 'front', false).grapes).toBe('Chardonnay, Savagnin');
    expect('grapes' in applyLabel(blank, f!, 'front', false)).toBe(false);
    expect(applyLabel({ ...blank, grapes: 'Poulsard' }, f!, 'back', true).grapes).toBe('Poulsard');
  });
});

import { describe, expect, it } from 'vitest';
import { buildLabelMessages, parseLabel, readLabel } from './labelScan';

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

import { describe, expect, it } from 'vitest';
import { buildMessages, cleanNote, searchQuery, suggestNote } from './tastingNote';

const wine = { producer: 'Domaine Foo', name: 'Les Bar', vintage: 2021, colour: 'red', country: 'France', region: 'Jura' };

describe('tasting note suggestion', () => {
  it('searches producer, wine and vintage', () => {
    expect(searchQuery(wine)).toBe('Domaine Foo Les Bar 2021 wine tasting notes');
    expect(searchQuery({ producer: 'A', name: 'B' })).toBe('A B wine tasting notes');
  });

  it('gives the model the wine and its sources', () => {
    const m = buildMessages(wine, [{ title: 'T', url: 'https://x.test', content: 'Cherry and spice.' }]);
    expect(m[1]!.content).toContain("Domaine Foo 'Les Bar', vintage 2021, red wine, from Jura, France");
    expect(m[1]!.content).toContain('Cherry and spice.');
    expect(m[0]!.content).toContain('Light, Medium-light, Medium, Medium-full, Full');
  });

  it('cleans the answer and spots "nothing found"', () => {
    expect(cleanNote('Tasting note: "Bright cherry,\n fine tannins."')).toBe('Bright cherry, fine tannins.');
    expect(cleanNote('NOT_FOUND')).toBeNull();
    expect(cleanNote('Medium-full body. Ripe cherry, soft tannins.')).toBe('Medium-full body. Ripe cherry, soft tannins.');
    expect(cleanNote('medium full-bodied, ripe cherry and soft tannins.')).toBe('Medium-full body. Ripe cherry and soft tannins.');
    expect(cleanNote('Light body: citrus and chalk.')).toBe('Light body. Citrus and chalk.');
    expect(cleanNote('Full. Dark plum.')).toBe('Full body. Dark plum.');
    expect(cleanNote('Medium-full body. This Zinfandel offers ripe blackberry and spice.')).toBe('Medium-full body. Ripe blackberry and spice.');
    expect(cleanNote('This Riesling has lime and slate. Light and crisp.')).toBe('Lime and slate. Light and crisp.');
    expect(cleanNote('  ')).toBeNull();
  });

  it('says when it is not set up', async () => {
    expect(await suggestNote(wine, {})).toEqual({ ok: false, error: 'Tasting note suggestions are not set up yet (TAVILY_API_KEY).' });
    expect(await suggestNote({ producer: '', name: '' }, { tavilyKey: 'k' })).toMatchObject({ ok: false });
  });
});

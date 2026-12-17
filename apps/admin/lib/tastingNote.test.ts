import { describe, expect, it, vi } from 'vitest';
import { buildMessages, cleanBullets, cleanNote, colourClash, noteLines, searchQuery, suggestNote } from './tastingNote';

const wine = { producer: 'Domaine Foo', name: 'Les Bar', vintage: 2021, colour: 'red', country: 'France', region: 'Jura' };

describe('tasting note suggestion', () => {
  it('searches producer, wine and vintage', () => {
    expect(searchQuery(wine)).toBe('Domaine Foo Les Bar 2021 red wine tasting notes');
    expect(searchQuery({ producer: 'A', name: 'B', colour: 'rose' })).toBe('A B rosé wine tasting notes');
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

  it('tells the model the colour and grapes, and to leave out sources about another colour', () => {
    const m = buildMessages({ ...wine, colour: 'white', grapes: 'Chardonnay, Savagnin' }, []);
    expect(m[0]!.content).toContain('This is a white wine');
    expect(m[0]!.content).toContain('Never use red or dark fruit');
    expect(m[1]!.content).toContain('white wine, made from Chardonnay, Savagnin');
    expect(buildMessages(wine, [])[0]!.content).not.toContain('Never use red or dark fruit');
  });

  it('spots red fruit in a note for a white, orange or white sparkling wine', () => {
    const white = { producer: 'X', name: 'Y', colour: 'white' };
    expect(colourClash('Medium body. Ripe cherry and plum, soft finish.', white)).toEqual(['cherry', 'plum']);
    expect(colourClash('Light body. Lemon, white peach, chalk.', white)).toEqual([]);
    expect(colourClash('Plump and round, pear.', white)).toEqual([]);
    expect(colourClash('Red berries and brioche.', { producer: 'X', name: 'Brut', colour: 'sparkling' })).toEqual(['red berries']);
    expect(colourClash('Red berries and brioche.', { producer: 'X', name: 'Brut Rosé', colour: 'sparkling' })).toEqual([]);
    expect(colourClash('Black cherry.', { producer: 'X', name: 'Y', colour: 'red' })).toEqual([]);
  });

  it('retries once when the note does not fit the colour, then refuses', async () => {
    const answers = ['Medium body. Black cherry and spice.', 'Light body. Lemon and chalk.'];
    const ai = { run: async () => ({ response: answers.shift() }) };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ results: [{ title: 'T', url: 'https://x.test', content: 'notes' }] }), { status: 200 }),
    );
    const white = { producer: 'X', name: 'Y', colour: 'white' };
    expect(await suggestNote(white, { tavilyKey: 'k', ai })).toEqual({ ok: true, note: 'Light body. Lemon and chalk.' });
    const stubborn = { run: async () => ({ response: 'Medium body. Cherry.' }) };
    const r = await suggestNote(white, { tavilyKey: 'k', ai: stubborn });
    expect(r).toMatchObject({ ok: false });
    expect(r.ok ? '' : r.error).toContain('cherry');
    fetchMock.mockRestore();
  });

  it('keeps the Taste note to body, nose and palate lines', () => {
    expect(cleanBullets('Body: Medium-light.\nNose: lemon, white flowers\n- **Palate:** crisp, saline finish.')).toBe(
      'Body: Medium-light\nNose: Lemon, white flowers\nPalate: Crisp, saline finish',
    );
    expect(cleanBullets('NOT_FOUND')).toBeNull();
    expect(cleanBullets('Just a sentence about it.')).toBeNull();
  });

  it('splits a note into bullet points', () => {
    expect(noteLines('Body: Light\nNose: Lemon')).toEqual(['Body: Light', 'Nose: Lemon']);
    expect(noteLines('Medium body. Ripe pear, white flowers. Long, saline finish.')).toEqual([
      'Medium body.',
      'Ripe pear, white flowers.',
      'Long, saline finish.',
    ]);
  });
});

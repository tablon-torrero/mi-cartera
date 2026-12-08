import { describe, expect, it } from 'vitest';
import { activationKeyFromHash, checkPin, createPinRecord, openSeed, sealSeed } from './lock';

describe('PIN', () => {
  it('acepta el PIN correcto y rechaza otro', async () => {
    const rec = await createPinRecord('482913');
    expect(rec.pinHash).not.toContain('482913');
    expect(await checkPin('482913', rec)).toBe(true);
    expect(await checkPin('482914', rec)).toBe(false);
  });
});

describe('datos iniciales cifrados', () => {
  const payload = { assets: [], txs: [], quotes: [{ key: 'FX:USD', value: 0.9, updated: 'x' }], history: [], settings: { investGoal: 50000 } };
  it('se abren con la clave del enlace', async () => {
    const { file, key } = await sealSeed(payload);
    expect(new TextDecoder().decode(file)).not.toContain('FX:USD');
    expect(await openSeed(file, key)).toEqual(payload);
    expect(activationKeyFromHash(`#activar=${key}`)).toBe(key);
  });
  it('no se abren con otra clave', async () => {
    const { file } = await sealSeed(payload);
    const other = (await sealSeed(payload)).key;
    await expect(openSeed(file, other)).rejects.toThrow(/no corresponde/);
  });
  it('ignora rutas normales', () => {
    expect(activationKeyFromHash('#/resumen')).toBeUndefined();
  });
});

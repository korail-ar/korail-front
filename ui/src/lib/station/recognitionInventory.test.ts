import { describe, expect, it } from 'vitest';

import { STATION } from './data';
import { buildRecognitionInventory } from './recognitionInventory';

describe('recognition inventory from saved assets', () => {
  it('lists every canonical facility and keeps unverified images unclassified', () => {
    const inventory = buildRecognitionInventory();
    expect(inventory.facilities).toHaveLength(STATION.places.length);
    expect(inventory.facilities.map((item) => item.id)).toEqual(STATION.places.map((item) => item.id));
    expect(inventory.totalOcr).toBe(42);
    expect(inventory.totalOrb).toBe(106);
    expect(inventory.unclassified).toHaveLength(106);
    expect(inventory.unmappedOcr).toBe(42);
    expect(inventory.facilities.every((item) => item.samples.length === 0)).toBe(true);
  });
});

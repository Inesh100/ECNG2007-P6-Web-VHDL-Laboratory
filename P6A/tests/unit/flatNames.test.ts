/**
 * UT-FN-01..02: flat file names for Group 5 (CR-P6A-01).
 */
import { describe, expect, it } from 'vitest';
import { flatName, flatNamesAreUnique, pathForFlatName } from '../../src/workspace/flatNames';
import { referenceFiles } from '../../src/files/referenceFiles';

const paths = referenceFiles().map((f) => f.path);

describe('flat names', () => {
  it('UT-FN-01 maps the prescribed paths to the names Group 5 accepts, and back', () => {
    expect(paths.map(flatName)).toEqual(['counter.vhd', 'tb_counter.vhd']);
    expect(flatName('a\\b\\c.vhdl')).toBe('c.vhdl');
    expect(pathForFlatName('counter.vhd', paths)).toBe('src/counter.vhd');
    expect(pathForFlatName('TB_COUNTER.vhd', paths)).toBe('tb/tb_counter.vhd');
    expect(pathForFlatName('missing.vhd', paths)).toBeUndefined();
  });

  it('UT-FN-02 the prescribed file model has unique flat names (Group 5 rejects duplicates)', () => {
    expect(flatNamesAreUnique(paths)).toBe(true);
    expect(flatNamesAreUnique(['src/x.vhd', 'tb/X.vhd'])).toBe(false);
    // Group 5's name rule: letters, digits, _ . -, ends .vhd/.vhdl, no folders
    for (const n of paths.map(flatName)) expect(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}\.(vhd|vhdl)$/i.test(n)).toBe(true);
  });
});

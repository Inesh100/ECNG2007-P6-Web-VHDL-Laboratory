/**
 * Flat file names for Group 5's P5 backend (HDL Service Contract v1.1).
 *
 * P6's shared workspace (IF-P6-WS-01) keeps the prescribed paths
 * "src/counter.vhd" and "tb/tb_counter.vhd". Group 5 accepts flat names only
 * ("counter.vhd", URI "file:///counter.vhd"), so P6A and P6B translate at the
 * edge. The two base names are unique, so nothing is lost. CR-P6A-01.
 */

/** "src/counter.vhd" -> "counter.vhd" */
export function flatName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** "counter.vhd" -> "src/counter.vhd" (case-insensitive), or undefined if unknown. */
export function pathForFlatName(name: string, paths: readonly string[]): string | undefined {
  const lower = name.toLowerCase();
  return paths.find((p) => flatName(p).toLowerCase() === lower);
}

/** True when every path has a different flat name (required by Group 5). */
export function flatNamesAreUnique(paths: readonly string[]): boolean {
  const names = paths.map((p) => flatName(p).toLowerCase());
  return new Set(names).size === names.length;
}

const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function naturalCompare(a: string, b: string): number {
  return NATURAL_COLLATOR.compare(a, b);
}

export function naturalSortFiles<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => naturalCompare(a.name, b.name));
}

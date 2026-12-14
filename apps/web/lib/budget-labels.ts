/**
 * Which ladder stops get a caption under the slider.
 *
 * The API serves one stop per active preset budget, so a long ladder would
 * print more captions than the row can hold. Five is the ceiling: index 0,
 * then every `step`-th stop, always ending on the last one.
 */
function labelIndexes(count: number): number[] {
  if (count === 0) return [];
  const last = count - 1;
  const step = Math.max(1, Math.ceil(last / 4));
  const indexes: number[] = [];
  for (let i = 0; i <= last - step; i += step) indexes.push(i);
  indexes.push(last);
  return indexes;
}

export { labelIndexes };

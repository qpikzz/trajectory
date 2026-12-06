export function charCount(value: string): number {
  return Array.from(value.normalize('NFKC')).length
}

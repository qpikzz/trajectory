export const CODE_LENGTH = 6

export type CodeCells = string[]

export function emptyCode(): CodeCells {
  return Array.from({ length: CODE_LENGTH }, () => '')
}

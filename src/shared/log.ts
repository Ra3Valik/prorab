/** Чего не хватило команде: 'pnpm' is not recognized, pnpm: command not found, sh: 1: pnpm: not found */
export function missingProgram(log: string): string | null {
  return (
    log.match(/['"«]?([\w.-]+)['"»]? (?:is not recognized as|не является внутренней)/i)?.[1] ??
    log.match(/(?:^|[\s:])([\w.-]+): (?:command )?not found/m)?.[1] ??
    log.match(/command not found: ([\w.-]+)/)?.[1] ?? null
  )
}

import { constants, copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Settings } from '../shared/types'

/** Copies settings from where an older version kept them, unless there are some here already. */
export function adoptSettings(from: string, to: string): void {
  try {
    mkdirSync(path.dirname(to), { recursive: true })
    copyFileSync(from, to, constants.COPYFILE_EXCL)
  } catch {
    // Nothing to bring over, or it was done on an earlier launch.
  }
}

export class SettingsFile {
  value: Settings

  constructor(private file: string, defaults: Settings) {
    let saved: Partial<Settings> = {}
    try {
      saved = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      // First launch, or an unreadable file: start from the defaults.
    }
    const known = Object.entries(saved).filter(
      ([key, value]) => key in defaults && (key === 'lastFile' || typeof value === typeof defaults[key as keyof Settings]),
    )
    this.value = { ...defaults, ...Object.fromEntries(known) }
  }

  update(patch: Partial<Settings>): void {
    this.value = { ...this.value, ...patch }
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.value, null, 2))
    renameSync(`${this.file}.tmp`, this.file)
  }
}

import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { Settings } from '../shared/types'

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

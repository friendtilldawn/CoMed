// SKDI (Standar Kompetensi Dokter Indonesia) level badge and helpers.
export const SKDI_LEVELS = ['4A', '4B', '3A', '3B', '2', '1']
export const skdiRank = (l) => (!l ? 4 : { 4: 0, 3: 1, 2: 2, 1: 3 }[String(l)[0]] ?? 4)

export function SkdiChip({ level, className = '' }) {
  if (!level) return null
  return <span className={`skdi-chip skdi-${String(level)[0]} ${className}`} title={`SKDI ${level}`}>SKDI {level}</span>
}

import { translate } from '../shared/i18n.ts'
import type { Check, Fields, Locale } from '../shared/protocol.ts'
type Line = {
  line_id: string
  name: string
  quantity: number
  mpn?: string
  supplier_part?: string
  supplier_reference?: { usd: number }
  blocking_reasons?: string[]
  part_id?: string
  match_status?: string
  pricing_status?: string
  changes?: { wires?: string[]; jumpers?: string[]; driver_changes?: string[]; mpn?: string; vendor_sku?: string }
}
export type Result = {
  saved_project?: { project_id: string | null; auto_saved: boolean; replayed?: boolean }
  region_coverage?: { tier: string }
  totals?: {
    estimated_landed_cost_usd?: number
    known_landed_subtotal_usd?: number
    known_parts_subtotal_usd?: number
  }
  reference_cost?: { subtotal_usd?: number }
  savings_proof?: { total_savings_usd?: number; modeled_line_count?: number }
  unlocked_sample_lever?: unknown
  device_completeness?: {
    covered_count: number
    total_slots: number
    slots: { present: boolean; label_en: string; label_zh: string }[]
  }
  solderless_assessment?: { enabled: boolean; violations: unknown[]; status: string }
  electrical?: Record<string, { status: string }>
  unresolved_line_count?: number
  lines?: Line[]
}
export function input(fields: Fields, locale: Locale) {
  return {
    pasted_bom: fields.materials,
    shipping_country: fields.country || undefined,
    locale,
    quantity_multiplier: fields.qty ?? 1,
    solderless_only: fields.solderless,
    require_complete_device: fields.solderless,
    ...(fields.budget ? { budget_currency: fields.budget.currency, budget_amount: fields.budget.amount } : {}),
  }
}
function wiring(line: Line, locale: Locale) {
  const changes = line.changes
  if (!changes?.wires?.length) return ''
  if (locale === 'zh')
    return changes.jumpers?.length
      ? '上电前切换接口，核对数据线、时钟线和驱动设置。'
      : '使用转接线连接 3.3V、地线、数据线和时钟线，核对驱动与地址。'
  return [...changes.wires, ...(changes.jumpers ?? []), ...(changes.driver_changes ?? [])].join(' ')
}
export type ImpactPart = {
  line_id: string
  summary_zh: string
  summary_en: string
  recommended_action?: { upgrade_sku?: string; upgrade_part_id?: string; companion_parts?: unknown[] }
}
export function partAdvice(part: ImpactPart, locale: Locale) {
  const action = part.recommended_action
  if (action?.upgrade_part_id === 'esp32s3-presoldered' && action.upgrade_sku && !action.companion_parts?.length)
    return translate(locale, 'detail.preSoldered', { sku: action.upgrade_sku })
  return part[locale === 'zh' ? 'summary_zh' : 'summary_en']
}
export function summarize(r: Result, locale: Locale, guest: boolean, advice = new Map<string, string>()): Check {
  const kit = r.device_completeness,
    solder = r.solderless_assessment
  const landed = r.region_coverage?.tier === 'verified_landed'
  const electrical = Object.entries(r.electrical ?? {})
  const checked = electrical.length > 0 && electrical.every(([, v]) => v.status === 'pass')
  return {
    landed,
    subtotal: !landed || r.totals?.estimated_landed_cost_usd == null,
    usd:
      landed && r.savings_proof?.modeled_line_count === 0
        ? null
        : ((landed
            ? (r.totals?.estimated_landed_cost_usd ?? r.totals?.known_landed_subtotal_usd)
            : (r.reference_cost?.subtotal_usd ?? r.totals?.known_parts_subtotal_usd)) ?? null),
    savings: landed ? (r.savings_proof?.total_savings_usd ?? null) : null,
    sample: !!r.unlocked_sample_lever,
    checked,
    electrical: electrical.filter(([, v]) => v.status !== 'pass').map(([k]) => k),
    solderless: solder?.violations.length ?? 0,
    solderlessChecked: !!solder?.enabled && solder.status === 'pass',
    covered: kit?.covered_count ?? 0,
    total: kit?.total_slots ?? 0,
    missing: kit?.slots.filter((s) => !s.present).map((s) => s[locale === 'zh' ? 'label_zh' : 'label_en']) ?? [],
    unpriced: r.unresolved_line_count ?? 0,
    lines: guest
      ? []
      : (r.lines ?? []).map((line) => ({
          name: line.name,
          quantity: line.quantity,
          sku: line.changes?.mpn || line.changes?.vendor_sku || line.mpn || line.supplier_part || '',
          price: line.supplier_reference?.usd ?? (line.pricing_status === 'estimated' ? 'estimated' : null),
          advice: advice.get(line.line_id) ?? wiring(line, locale),
          match:
            checked &&
            line.match_status === 'matched' &&
            !!line.part_id &&
            !/case|cable/.test(line.part_id) &&
            !line.blocking_reasons?.length &&
            !advice.has(line.line_id),
        })),
  }
}

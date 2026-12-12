import { buildBrief } from './bom.ts'
import type { StudioState } from './bom.ts'
import type { Locale } from './catalog-types.ts'
import { evaluateFcc, readinessCopy } from './fcc.ts'

export function buildAgentPrompt(state: StudioState, locale: Locale, pairing: readonly string[] = [], wave1 = false): string {
  const zh = locale === 'zh'
  const fcc = evaluateFcc(state.fcc)
  return [
    zh ? '协助完善以下硬件可行性简报。用厂商资料核对风险，标出未知项，并列出下一步验证。' : 'Review this hardware feasibility brief. Verify open risks with manufacturer sources and propose the next evidence to collect.',
    buildBrief(state),
    ...(pairing.length ? [zh ? '当前配对检查' : 'Current pairing checks', ...pairing.map(note => '- ' + note)] : []),
    `FCC KDB 996369 · ${fcc.route}`, ...fcc.risks.map(risk => '- ' + risk[zh ? 1 : 0]),
    ...fcc.missing.map(task => '- ' + readinessCopy[task][zh ? 1 : 0]),
    zh ? '公开工具：hardware_stage_checklist、certification_path、search_dev_boards、get_dev_board_spec、localize_hardware_bom。' : 'Public tools: hardware_stage_checklist, certification_path, search_dev_boards, get_dev_board_spec, localize_hardware_bom.',
    ...(state.shippingCountry ? [zh
      ? '请向开发板、传感器和整单工具传入 shipping_country="' + state.shippingCountry + '"，如已知还请传入 budget_usd 和 max_lead_days。'
      : 'Pass shipping_country="' + state.shippingCountry + '" (plus budget_usd and max_lead_days if known) to board, sensor and BOM tools for regional sourcing estimates.'] : []),
    ...(wave1 ? [zh ? '传感器和物联网架构：search_compatible_sensors、recommend_iot_cloud_stack。'
      : 'Sensor and IoT architecture tools: search_compatible_sensors, recommend_iot_cloud_stack.'] : []),
    zh ? '项目授权后可使用 requirements_submit 或 build_plan_submit。采购、报价与合规签署不在此范围。'
      : 'For an authorized workspace, use requirements_submit or build_plan_submit. Leave procurement, quotes, and regulatory sign-off out of scope.',
  ].join('\n')
}

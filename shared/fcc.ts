import type { Board } from './catalog-types.ts'

export const readinessTasks = ['supplier_ip', 'alternates', 'manufacturability', 'golden_sample'] as const
export type ReadinessTask = typeof readinessTasks[number]
export type FccInput = {
  radio: 'none' | 'wifi' | 'bluetooth' | 'thread_zigbee' | 'other_radio'
  radioSource: 'certified_module' | 'own_radio_design' | 'undecided'
  moduleGrant: 'full_modular' | 'limited_modular' | 'unknown'
  modifiedAntenna: boolean
  colocatedTransmitters: boolean
  nearBodyUnder20cm: boolean
  metalOrShieldedEnclosure: boolean
  targetMarkets: ('US' | 'EU' | 'OTHER')[]
  completed: ReadinessTask[]
}
export function suggestedFccRadio(board: Board): FccInput['radio'] {
  const radios = board.connectivity.join(' ')
  if (/wi[ -]?fi/i.test(radios)) return 'wifi'
  if (/thread|zigbee|matter/i.test(radios)) return 'thread_zigbee'
  if (/bluetooth|\bble\b/i.test(radios)) return 'bluetooth'
  return 'none'
}

export const defaultFcc: FccInput = {
  radio: 'none', radioSource: 'undecided', moduleGrant: 'unknown', modifiedAntenna: false,
  colocatedTransmitters: false, nearBodyUnder20cm: false, metalOrShieldedEnclosure: false,
  targetMarkets: ['US'], completed: [],
}
export const readinessCopy = {
  supplier_ip: ['Agree on NDA/NNN and access before sharing design files.', '共享设计文件前确认 NDA/NNN 和访问权限。'],
  alternates: ['Verify BOM alternatives and lead times.', '核实物料替代项与交期。'],
  manufacturability: ['Review DFM, DRC and test-point access.', '复核可制造性、设计规则与测试点。'],
  golden_sample: ['Define the golden sample and QC acceptance criteria.', '定义金样与质量验收标准。'],
} as const
export function evaluateFcc(input: FccInput) {
  const usesRadio = input.radio !== 'none'
  const triggers = input.modifiedAntenna || input.colocatedTransmitters || input.nearBodyUnder20cm || input.moduleGrant !== 'full_modular'
  const route = !usesRadio ? 'no_intentional_radio'
    : input.radioSource === 'certified_module' ? triggers ? 'c2pc_or_limited_review' : 'certified_module_integration'
      : 'own_certification'
  const missing = readinessTasks.filter(task => !input.completed.includes(task))
  return { route, missing, ready: readinessTasks.length - missing.length, decisionPending: usesRadio && input.radioSource === 'undecided',
    risks: [
      ...(usesRadio && input.modifiedAntenna ? [['Check antenna changes against the module grant.', '核对天线修改是否符合模组授权。']] : []),
      ...(usesRadio && input.metalOrShieldedEnclosure ? [['Review antenna keep-out and enclosure effects.', '复核天线净空与金属外壳影响。']] : []),
      ...(usesRadio && input.nearBodyUnder20cm ? [['Request a qualified RF exposure and SAR review.', '请专业人员复核射频暴露与 SAR。']] : []),
      ...(usesRadio && input.colocatedTransmitters ? [['Review co-located transmitters and simultaneous transmission.', '复核发射器共址与同时发射。']] : []),
      ...(input.targetMarkets.some(market => market !== 'US') ? [['Plan separate requirements for non-US markets.', '为美国之外的市场单独评估要求。']] : []),
    ],
  }
}

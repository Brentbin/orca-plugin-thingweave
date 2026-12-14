import { localizerPanel } from '../shared/localizer-ui.ts'
import { BOARDS, CLOUD_PROFILES, PARTNER_POLICIES, REGIONAL_POLICIES, SENSORS, XIAO_ONLY_STAGE } from '../shared/catalog-data.ts'
import type { Board, Bus, CloudInput, Sensor } from '../shared/catalog-types.ts'
import { disclosureUrl, evaluateBoardSensorCompatibility, evaluateCloud, i2cOverlap, matchesBoardQuery, matchesSensorQuery, sensorCautions } from '../shared/compatibility.ts'
import { addItem, buildBrief, categories, fileStem, initialState, restoreState, shippingCountries, stages, storageKey } from '../shared/bom.ts'
import type { Item, StudioState } from '../shared/bom.ts'
import { evaluateFcc, readinessCopy, readinessTasks, suggestedFccRadio } from '../shared/fcc.ts'
import type { FccInput } from '../shared/fcc.ts'
import { chooseLocale, translation } from '../shared/i18n.ts'
import { buildAgentPrompt } from '../shared/prompt-builder.ts'
import { action, control, create, externalLink, host, saveText } from '../shared/orca-types.ts'

const root = document.querySelector<HTMLElement>('#studio')
if (!root) throw new Error('Missing Studio root')

const tabs = { workbench: ['Workbench', '配对'], bom: ['Localize & Draft BOM', '本地化试算与草稿'], fcc: ['Readiness', '就绪评估'], workspace: ['Workspace', '工作区'] } as const
const track = ['wifi', 'ble', 'cellular', 'lorawan', 'lora_p2p', 'ethernet', 'thread_matter', 'zigbee', 'none'] as const
const modes = ['unspecified', 'managed_cloud', 'self_managed', 'local_lan_only', 'offline_standalone'] as const
const regions = ['unspecified', 'north_america', 'eu', 'uk', 'apac', 'china_mainland', 'other'] as const
const fleets = ['prototype_1_10', 'pilot_11_100', 'production_100_plus'] as const
const cloudCapabilities = ['dashboard', 'alerts', 'ota', 'mqtt', 'local_only', 'edge_gateway', 'modbus'] as const
const stageZh = ['创意', '概念验证', '功能原型', '外观原型', '工程样机', '首批 100 台', '重启项目']
const categoryZh = ['开发板', '传感器', '云平台', '电源', '机械', '其他']
const labels: Record<string, string> = {
  wifi: 'Wi-Fi', ble: 'BLE', cellular: '蜂窝网络', lorawan: 'LoRaWAN', lora_p2p: 'LoRa 点对点', ethernet: '以太网',
  thread_matter: 'Thread / Matter', zigbee: 'Zigbee', none: '无', unspecified: '未指定', managed_cloud: '托管云', self_managed: '自托管',
  local_lan_only: '仅局域网', offline_standalone: '离线独立', north_america: '北美', eu: '欧盟', uk: '英国', apac: '亚太',
  china_mainland: '中国大陆', other: '其他', prototype_1_10: '原型 1–10 台', pilot_11_100: '试点 11–100 台', production_100_plus: '量产 100+ 台',
  dashboard: '仪表盘', alerts: '告警', ota: 'OTA 更新', local_only: '仅本地', edge_gateway: '边缘网关', modbus: 'Modbus',
  bluetooth: '蓝牙', thread_zigbee: 'Thread / Zigbee', other_radio: '其他无线', certified_module: '已认证模组', own_radio_design: '自研射频',
  undecided: '未确定', full_modular: '完整模组授权', limited_modular: '有限模组授权', unknown: '未知',
}

function start(view: HTMLElement) {
  let state = { ...initialState }
  let language = chooseLocale(host?.locale)
  let t = translation(language)
  let writing: Promise<unknown> = Promise.resolve()
  let catalog: 'boards' | 'sensors' | 'cloud' = 'boards'
  let query = ''
  let radioFilter = 'all'
  let featureFilter = 'all'
  let sensorFilter = 'all'
  const selectedInterfaces = new Map<string, Bus>()
  let voltageFilter = false
  let customConnectivity = false
  let confirmClear = false
  let cloud: CloudInput = { connectivity: 'none', deploymentMode: 'unspecified', region: 'unspecified', fleetSize: 'prototype_1_10', capabilities: [] }
  const status = create('p', '', 'status')
  status.setAttribute('role', 'status')
  const announce = (message: string) => { status.textContent = message }

  function update(next: StudioState, redraw = true) {
    state = next
    const storage = host?.storage
    if (storage) writing = writing.catch(() => {}).then(() => storage.set(storageKey, next)).catch(() => {
      announce(t('Draft storage is unavailable.', '草稿存储不可用。'))
    })
    if (redraw) render()
  }

  const display = (choice: string) => language === 'zh' ? labels[choice] ?? choice : choice.replaceAll('_', ' ')

  function picker<T extends string>(name: string, options: readonly T[], selected: T, change: (value: T) => void, optionLabel: (choice: T) => string = display) {
    const select = create('select')
    for (const option of options) {
      const entry = create('option', optionLabel(option))
      entry.value = option
      select.append(entry)
    }
    select.value = selected
    select.addEventListener('change', () => {
      const option = options.find(choice => choice === select.value)
      if (option) change(option)
    })
    return control(name, select)
  }

  function field(name: string, value: string, change: (next: string) => void, type = 'text') {
    const input = create('input')
    input.type = type
    if (type === 'number') input.min = '1'
    input.value = value
    input.addEventListener('change', () => change(input.value))
    return control(name, input)
  }

  function checkbox(label: string, checked: boolean, change: (value: boolean) => void) {
    const input = create('input')
    input.type = 'checkbox'
    input.checked = checked
    input.addEventListener('change', () => change(input.checked))
    return control(label, input)
  }

  const link = (url: string, label: string) => externalLink(url, label, () => announce(t('External link was not opened.', '未打开外部链接。')))
  function officialLinks(url: string, slot: string, vendor: string, item?: string) {
    const links = create('div', undefined, 'actions')
    links.append(link(url, t('Manufacturer reference', '厂商资料')))
    const disclosure = disclosureUrl(PARTNER_POLICIES, slot, vendor, 'orca_studio', item)
    if (disclosure) {
      links.append(link(disclosure, t('Open partner disclosure', '查看合作披露页')))
      links.append(create('small', t('Availability depends on live site configuration.', '可用性取决于网站配置。')))
    }
    return links
  }

  function appendItem(item: Item) {
    update(addItem(state, item), false)
    announce(t(`Added ${item.name} to the draft.`, `已将 ${item.name} 添加到草稿。`))
  }

  function sensorItem(sensor: Sensor): Item {
    return { id: 'sensor:' + sensor.id, name: language === 'zh' && sensor.nameZh ? sensor.nameZh : sensor.name,
      category: 'sensor', quantity: 1, reason: sensor.interfaces.join(', '), source: sensor.wikiUrl,
      check: sensorCautions(sensor, language).join(' ') }
  }

  function detectConnectivity(board: Board): CloudInput['connectivity'] {
    const radios = board.connectivity.join(' ')
    return /wi[ -]?fi/i.test(radios) ? 'wifi' : /thread|matter/i.test(radios) ? 'thread_matter'
      : /zigbee/i.test(radios) ? 'zigbee' : /bluetooth|ble/i.test(radios) ? 'ble' : 'none'
  }

  const chosenBoard = () => BOARDS.find(board => board.id === state.boardId)
  const chosenSensors = () => SENSORS.filter(sensor => state.sensorIds.includes(sensor.id))

  function pairingDetails(): string[] {
    const board = chosenBoard()
    if (!board) return []
    return chosenSensors().flatMap(sensor => {
      const result = evaluateBoardSensorCompatibility(board, sensor, selectedInterfaces.get(sensor.id), language)
      const pins = result.pin_check
      const reading = pins.status === 'pin_mux_check_required' ? t('Verify pin multiplexing on the official board wiki.', '在板卡官方 Wiki 核对引脚复用。')
        : [pins.board_header_pins.length ? t('Silkscreen', '板卡丝印') + ' ' + pins.board_header_pins.join(' / ') : '',
          pins.catalog_pin_values.length ? t('Catalog GPIO/index', '目录 GPIO／编号') + ' ' + pins.catalog_pin_values.join(' / ') : ''].filter(Boolean).join(' · ')
      const adc = result.adc_range_check.status === 'range_caution_esp32c5_adc'
        ? t('A0 · about 2.5 V at 11 dB. The upper end may clip. Verify the ADC range and attenuation.', 'A0 · 11 dB 下约 2.5 V。高端读数可能削顶，请核验 ADC 量程与衰减。')
        : result.adc_range_check.status === 'verify_adc_vref_and_attenuation' ? t('Verify ADC reference and attenuation.', '核验 ADC 参考电压与衰减。') : ''
      return [`${sensor.sku} · ${result.supply_check.rating}${result.supply_check.current ? ' · ' + result.supply_check.current : ''} · ${result.logic_check.rating}`,
        reading, adc, ...(result.supply_check.checkBudget ? [t('Verify the supply current budget.', '核对供电电流预算。')] : []), ...result.cautions].filter(Boolean)
    })
  }

  function boardCards(list: HTMLElement) {
    const matches = BOARDS.filter(board => {
      const radios = board.connectivity.join(' ')
      const matchesRadio = radioFilter === 'all' || (radioFilter === 'none' ? detectConnectivity(board) === 'none' : new RegExp(radioFilter, 'i').test(radios))
      const lowPower = board.lowPowerMode?.match(/([\d.]+)\s*uA/i)
      const matchesFeature = featureFilter === 'all' || (featureFilter === 'battery' && board.hasBatteryCharging)
        || (featureFilter === 'sensor' && board.builtinSensors.length) || (featureFilter === 'sleep' && lowPower && Number(lowPower[1]) <= 50)
      return matchesBoardQuery(board, query) && matchesRadio && matchesFeature
    })
    for (const board of matches) {
      const card = create('article', undefined, 'card')
      card.append(create('h3', board.name), create('p', `${board.microcontroller} · ${board.clockSpeed} · ${board.flashSize}`, 'meta'),
        create('p', board.connectivity.join(' · ') || t('No radio', '无无线连接')))
      if (board.builtinSensors.length) card.append(create('p', board.builtinSensors.join(' · '), 'meta'))
      if (board.onboard) {
        const pins = board.onboard
        card.append(create('p', `microSD CS / USER_LED GPIO${pins.sd_cs} · PDM CLK ${pins.pdm_clk} / DATA ${pins.pdm_data}`, 'meta'))
      }
      if (board.lowPowerMode) card.append(create('p', board.lowPowerMode, 'meta'))
      const buttons = create('div', undefined, 'actions')
      const select = action(t(state.boardId === board.id ? 'Board selected' : 'Pair board', state.boardId === board.id ? '已选板卡' : '配对板卡'), () => {
        if (!customConnectivity) cloud = { ...cloud, connectivity: detectConnectivity(board) }
        const fcc = state.fccRadioOverridden ? state.fcc : { ...state.fcc, radio: suggestedFccRadio(board) }
        update({ ...state, boardId: board.id, fcc })
      })
      select.setAttribute('aria-pressed', String(state.boardId === board.id))
      buttons.append(select, action(t('Add to draft', '加入草稿'), () => appendItem({
        id: 'mcu:' + board.id, name: board.fullName, category: 'mcu', quantity: 1, reason: board.microcontroller, source: board.wikiUrl, check: '',
      })))
      card.append(buttons, officialLinks(board.wikiUrl, 'prototype-components', 'seeed', board.id))
      list.append(card)
    }
    if (!matches.length) list.append(create('p', t('No matching boards.', '没有匹配的板卡。')))
  }

  function sensorCards(list: HTMLElement) {
    if (XIAO_ONLY_STAGE) list.append(create('p', t('DFRobot sensors will appear after the Wave 1 catalog is connected.', '接入第一波目录后将显示 DFRobot 传感器。')))
    const matches = SENSORS.filter(sensor =>
      matchesSensorQuery(sensor, query) &&
      (sensorFilter === 'all' || sensor.interfaces.some(bus => bus === sensorFilter)) &&
      (!voltageFilter || (sensor.supply.minV <= 3.3 && sensor.supply.maxV >= 3.3 && sensor.powerClass !== '5v_rail_3v3_logic')))
    for (const sensor of matches) {
      const item = sensorItem(sensor)
      const selected = state.sensorIds.includes(sensor.id)
      const card = create('article', undefined, 'card')
      card.append(create('h3', item.name), create('p', `${sensor.sku} · ${sensor.supply.label} · ${sensor.logic}`, 'meta'))
      if (sensor.keySpecs) card.append(create('p', sensor.keySpecs, 'meta'))
      if (sensor.interfaces.length > 1) card.append(picker(t('Pairing interface', '配对接口'), sensor.interfaces,
        selectedInterfaces.get(sensor.id) ?? sensor.interfaces[0], value => { selectedInterfaces.set(sensor.id, value); render() }))
      for (const caution of sensorCautions(sensor, language)) card.append(create('p', caution, 'warning-text'))
      const pair = action(t(selected ? 'Unpair sensor' : 'Pair sensor', selected ? '取消配对' : '配对传感器'), () => {
        update({ ...state, sensorIds: selected ? state.sensorIds.filter(id => id !== sensor.id) : [...state.sensorIds, sensor.id] })
      })
      pair.setAttribute('aria-pressed', String(selected))
      card.append(pair, action(t('Add to draft', '加入草稿'), () => appendItem(item)),
        officialLinks(sensor.wikiUrl, 'prototype-components', 'dfrobot', sensor.id))
      list.append(card)
    }
    if (!XIAO_ONLY_STAGE && !matches.length) list.append(create('p', t('No matching sensors.', '没有匹配的传感器。')))
  }

  function cloudCards(list: HTMLElement) {
    const change = (next: CloudInput) => { cloud = next; render() }
    const fields = create('div', undefined, 'fields')
    fields.append(picker(t('Connectivity', '连接'), track, cloud.connectivity, value => { customConnectivity = true; change({ ...cloud, connectivity: value }) }),
      picker(t('Deployment', '部署方式'), modes, cloud.deploymentMode, value => change({ ...cloud, deploymentMode: value })),
      picker(t('Region', '地区'), regions, regions.find(region => region === cloud.region) ?? 'unspecified', value => change({ ...cloud, region: value })),
      picker(t('Fleet size', '设备规模'), fleets, cloud.fleetSize, value => change({ ...cloud, fleetSize: value })))
    const options = create('fieldset', undefined, 'checkboxes')
    options.append(create('legend', t('Capabilities', '能力')))
    for (const capability of cloudCapabilities) options.append(checkbox(display(capability), cloud.capabilities.includes(capability), checked => {
      change({ ...cloud, capabilities: checked ? [...cloud.capabilities, capability] : cloud.capabilities.filter(item => item !== capability) })
    }))
    list.append(fields, options)
    const profile = CLOUD_PROFILES.find(entry => entry.vendorId === 'thingsboard')
    const result = evaluateCloud(cloud, PARTNER_POLICIES, language, profile?.vendorId)
    const local = result.architecture_class === 'offline_standalone' || result.architecture_class === 'local_lan_only'
    if (XIAO_ONLY_STAGE && !local) {
      list.append(create('p', t('Hosted cloud profiles will appear after Wave 1 is connected.', '接入第一波目录后将显示托管平台方案。')))
      return
    }
    for (const text of [...result.options, ...result.notes]) if (text) list.append(create('p', text))
    if (!local && profile) {
      list.append(link(profile.docsUrl, t('Official ThingsBoard documentation', 'ThingsBoard 官方文档')),
        action(t('Add telemetry option to draft', '加入遥测方案草稿'), () => appendItem({
          id: 'cloud:' + result.architecture_class, name: result.options[0], category: 'cloud', quantity: 1, reason: result.options[0], source: profile.docsUrl, check: result.notes.join(' '),
        })))
    }
    for (const url of result.partner_disclosures) list.append(link(url, t('Open partner disclosure', '查看合作披露页')),
      create('small', t('Availability depends on live site configuration.', '可用性取决于网站配置。')))
  }

  function workbench(section: HTMLElement) {
    const switcher = create('div', undefined, 'segmented')
    for (const [key, name] of [['boards', t('Boards', '开发板')], ['sensors', t('Sensors', '传感器')], ['cloud', t('IoT cloud', '物联网云')]] as const) {
      const option = action(name, () => { catalog = key; query = ''; render() })
      option.setAttribute('aria-pressed', String(catalog === key))
      switcher.append(option)
    }
    section.append(switcher)
    const layout = create('div', undefined, 'workbench')
    const first = create('div', undefined, 'catalog-stack')
    const list = create('div', undefined, 'catalog-stack')
    const refreshList = () => { list.replaceChildren(); (catalog === 'boards' ? boardCards : sensorCards)(list) }
    if (catalog !== 'cloud') {
      const input = create('input')
      input.type = 'search'
      input.value = query
      input.addEventListener('input', () => { query = input.value; refreshList() })
      first.append(control(t('Search catalog', '搜索目录'), input))
      const filters = create('div', undefined, 'fields')
      if (catalog === 'boards') {
        filters.append(picker(t('Radio', '无线'), ['all', 'wi[ -]?fi', 'wi[ -]?fi 6', 'bluetooth', 'thread|matter', 'none'], radioFilter,
          value => { radioFilter = value; refreshList() }, choice => ({
            all: t('All', '全部'), 'wi[ -]?fi': 'Wi-Fi', 'wi[ -]?fi 6': 'Wi-Fi 6', bluetooth: 'BLE', 'thread|matter': 'Thread / Matter', none: t('No radio', '无无线'),
          })[choice] ?? choice),
        picker(t('Feature', '特性'), ['all','battery','sensor','sleep'], featureFilter, value => { featureFilter = value; refreshList() },
          choice => ({ all: t('All','全部'), battery: t('Battery charging','电池充电'), sensor: t('Built-in sensor','内置传感器'), sleep: t('Documented sleep ≤ 50 μA','已记录休眠 ≤ 50 μA') })[choice] ?? choice))
      } else {
        filters.append(picker(t('Interface', '接口'), ['all','i2c','uart','spi','analog','gpio','onewire','rs485','modbus'], sensorFilter,
          value => { sensorFilter = value; refreshList() }, bus => ({
            all: t('All', '全部'), i2c: 'I²C', uart: 'UART', spi: 'SPI', analog: t('Analog', '模拟'),
            gpio: 'GPIO', onewire: '1-Wire', rs485: 'RS485', modbus: 'Modbus',
          })[bus] ?? bus), checkbox(t('3.3 V supply supported', '支持 3.3V 供电'), voltageFilter,
          checked => { voltageFilter = checked; refreshList() }))
      }
      first.append(filters)
      refreshList()
    } else cloudCards(list)
    first.append(list)
    layout.append(first)
    if (catalog !== 'cloud') {
      const pair = create('aside', undefined, 'card pair')
      pair.append(create('h2', t('Pairing checks', '配对检查')),
        create('p', chosenBoard()?.name ?? t('Select a board to check a pairing.', '选择板卡以检查配对。')))
      const details = pairingDetails()
      for (const note of details) pair.append(create('p', note))
      for (const match of i2cOverlap(chosenSensors())) pair.append(create('p',
        `${match.first} / ${match.second} · ${match.address} · ${match.kind === 'conditional' ? t('overlap only with matching address selections', '地址设为相同时才冲突') : t('check default or fixed I²C address conflict', '核对默认或固定 I²C 地址冲突')}`, 'warning-text'))
      layout.append(pair)
    }
    section.append(layout)
  }

  function onSave(result: 'saved' | 'cancelled' | 'unavailable') {
    announce(result === 'saved' ? t('File saved.', '已保存。') : result === 'cancelled' ? t('Save cancelled.', '已取消保存。') : t('Save is unavailable.', '无法保存。'))
  }

  function copyPrompt(target: HTMLElement) {
    const text = buildAgentPrompt(state, language, pairingDetails(), !XIAO_ONLY_STAGE)
    const fallback = () => {
      const area = create('textarea')
      area.value = text
      area.readOnly = true
      area.setAttribute('aria-label', t('Workspace agent prompt', '工作区 Agent 提示词'))
      target.replaceChildren(area)
      area.select()
      try {
        if (document.execCommand('copy')) { target.replaceChildren(); announce(t('Prompt copied.', '已复制提示词。')); return }
      } catch {
        // The selected text is still available for the system Copy command.
      }
      announce(t('Use your system Copy command to copy the selected prompt.', '请使用系统复制命令复制选中的提示词。'))
    }
    const copy = navigator.clipboard?.writeText(text)
    if (copy) void copy.then(() => announce(t('Prompt copied.', '已复制提示词。')), fallback)
    else fallback()
  }

  function regionalSourcing() {
    const card = create('section', undefined, 'card')
    const countries = ['global', ...shippingCountries] as const
    const names = new Intl.DisplayNames(language, { type: 'region' })
    const destination = state.shippingCountry || 'global'
    const country = picker(t('Shipping country', '收货国家或地区'), countries, destination,
      value => update({ ...state, shippingCountry: value === 'global' ? '' : value }),
      value => value === 'global' ? t('Global', '全球') : `${names.of(value)} (${value})`)
    card.append(create('h3', t('Regional sourcing', '区域采购')), country)
    if (destination !== 'global') {
      const references = create('div', undefined, 'fields')
      const vendors: Record<string,string> = { seeed: 'Seeed Studio', dfrobot: 'DFRobot', digikey: 'DigiKey' }
      for (const policy of REGIONAL_POLICIES.filter(rule => rule.countries.includes(destination))) {
        const row = create('article', undefined, 'card')
        const money = (amount: number) => new Intl.NumberFormat(language, { style: 'currency', currency: policy.currency }).format(amount)
        row.append(create('strong', `${vendors[policy.vendor] ?? policy.vendor} · ${t(policy.labelEn, policy.labelZh)}`))
        row.append(create('p', policy.shipping === null ? t('Shipping fee varies by cart.', '运费按购物车确认。') :
          t(`Reference shipping ${money(policy.shipping)}.`, `参考运费 ${money(policy.shipping)}。`), 'meta'))
        if (policy.group === 'dfrobot_global_au') row.append(create('p',
          t('Above USD 150 and up to 2 kg, confirm free express eligibility at checkout.', '超过 150 美元且不超过 2 kg 时，请在结账时确认快递免邮资格。'), 'meta'))
        else if (policy.threshold !== null) row.append(create('p',t(`Eligible cart threshold ${money(policy.threshold)}.`, `符合条件的订单满 ${money(policy.threshold)} 免运。`), 'meta'))
        if (policy.minimumOrder !== undefined) row.append(create('p', t(`Minimum order ${money(policy.minimumOrder)}.`, `最低订单金额 ${money(policy.minimumOrder)}。`), 'meta'))
        if (policy.leadMin !== null && policy.leadMax !== null) {
          const days = policy.leadMin === policy.leadMax ? String(policy.leadMax) : `${policy.leadMin}–${policy.leadMax}`
          row.append(create('p', t(`Reference lead time ${days} calendar days.`, `参考交期 ${days} 个自然日。`), 'meta'))
        }
        row.append(link(policy.source, t('Delivery policy', '配送政策')))
        references.append(row)
      }
      card.append(references)
    }
    card.append(create('p', t(
      'Compare compatible parts in the same fulfillment group before splitting carts. Send this BOM, budget and lead-time target to your workspace agent for a whole-cart estimate.',
      '拆单前比较同一配送组内的兼容器件。把 BOM、预算和目标交期交给工作区 Agent 计算整单参考费用。'), 'meta'))
    return card
  }

  function bom(section: HTMLElement) {
    const header = create('div', undefined, 'fields')
    header.append(field(t('Project name', '项目名称'), state.name, name => update({ ...state, name }, false)),
      field(t('Goal', '目标'), state.goal, goal => update({ ...state, goal }, false)),
      picker(t('Prototype stage', '原型阶段'), stages, state.stage, stage => update({ ...state, stage }, false),
        stage => language === 'zh' ? stageZh[stages.indexOf(stage)] : display(stage)))
    const exportActions = create('div', undefined, 'actions')
    const promptFallback = create('div')
    exportActions.append(
      action(t('Save hardware brief', '保存硬件简报'), () => saveText(`${fileStem(state.name)}.hardware-brief.md`, 'text/markdown;charset=utf-8', buildBrief(state), onSave)),
      action(t('Copy workspace agent prompt', '复制工作区 Agent 提示词'), () => copyPrompt(promptFallback)))
    section.append(header, localizerPanel(t,()=>buildBrief(state),state.shippingCountry || ""), regionalSourcing(), exportActions, promptFallback,
      create('p', t(`${state.bom.length} items · ${state.bom.reduce((sum, row) => sum + row.quantity, 0)} units`,
        `${state.bom.length} 项 · ${state.bom.reduce((sum, row) => sum + row.quantity, 0)} 件`), 'meta'))
    for (const item of state.bom) {
      const card = create('article', undefined, 'card fields')
      const change = (patch: Partial<Item>) => update({ ...state, bom: state.bom.map(row => row.id === item.id ? { ...row, ...patch } : row) }, false)
      card.append(field(t('Part name', '部件名称'), item.name, name => change({ name })),
        picker(t('Category', '类别'), categories, item.category, category => change({ category }), category => language === 'zh' ? categoryZh[categories.indexOf(category)] : display(category)),
        field(t('Quantity', '数量'), String(item.quantity), raw => { const value = Number(raw); if (Number.isSafeInteger(value) && value > 0) change({ quantity: value }) }, 'number'),
        field(t('Reason', '选择理由'), item.reason, reason => change({ reason })),
        field(t('Manufacturer source', '厂商来源'), item.source, source => change({ source })),
        field(t('Open check', '待核查'), item.check, check => change({ check })),
        action(t('Delete item', '删除条目'), () => update({ ...state, bom: state.bom.filter(row => row.id !== item.id) })))
      section.append(card)
    }
    const actions = create('div', undefined, 'actions')
    actions.append(action(t('Add custom part', '新增自定义部件'), () => appendItem({
      id: 'custom:' + crypto.randomUUID(), name: t('Custom part', '自定义部件'), category: 'other', quantity: 1, reason: '', source: '', check: '',
    })))
    actions.firstElementChild?.addEventListener('click', render)
    if (state.bom.length) {
      actions.append(action(confirmClear ? t('Confirm clear draft', '确认清空') : t('Clear draft', '清空草稿'), () => {
        if (confirmClear) { confirmClear = false; update({ ...state, bom: [] }) }
        else { confirmClear = true; render() }
      }))
      if (confirmClear) actions.append(action(t('Cancel', '取消'), () => { confirmClear = false; render() }))
    }
    section.append(actions)
  }

  function fcc(section: HTMLElement) {
    const apply = (patch: Partial<FccInput>) => update({ ...state, fcc: { ...state.fcc, ...patch } })
    const data = state.fcc
    const result = evaluateFcc(data)
    const fields = create('div', undefined, 'fields')
    fields.append(picker(t('Radio', '无线类型'), ['none','wifi','bluetooth','thread_zigbee','other_radio'], data.radio, radio => update({ ...state, fcc: { ...data, radio }, fccRadioOverridden: true })),
      picker(t('Radio source', '无线来源'), ['undecided','certified_module','own_radio_design'], data.radioSource, radioSource => apply({ radioSource })),
      picker(t('Module grant', '模组授权'), ['unknown','full_modular','limited_modular'], data.moduleGrant, moduleGrant => apply({ moduleGrant })))
    const toggles = create('fieldset', undefined, 'checkboxes')
    toggles.append(create('legend', t('Integration factors', '集成因素')))
    for (const [key, label] of [
      ['modifiedAntenna', t('Modified antenna', '修改天线')], ['colocatedTransmitters', t('Co-located transmitters', '发射器共址')],
      ['nearBodyUnder20cm', t('Near-body use under 20 cm', '距人体小于 20 厘米')], ['metalOrShieldedEnclosure', t('Metal or shielded enclosure', '金属或屏蔽外壳')],
    ] as const) toggles.append(checkbox(label, data[key], value => apply({ [key]: value })))
    for (const market of ['US','EU','OTHER'] as const) toggles.append(checkbox(t('Market ' + market, '目标市场 ' + market), data.targetMarkets.includes(market), value => {
      apply({ targetMarkets: value ? [...data.targetMarkets, market] : data.targetMarkets.filter(entry => entry !== market) })
    }))
    const text = {
      no_intentional_radio: t('Part 15B unintentional radiator review', 'Part 15B 非故意辐射设备评估'),
      certified_module_integration: t('Certified module host integration', '预认证模组的主机集成'),
      c2pc_or_limited_review: t('Limited modular, permissive change or exposure review', '有限模组、许可变更或暴露评估'),
      own_certification: result.decisionPending ? t('Certification route pending', '认证路径待定') : t('Full RF certification planning', '完整射频认证规划'),
    }[result.route]
    section.append(create('p', t('Planning guidance only. Verify applicable FCC requirements with a qualified lab or TCB.', '仅用于规划。请向有资质的实验室或认证机构核实适用 FCC 要求。'), 'warning'),
      fields, toggles, create('h2', `FCC KDB 996369 · ${text}`))
    for (const risk of result.risks) section.append(create('p', risk[language === 'zh' ? 1 : 0]))
    const readiness = create('fieldset', undefined, 'checkboxes')
    readiness.append(create('legend', t('First 100 units', '首批 100 台') + ` · ${result.ready}/4`))
    for (const task of readinessTasks) readiness.append(checkbox(readinessCopy[task][language === 'zh' ? 1 : 0], data.completed.includes(task),
      value => apply({ completed: value ? [...data.completed, task] : data.completed.filter(entry => entry !== task) })))
    const guides = create('div', undefined, 'actions')
    guides.append(link('https://thingweave.com/blog/fcc-modular-approval-vs-full-certification', t('FCC modular approval guide', 'FCC 模组认证指南')),
      link('https://thingweave.com/blog/prototype-to-first-100-units', t('First 100 units guide', '首批 100 台指南')))
    section.append(readiness, guides, action(t('Add open risks to draft brief', '将待验证风险加入简报'), () => {
      update({ ...state, risks: [...new Set([...state.risks, ...result.risks.map(risk => risk[language === 'zh' ? 1 : 0]),
        ...result.missing.map(task => readinessCopy[task][language === 'zh' ? 1 : 0])])] }, false)
      announce(t('Readiness checks added to draft.', '已将就绪检查加入草稿。'))
    }))
  }

  function workspace(section: HTMLElement) {
    const guides = create('article', undefined, 'card')
    const project = create('article', undefined, 'card')
    guides.append(create('h2', 'thingweave-public'), create('p', t('Public hardware guidance needs no sign-in.', '公开硬件指南无需登录。')),
      create('p', 'search_guides · get_guide · certification_path · hardware_stage_checklist · search_dev_boards · get_dev_board_spec'),
      create('p', 'MCP Skill · thingweave-hardware-planning'))
    if (!XIAO_ONLY_STAGE) guides.append(create('p', 'search_compatible_sensors · recommend_iot_cloud_stack'))
    project.append(create('h2', 'thingweave'), create('p', t('Open Settings → MCP servers → From plugins → thingweave → Sign in.',
      '打开 Settings → MCP servers → From plugins → thingweave → Sign in。')),
    create('p', t('Use Google or an email code when enabled. Review OAuth scopes before granting project access.',
      '使用 Google 登录，或在启用时使用邮箱验证码。授权项目访问前请核对 OAuth 权限。')),
    create('p', 'read · project:write · attachment:write · export · compute:write · offline_access'),
    create('p', t('Quotes, purchasing, manufacturing, payments and sign-off are outside this workspace.',
      '工作区不提供报价、采购、制造、付款或签署。')))
    const links = create('div', undefined, 'actions')
    links.append(link('https://thingweave.com/account', t('Open workspace', '打开工作区')),
      link('https://thingweave.com/oauth/grants', t('Manage grants', '管理授权')),
      link('https://thingweave.com/agent-setup?client=orca', t('Orca setup guide', 'Orca 接入指南')))
    project.append(links)
    section.append(guides, project)
  }

  function render() {
    language = chooseLocale(host?.locale, state.locale)
    t = translation(language)
    document.documentElement.lang = language
    const header = create('header', undefined, 'page-header')
    header.append(create('h1', 'ThingWeave Studio'),
      picker(t('Language', '语言'), ['auto','en','zh'], state.locale, locale => update({ ...state, locale }),
        choice => ({ auto: t('Automatic', '自动'), en: 'EN', zh: '中文' })[choice]))
    const nav = create('nav', undefined, 'segmented')
    nav.setAttribute('aria-label', 'ThingWeave Studio')
    for (const tab of ['workbench','bom','fcc','workspace'] as const) {
      const option = action(t(tabs[tab][0], tabs[tab][1]), () => update({ ...state, tab }))
      option.setAttribute('aria-pressed', String(tab === state.tab))
      nav.append(option)
    }
    const viewSection = create('section', undefined, 'view')
    ;({ workbench, bom, fcc, workspace })[state.tab](viewSection)
    view.replaceChildren(header, nav, status, viewSection)
  }

  void (async () => {
    try {
      if (host) state = restoreState(await host.storage.get(storageKey))
    } catch {
      announce(t('Draft storage is unavailable.', '草稿存储不可用。'))
    }
    const board = chosenBoard()
    if (board) cloud = { ...cloud, connectivity: detectConnectivity(board) }
    render()
  })()
}
start(root)

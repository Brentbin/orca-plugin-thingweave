import type { Board, Bus, CloudInput, Locale, PartnerPolicy, PartnerSurface, Sensor } from './catalog-types.ts'

const supplyStatus = {
  '3.3v_direct': 'ok_3v3_rail',
  '3.3v_direct_pullup': 'ok_3v3_rail_with_pullup',
  '3.3v_vcc_required_for_3v3_bus': 'ok_when_powered_at_3v3',
  '5v_rail_3v3_logic': 'requires_5v_vbus_or_external_5v',
} as const

const mainsCaution = 'Mains AC switching requires qualified electrical isolation, creepage/clearance verification, and local-code compliance. Do not prototype live mains AC on open breadboards.'
const relayRating = 'DFRobot Wiki lists through-current of 10 A NO and 5 A NC separately from load ratings. See the manufacturer table for the exact contact/load combination.'

export function sensorCautions(sensor: Sensor, locale: Locale = 'en'): string[] {
  const zh = locale === 'zh'
  const notes: string[] = []
  if (sensor.powerClass === '5v_rail_3v3_logic') notes.push(zh
    ? '需要 USB-C VBUS 或独立的 5V 电源。XIAO ESP32-C6 单用电池时，5V 引脚无输出。请核对 5V 电流预算。'
    : 'Use USB-C VBUS or an external 5 V rail with a verified current budget. The XIAO ESP32-C6 5 V pin has no output on battery power alone.')
  if (sensor.id === 'dfr0017') notes.push(...(zh
    ? ['DFRobot Wiki 分别列出 10 A 常开、5 A 常闭的通流额定值与各接点的负载额定值。请核对厂商表格。', '市电切换需要专业人员验证电气隔离、爬电距离和电气间隙，并遵循当地规范。严禁在开放式面包板上接入带电市电。']
    : [relayRating, mainsCaution]))
  if (sensor.id === 'sen0291') notes.push(zh
    ? 'I²C 电平为 0–VCC。直连 3.3V 总线须以 3.3V 供电，或使用双向 I²C 电平转换器。'
    : 'I²C logic is 0–VCC. Power VCC at 3.3 V for direct connection to a 3.3 V I²C bus, or use a bidirectional I²C level shifter.')
  if (sensor.powerClass === '3.3v_direct_pullup') notes.push(zh ? '1-Wire 数据线需要外接 4.7 kΩ 上拉至 3.3V。' : '1-Wire DATA needs an external 4.7 kΩ pull-up to 3.3 V.')

  for (const caution of sensor.cautions ?? []) {
    const note = caution.trim().normalize('NFKC')
    if (!note ||
      (sensor.id === 'dfr0017' && /mains/i.test(note) && /isolation.*creepage|breadboard/i.test(note)) ||
      (sensor.id === 'sen0291' && /i2c.*vcc/i.test(note) && /3\.3\s*v/i.test(note)) ||
      (sensor.powerClass === '3.3v_direct_pullup' && /4\.7.*pull[ -]?up/i.test(note)) ||
      (sensor.powerClass === '5v_rail_3v3_logic' && /\bvbus\b/i.test(note) && /\b5\s*v\b/i.test(note))) continue

    if (!zh || /\p{Script=Han}/u.test(note)) notes.push(caution.trim())
    else if (sensor.id === 'sen0536' && /measurement mode.*peak current/i.test(note)) {
      notes.push('目录电流为平均值。请按所选测量模式核对峰值电流与供电预算。')
    } else notes.push('其他使用注意事项请查阅厂商资料。')
  }
  return [...new Set(notes)]
}

function normalizeSearch(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

const searchGroups = [
  ['light', 'lux', 'ambient light', '光照', '光强'],
  ['uv', 'ultraviolet', '紫外线'],
  ['multiplexer', 'mux', '多路复用', '多路'],
  ['bluetooth', 'ble', '蓝牙', '低功耗蓝牙'],
  ['wifi', 'wi-fi', '无线局域网'],
  ['wifi6', 'wi-fi 6', 'wifi 6', '802.11ax'],
  ['sleep', 'deep sleep', 'low power', 'ultra-low power', 'system off', '低功耗', '深度睡眠', '休眠'],
  ['battery', 'battery charging', '电池', '锂电池', '充电'],
  ['camera', '摄像头', '相机'],
  ['microphone', 'mic', 'pdm mic', '麦克风'],
  ['imu', 'accelerometer', 'acceleration', 'gyroscope', 'gyro', '6-axis', '6axis', 'inertial', 'attitude',
    '六轴', '6轴', '姿态', '惯性传感器', '惯性', '陀螺仪', '加速度计', '加速度'],
  ['temperature', '温度计', '温度'],
  ['humidity', 'rh', '湿度'],
  ['pressure', 'barometric pressure', 'barometer', 'hpa', '气压计', '气压'],
  ['radar', 'mmwave', 'mm wave', 'presence', 'human presence', '毫米波', '人体存在', '雷达'],
  ['ranging', 'range finder', 'rangefinder', 'distance', 'tof', 'time of flight', '测距', '距离'],
  ['laser', '激光'],
  ['co2', 'carbon dioxide', '二氧化碳'],
  ['infrared', '红外'],
  ['air quality', 'voc', 'tvoc', '空气质量', '挥发性有机物'],
  ['soil', 'soil moisture', '土壤湿度', '土壤'],
  ['waterproof', '防水'],
  ['capacitive', '电容式', '电容'],
  ['digital', '数码', '数字'],
  ['isolated', '隔离'],
  ['current', 'power', 'power consumption', 'wattmeter', 'ammeter', '电流', '功耗', '功率', '功率计', '电流表'],
  ['relay', '继电器'],
  ['rs485', 'rs-485', '485'],
  ['i2c', 'iic'],
  ['onewire', '1-wire', 'one wire', '单总线'],
  ['sensor', 'sensors', '传感器'],
  ['board', 'boards', '开发板'],
] as const
const searchableAliases = new Map<string, string>()
for (const [key, ...aliases] of searchGroups) {
  const token = '#' + normalizeSearch(key).replaceAll(' ', '-')
  for (const alias of [key, ...aliases]) searchableAliases.set(normalizeSearch(alias), token)
}
searchableAliases.set('温湿度', '#temperature #humidity')
searchableAliases.set('低功耗模式', '#sleep')
for (const phrase of ['模组', '模块', '探头', '检测', '测量', '探测', '监测', '采集', '仪', '器']) {
  searchableAliases.set(phrase, '#sensor-filler')
}
const sensorQueryNoise = new Set(['#sensor', '#board', '#sensor-filler', 'module', 'modules', 'monitor', 'detector', 'meter', 'probe', 'breakout'])
const aliasPattern = new RegExp([...searchableAliases.keys()].sort((a, b) => b.length - a.length)
  .map(alias => /\p{Script=Han}/u.test(alias) ? alias : `\\b${alias}\\b`).join('|'), 'gu')

function searchTokens(text: string) {
  return normalizeSearch(text).replace(aliasPattern, alias => ' ' + searchableAliases.get(alias) + ' ').trim().split(/\s+/).filter(Boolean)
}

function matchesCatalogQuery(fields: readonly string[], terms: readonly string[]) {
  if (!terms.length) return true
  const normalized = fields.map(normalizeSearch)
  const tokens = new Set(fields.flatMap(searchTokens))
  return terms.every(term => tokens.has(term) || (term === '#wifi' && tokens.has('#wifi6')) ||
    (!term.startsWith('#') && normalized.some(field => field.includes(term) || field.replaceAll(' ', '').includes(term))))
}

export function matchesBoardQuery(board: Board, query: string): boolean {
  return matchesCatalogQuery(['board', board.id, board.name, board.fullName, board.sku, board.microcontroller, board.architecture,
    ...board.connectivity, ...board.builtinSensors, ...board.features, ...board.supportedLanguages,
    ...(board.lowPowerMode && !/\b(?:no|not)\b/i.test(board.lowPowerMode) ? [board.lowPowerMode] : []),
    ...(board.hasBatteryCharging ? ['battery charging'] : [])], searchTokens(query))
}

export function matchesSensorQuery(sensor: Sensor, query: string): boolean {
  const terms = searchTokens(query).filter(term => !sensorQueryNoise.has(term))
  if (!terms.length) return !query.trim()
  const descriptors = [sensor.name, sensor.nameZh ?? '', sensor.sku, sensor.id,
    ...sensor.interfaces, ...sensor.phenomenonTags ?? [], ...sensor.keywords ?? [],
    ...(sensor.category === 'presence_ranging' ? ['distance'] : [])]
  if (terms.includes('#current') && !matchesCatalogQuery(descriptors, ['#current'])) return false
  return matchesCatalogQuery([...descriptors, sensor.keySpecs ?? ''], terms)
}

function catalogPins(board: Board, bus: Bus): readonly string[] {
  switch (bus) {
    case 'i2c': return board.pins.i2c.map(({ sda, scl }) => `SDA ${sda}, SCL ${scl}`)
    case 'uart': return board.pins.uart.map(({ tx, rx }) => `TX ${tx}, RX ${rx}`)
    case 'spi': return board.pins.spi.map(({ mosi, miso, sck, cs }) => `MOSI ${mosi}, MISO ${miso}, SCK ${sck}, CS ${cs}`)
    case 'analog': return board.pins.analog.map(String)
    case 'gpio':
    case 'onewire': return board.pins.digital.map(String)
    default: return []
  }
}

export function evaluateBoardSensorCompatibility(board: Board, sensor: Sensor, bus = sensor.interfaces[0], locale: Locale = 'en') {
  const pinValues = bus ? catalogPins(board, bus) : []
  const headerPins = bus ? board.headerPins?.[bus] ?? [] : []
  const analog = bus === 'analog' && sensor.analogOutput !== undefined
  return {
    supply_check: { status: supplyStatus[sensor.powerClass], rating: sensor.supply.label, current: sensor.supply.current, checkBudget: (sensor.supply.maxMa ?? 0) >= 15 },
    logic_check: {
      status: bus === 'analog' ? 'see_adc_range_check'
        : sensor.id === 'dfr0017' ? 'verify_3v3_ttl_trigger_for_revision'
        : sensor.id === 'sen0395' ? bus === 'uart' ? '3v3_uart_logic' : 'verify_gpio_logic'
          : sensor.powerClass === '3.3v_vcc_required_for_3v3_bus' ? '3v3_only_when_vcc_3v3' : '3v3_compatible',
      rating: sensor.logic,
    },
    pin_check: {
      status: !bus || !sensor.interfaces.includes(bus) ? 'interface_not_documented'
        : !pinValues.length ? 'pin_mux_check_required' : 'catalog_pins_available',
      board_header_pins: headerPins,
      catalog_pin_values: pinValues,
    },
    adc_range_check: {
      status: !analog ? 'not_applicable' : board.id === 'esp32c5' ? 'range_caution_esp32c5_adc' : 'verify_adc_vref_and_attenuation',
      ...(analog && board.id === 'esp32c5' ? { pin: 'A0', effectiveMaxV: 2.5, attenuationDb: 11 } : {}),
    },
    cautions: sensorCautions(sensor, locale),
  }
}

export function i2cOverlap(sensors: readonly Sensor[]) {
  return sensors.flatMap((first, index) => {
    if (!first.i2c) return []
    return sensors.slice(index + 1).flatMap(second => {
      if (!first.i2c || !second.i2c) return []
      const original = first.i2c
      const other = second.i2c
      const otherAddresses = [other.primary, ...other.selectable]
      return [...new Set([original.primary, ...original.selectable])]
        .filter(address => otherAddresses.includes(address))
        .map(address => ({ first: first.sku, second: second.sku, address,
          kind: original.fixed && other.fixed ? 'fixed' : original.primary === address && other.primary === address ? 'default' : 'conditional' }))
    })
  })
}

export function disclosureUrl(policies: readonly PartnerPolicy[], slot: string, vendor: string, surface: PartnerSurface, item?: string): string | undefined {
  const policy = policies.find(rule => rule.slotSlug === slot && rule.vendorId === vendor)
  if (!policy?.allowedSurfaces.includes(surface)) return undefined
  const query = new URLSearchParams({ vendor, from: '/orca-studio' })
  if (item) query.set('item', item)
  return `https://thingweave.com/go/${encodeURIComponent(slot)}?${query}`
}

const transportNotes = {
  wifi: ['Wi-Fi uplink available when the network and credentials are configured.', '配置网络与凭据后可用 Wi-Fi 上行。'],
  ethernet: ['Use an Ethernet uplink with appropriate network access.', '通过已配置网络访问权限的以太网上行。'],
  ble: ['Use a phone or a BLE-to-IP gateway.', '使用手机或 BLE 转 IP 网关。'],
  thread_matter: ['Use a Thread Border Router or Matter controller.', '使用 Thread 边界路由器或 Matter 控制器。'],
  zigbee: ['Use a Zigbee coordinator and an IP bridge.', '使用 Zigbee 协调器和 IP 网桥。'],
  lorawan: ['Use a LoRaWAN gateway and network server.', '使用 LoRaWAN 网关和网络服务器。'],
  lora_p2p: ['Raw LoRa point-to-point requires a custom bridge to IP.', 'LoRa 点对点传输需要自定义 IP 网桥。'],
  cellular: ['Budget cellular wake time and payloads. Consider CoAP, LwM2M or compact MQTT.', '估算蜂窝唤醒与数据成本。考虑 CoAP、LwM2M 或紧凑 MQTT。'],
  none: ['', ''],
} as const

function capabilityNotes(input: CloudInput, mode: 'offline' | 'lan' | 'wan', locale: Locale): string[] {
  const zh = locale === 'zh'
  const notes = {
    dashboard: zh ? '基于保留的数据生成看板。' : 'Build dashboards over retained telemetry.',
    alerts: zh ? '设置阈值和设备心跳异常告警。' : 'Set thresholds and test missing-heartbeat alerts.',
    ota: mode === 'offline' ? zh ? '通过本地介质交付已签名更新。' : 'Deliver signed updates via local media.'
      : mode === 'lan' ? zh ? '在私有局域网分发签名固件并验证回退。' : 'Serve signed firmware on the private LAN and test rollback.'
        : zh ? '使用签名固件、分批部署与回退。' : 'Use signed firmware, staged delivery, and rollback.',
    mqtt: mode === 'offline' ? zh ? '本地缓冲遥测数据，按需手动导出。' : 'Buffer telemetry locally and export it manually.'
      : zh ? '制定 MQTT 主题和保留策略。' : 'Define MQTT topics and retention.',
    edge_gateway: mode === 'wan' ? zh ? '为现场总线选用工业协议网关。' : 'Use an industrial protocol gateway where needed.'
      : zh ? '在设备或直连适配器采集数据。' : 'Collect data on-device or via a local adapter.',
    modbus: mode === 'offline' ? zh ? '通过直连适配器采集 Modbus 数据。' : 'Collect Modbus data via a directly attached adapter.'
      : zh ? '需要时使用 Modbus 转 MQTT 网关。' : 'Use a Modbus-to-MQTT gateway where required.',
    local_only: '',
  }
  return [...new Set(input.capabilities.map(capability => notes[capability]).filter(Boolean))]
}

export function evaluateCloud(input: CloudInput, policies: readonly PartnerPolicy[], locale: Locale = 'en', partnerVendor?: string) {
  const zh = locale === 'zh'
  if (input.connectivity === 'none' || input.deploymentMode === 'offline_standalone' || input.region === 'air_gapped') return {
    architecture_class: 'offline_standalone',
    options: [zh ? '本地闪存或 SD 卡循环存储。可手动通过 USB、SD 卡或 BLE 导出。' : 'Use a local flash or SD ring buffer with optional USB, SD, or BLE-direct export.'],
    partner_disclosures: [], notes: capabilityNotes(input, 'offline', locale),
  }
  if (input.deploymentMode === 'local_lan_only' || input.capabilities.includes('local_only')) return {
    architecture_class: 'local_lan_only',
    options: [zh ? '私有局域网运行 Mosquitto、SQLite 或 InfluxDB 与 Grafana。更新可通过局域网交付。' : 'Keep Mosquitto, SQLite or InfluxDB, and Grafana on the private LAN. For OTA use a LAN update server.'],
    partner_disclosures: [], notes: capabilityNotes(input, 'lan', locale),
  }
  const managedRegion = input.region === 'north_america' || input.region === 'eu'
  const selfManaged = input.deploymentMode === 'self_managed' || input.region === 'self_hosted' || (!managedRegion && input.region !== 'unspecified')
  const architecture = selfManaged ? 'self_managed_preferred'
    : managedRegion ? 'managed_cloud_preferred'
      : input.deploymentMode === 'managed_cloud' ? 'managed_cloud_region_choice_required' : 'cloud_or_self_managed'
  const regionalHost = input.region === 'eu' ? 'eu.thingsboard.cloud' : 'thingsboard.cloud'
  const cloud = managedRegion ? `ThingsBoard Cloud · ${regionalHost}`
    : zh ? 'ThingsBoard Cloud · 需明确选择北美或欧盟，不推断数据驻留。' : 'ThingsBoard Cloud · choose North America or the EU explicitly. Data residency is undetermined.'
  const self = zh ? '自托管 ThingsBoard（Docker 或 Kubernetes），可部署在所需司法辖区。另有单独签约的 Private Cloud。' : 'ThingsBoard Self-Managed (Docker or Kubernetes) in the required jurisdiction. Private Cloud is a separately contracted offering.'
  const diy = zh ? '中立备选：自托管 MQTT + 时序数据库 + Grafana。' : 'Neutral alternative: self-hosted MQTT, a time-series database, and Grafana.'
  const link = partnerVendor ? disclosureUrl(policies, 'iot-cloud', partnerVendor, 'orca_studio') : undefined
  const scale = {
    prototype_1_10: zh ? '原型可采用单节点。' : 'A single node can suit a prototype.',
    pilot_11_100: zh ? '试点考虑设备证书与自动备份。' : 'For a pilot, plan device certificates and automated backups.',
    production_100_plus: zh ? '规模化时评估代理分区、扩容与分批固件发布。' : 'At scale, plan broker capacity, partitioning, and staged firmware rollout.',
  }[input.fleetSize]
  return {
    architecture_class: architecture,
    options: selfManaged ? [self, diy] : [cloud, self, diy],
    partner_disclosures: link ? [link] : [],
    notes: [transportNotes[input.connectivity][zh ? 1 : 0], scale, ...capabilityNotes(input, 'wan', locale)],
  }
}

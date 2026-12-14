export type Bus = 'i2c' | 'spi' | 'uart' | 'analog' | 'onewire' | 'gpio' | 'modbus' | 'rs485'
export type Locale = 'en' | 'zh'
export type RegionalPolicy = {
  group: string
  vendor: string
  countries: readonly string[]
  labelEn: string
  labelZh: string
  currency: string
  shipping: number | null
  threshold: number | null
  minimumOrder?: number
  leadMin: number | null
  leadMax: number | null
  source: string
}
export type Board = {
  id: string
  family: string
  isSense: boolean
  hasResetButton: boolean
  hasBootButton: boolean
  fqbn?: string
  sku: string
  name: string
  fullName: string
  wikiUrl: string
  microcontroller: string
  architecture: string
  clockSpeed: string
  flashSize: string
  ramSize: string
  onboardFlash: string
  connectivity: readonly string[]
  builtinSensors: readonly string[]
  features: readonly string[]
  supportedLanguages: readonly string[]
  hasBatteryCharging: boolean
  lowPowerMode?: string
  onboard?: {
    sd_cs: number
    user_led: number
    pdm_clk: number
    pdm_data: number
    spi_note: string
    source: string
    datasheet: string
  }
  pins: {
    i2c: readonly { sda: number; scl: number }[]
    uart: readonly { tx: number; rx: number }[]
    spi: readonly { mosi: number; miso: number; sck: number; cs: number }[]
    analog: readonly number[]
    digital: readonly number[]
    pwm: readonly number[]
  }
  headerPins?: Partial<Record<Bus, readonly string[]>>
}

export type PowerClass = '3.3v_direct' | '3.3v_direct_pullup' | '3.3v_vcc_required_for_3v3_bus' | '5v_rail_3v3_logic'
export type Sensor = {
  id: string
  sku: string
  name: string
  nameZh?: string
  category: string
  wikiUrl: string
  supply: { minV: number; maxV: number; label: string; current?: string; maxMa?: number }
  logic: string
  powerClass: PowerClass
  interfaces: readonly Bus[]
  analogOutput?: { minV: number; maxV: number }
  i2c?: { primary: string; selectable: readonly string[]; fixed: boolean }
  phenomenonTags?: readonly string[]
  keywords?: readonly string[]
  keySpecs?: string
  cautions?: readonly string[]
}
export type Connectivity = 'wifi' | 'ble' | 'cellular' | 'lorawan' | 'lora_p2p' | 'ethernet' | 'thread_matter' | 'zigbee' | 'none'
export type DeploymentMode = 'managed_cloud' | 'self_managed' | 'local_lan_only' | 'offline_standalone' | 'unspecified'
export type Region = 'north_america' | 'eu' | 'uk' | 'apac' | 'china_mainland' | 'other' | 'unspecified'
export type Fleet = 'prototype_1_10' | 'pilot_11_100' | 'production_100_plus'
export type CloudCapability = 'dashboard' | 'alerts' | 'ota' | 'mqtt' | 'local_only' | 'edge_gateway' | 'modbus'
export type CloudProfile = { id: string; name: string; nameZh?: string; docsUrl: string; vendorId?: string; protocols: readonly string[] }
export type CloudInput = {
  connectivity: Connectivity
  deploymentMode: DeploymentMode
  region: Region | 'air_gapped' | 'self_hosted'
  fleetSize: Fleet
  capabilities: readonly CloudCapability[]
}
export type PartnerSurface = 'web_guide' | 'workspace_ui' | 'mcp_public' | 'asset_export' | 'orca_studio'
export type PartnerPolicy = {
  slotSlug: string
  vendorId: string
  allowedSurfaces: readonly PartnerSurface[]
  linkMode: 'gateway_redirect' | 'direct_transparent'
  disclosure: string
  disclosureZh: string
}

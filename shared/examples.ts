export const examples = [
  {
    id: 'solderless-desktop-env-monitor',
    title: {
      zh: '免焊桌面温湿度屏',
      en: 'Solderless Desk Monitor',
    },
    purpose: {
      zh: '做一个放在桌面的温湿度与光照监测器：小屏实时显示温度、湿度和照度，光线低于设定阈值时自动亮灯提醒；USB 供电，本地运行；要求全部模块预焊排针或带防呆接口，无需焊接、插线即可组装。',
      en: 'Display temperature, humidity and light on a desk monitor. Turn on an LED in dim light. Use USB power and plug-in parts with pre-soldered headers.',
    },
    materials: [
      'Name, Qty',
      'XIAO ESP32-S3 (102010634), 1',
      'XIAO Expansion Board 103030356, 1',
      'Grove SHT40, 1',
      'Adafruit TSL2591 1980, 1',
      'Grove to STEMMA QT 4528, 1',
      'Grove Red LED, 1',
      'Grove Cable 110990027, 1',
      'USB-C Cable 106990248, 1',
      'Acrylic Case 110010024, 1',
    ].join('\n'),
    country: 'DE',
    budget: {
      amount: 120,
      currency: 'EUR',
    },
    solderless: true,
  },
  {
    id: 'ref-mmwave-power-esp32s3',
    title: {
      zh: '毫米波人体感应',
      en: 'mmWave Presence Node',
    },
    purpose: {
      zh: '做一个室内人体存在感应与直流功率监测节点：用毫米波雷达识别静止/移动人体，同步采集供电电压、电流和实时功耗，通过 Wi-Fi 本地局域网上报数据。',
      en: 'Detect still and moving people with mmWave radar. Measure voltage, current and power and report over local Wi-Fi.',
    },
    materials:
      'ref,quantity,name,mpn\nU1,1,XIAO esp32s3,113991114\nSensor 1,1,C4001,SEN0610\nSensor 2,1,INA219,SEN0291\nJ_XIAO_L,1,XIAO socket,PPPC071LFBN-RC\nJ_XIAO_R,1,XIAO socket,PPPC071LFBN-RC\nC1,1,100 nF,CC0805KRX7R9BB104\nC2,1,10 uF,GRM21BR61E106KA73L\nJ1,1,Sensor header,PREC004SAAN-RC\nJ2,1,Sensor header,PREC004SAAN-RC',
    country: 'US',
    budget: {
      amount: 85,
      currency: 'USD',
    },
    solderless: false,
  },
  {
    id: 'ref-iaq-hvac-esp32c6',
    title: {
      zh: '室内空气质量盒',
      en: 'Indoor Air Quality Box',
    },
    purpose: {
      zh: '做一个室内空气质量监测盒：持续监测房间温湿度、挥发性气体（TVOC）和空气清新度（eCO₂），用于办公区或客厅通风提醒。',
      en: 'Monitor temperature, humidity, volatile compounds and estimated CO₂ for ventilation reminders.',
    },
    materials:
      'ref,quantity,name,mpn\nU1,1,XIAO esp32c6,113991254\nSensor 1,1,SHT40,SEN0428\nSensor 2,1,ENS160,SEN0514\nJ_XIAO_L,1,XIAO socket,PPPC071LFBN-RC\nJ_XIAO_R,1,XIAO socket,PPPC071LFBN-RC\nC1,1,100 nF,\nC2,1,10 uF,\nJ1,1,Sensor header,\nJ2,1,Sensor header,',
    country: 'CN',
    budget: {
      amount: 300,
      currency: 'CNY',
    },
    solderless: false,
  },
  {
    id: 'ref-outdoor-soil-nrf52840',
    title: {
      zh: '户外土壤传感节点',
      en: 'Outdoor Soil Node',
    },
    purpose: {
      zh: '做一个低功耗户外花盆/农田土壤湿度与光照监测节点：电池供电，通过低功耗蓝牙定期向网关上报湿度、光照与电量。',
      en: 'Report soil moisture, ambient light and battery level over Bluetooth Low Energy.',
    },
    materials:
      'ref,quantity,name,mpn\nU1,1,XIAO nrf52840,102010448\nSensor 1,1,Capacitive soil sensor,SEN0308\nSensor 2,1,VEML7700,SEN0228\nJ_XIAO_L,1,XIAO socket,PPPC071LFBN-RC\nJ_XIAO_R,1,XIAO socket,PPPC071LFBN-RC\nC1,1,100 nF,\nC2,1,10 uF,\nJ1,1,Sensor header,\nJ2,1,Sensor header,\nJ_BATT,1,Battery header,B2B-PH-K-S(LF)(SN)\nJ_XIAO_BAT,1,Battery pads,\nQ1,1,MOSFET,AO3401A\nR3,1,100 kOhm,\nR4,1,1 kOhm,',
    country: 'GB',
    budget: {
      amount: 90,
      currency: 'GBP',
    },
    solderless: false,
  },
]

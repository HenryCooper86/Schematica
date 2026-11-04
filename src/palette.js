export const CATEGORIES = [
  { id: 'compute', name: 'Compute' },
  { id: 'sensors', name: 'Sensors' },
  { id: 'actuators', name: 'Actuators' },
  { id: 'power', name: 'Power' },
  { id: 'connectivity', name: 'Connectivity' },
  { id: 'robotics', name: 'Robotics' },
  { id: 'automotive', name: 'Automotive' },
  { id: 'endpoints', name: 'Endpoints' },
  { id: 'system', name: 'System & Cloud' },
  { id: 'os', name: 'Operating Systems' },
  { id: 'network', name: 'Network' },
  { id: 'security', name: 'Security & Edge' },
  { id: 'facilities', name: 'Facilities' },
  { id: 'people', name: 'People' },
  { id: 'flow', name: 'Process Flow' },
  { id: 'threats', name: 'Threats' },
  { id: 'misc', name: 'Storage / Misc' },
];

export const CATEGORY_COLORS = {
  compute: '#818cf8',
  sensors: '#22d3ee',
  actuators: '#fbbf24',
  power: '#f87171',
  connectivity: '#60a5fa',
  robotics: '#f472b6',
  automotive: '#facc15',
  endpoints: '#2dd4bf',
  system: '#e879f9',
  os: '#c084fc',
  network: '#38bdf8',
  security: '#f43f5e',
  facilities: '#f59e0b',
  people: '#f472b6',
  flow: '#60a5fa',
  threats: '#ef4444',
  misc: '#34d399',
};

// ---- Threat metadata (STIX 2.1 open vocabularies where they exist) ----
export const SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'];
export const SEVERITY_COLORS = { info: '#94a3b8', low: '#34d399', medium: '#fbbf24', high: '#fb923c', critical: '#ef4444' };
// How an object relates to you; any node may carry one, shown as a tag.
export const DISPOSITIONS = {
  friendly: { name: 'Friendly', color: '#34d399' },
  partner: { name: 'Partner', color: '#2dd4bf' },
  neutral: { name: 'Neutral', color: '#94a3b8' },
  unknown: { name: 'Unknown', color: '#64748b' },
  suspicious: { name: 'Suspicious', color: '#fb923c' },
  adversary: { name: 'Adversary', color: '#ef4444' },
  victim: { name: 'Victim', color: '#fbbf24' },
};
// What is happening to an object right now (net_draw's status badges): an
// incident state a host, service or site is in, shown as a tag and a halo.
// Separate from lifecycle status (planned ... deprecated), which is about the
// design, and from disposition, which is about whose side it is on.
export const CONDITIONS = {
  issue: { name: 'Issue', color: '#fbbf24', pulse: false },
  vulnerable: { name: 'Vulnerable', color: '#f97316', pulse: false },
  outage: { name: 'Outage', color: '#94a3b8', pulse: false },
  suspicious: { name: 'Suspicious activity', color: '#fb923c', pulse: true },
  ddos: { name: 'Under DDoS', color: '#f97316', pulse: true },
  exploited: { name: 'Exploited', color: '#f43f5e', pulse: true },
  infected: { name: 'Infected', color: '#ef4444', pulse: true },
  exfil: { name: 'Exfiltrating', color: '#e879f9', pulse: true },
  breach: { name: 'Breached', color: '#ef4444', pulse: true },
  compromised: { name: 'Compromised', color: '#dc2626', pulse: true },
};
const STIX_ACTOR_TYPES = ['activist', 'competitor', 'crime-syndicate', 'criminal', 'hacker', 'insider-accidental',
  'insider-disgruntled', 'nation-state', 'sensationalist', 'spy', 'terrorist', 'unknown'];
const STIX_SOPHISTICATION = ['none', 'minimal', 'intermediate', 'advanced', 'expert', 'innovator', 'strategic'];
const STIX_MOTIVATION = ['accidental', 'coercion', 'dominance', 'ideology', 'notoriety', 'organizational-gain',
  'personal-gain', 'personal-satisfaction', 'revenge', 'unpredictable'];
const STIX_MALWARE_TYPES = ['adware', 'backdoor', 'bot', 'bootkit', 'ddos', 'downloader', 'dropper', 'exploit-kit',
  'keylogger', 'ransomware', 'remote-access-trojan', 'rootkit', 'screen-capture', 'spyware', 'trojan', 'virus',
  'webshell', 'wiper', 'worm', 'unknown'];
const INSIDER_TYPES = ['insider-accidental', 'insider-disgruntled', 'insider-malicious', 'insider-compromised'];
// A schema field: `options` renders a select, otherwise free text with a placeholder.
const f = (id, label, extra = {}) => ({ id, label, ...extra });
const SEVERITY = f('severity', 'Severity', { options: SEVERITIES });
// Network and security devices: a model stays in the part number, these join it.
const NET_FIELDS = [f('ip', 'IP address', { placeholder: 'e.g. 10.0.20.11' }), f('dns', 'DNS name', { placeholder: 'e.g. web01.corp.local' })];
// Hosts (operating systems, servers, appliances) carry a version alongside the
// network metadata: CVE applicability is a version range, not just a name.
const VERSION = f('version', 'Version', { placeholder: 'e.g. 1.2.3' });
const OS_FIELDS = [...NET_FIELDS, VERSION];

// ---- Power budget (see power.js) ----
// Current is free text so a datasheet line survives being pasted as written:
// "250mA", "0.25 A", "3.6uA", "2 Ah". A part that carries these keeps the
// hardware trio (part number, address, rail) as well, which `trio` says.
// `feeds` lists the pins current leaves a supply by; `passes` lists the pins
// of a part that carries a rail straight through without being either end of
// it. Everything else on the power bus draws.
const DRAW_FIELDS = [
  f('ityp', 'Typical current', { placeholder: 'e.g. 80mA' }),
  f('ipeak', 'Peak current', { placeholder: 'e.g. 350mA' }),
];
const LIMIT_FIELD = f('imax', 'Output current limit', { placeholder: 'e.g. 600mA' });
// A consumer: it draws from whichever rail its VCC pin is wired to.
const DRAWS = { trio: true, fields: DRAW_FIELDS };
// A supply: it is the head of a rail and nothing upstream of it is modelled.
const SUPPLIES = { trio: true, fields: [LIMIT_FIELD], feeds: ['out'] };
// A cell also stores charge, which is what a runtime estimate needs.
const STORES = { trio: true, fields: [f('capacity', 'Capacity', { placeholder: 'e.g. 2000mAh' }), LIMIT_FIELD], feeds: ['out'] };
// A regulator sits on two rails at once: it draws on its input and supplies
// its output. Its input draw is the one place a declared figure matters more
// than a derived one, so it can state that too.
const REGULATES = { trio: true, fields: [...DRAW_FIELDS, LIMIT_FIELD], feeds: ['out'] };
// A part in series with a whole rail: it heads no rail of its own, but the one
// number it exists for is a limit on everything flowing through it.
const PROTECTS = (pins) => ({ trio: true, fields: [f('imax', 'Current rating', { placeholder: 'e.g. 2A' })], passes: pins });

const p = (id, name, side, offset, bus) => ({ id, name, side, offset, bus });
const pwr = (side = 'left') => [p('vcc', 'VCC', side, 0.3, 'power'), p('gnd', 'GND', side, 0.7, 'gnd')];
// Peripherals take every pin on the side that faces their controller: a
// controller's bus pins are on its right and a peripheral sits to its right,
// so the peripheral's bus pins are on its left, between its supply pins.
// Wires are anchored to pins, so a pin facing away would loop around the
// card. Two bus pins spread the supply pins to the corners.
const pwrWide = () => [p('vcc', 'VCC', 'left', 0.2, 'power'), p('gnd', 'GND', 'left', 0.8, 'gnd')];
const part = (kind, category, name, icon, ports, extra = {}) => ({ kind, category, name, icon, ports, ...extra });
// Four side ports of one bus, for devices that connect on any side.
const sides = (bus, name) => [
  p('n', name, 'top', 0.5, bus), p('e', name, 'right', 0.5, bus), p('s', name, 'bottom', 0.5, bus), p('w', name, 'left', 0.5, bus),
];
// A net_draw-style type: a 24-box glyph (inner SVG markup) and a per-type
// accent instead of a 16-box path; `extra` carries shape, threat, or defaultLabel.
const nd = (kind, category, name, accent, glyph, ports, extra = {}) => ({ kind, category, name, icon: null, glyph, accent, ports, ...extra });

export const PARTS = {
  // Compute
  mcu: part('mcu', 'compute', 'MCU', 'M4 4h8v8H4z M6 1v3 M10 1v3 M6 12v3 M10 12v3 M1 6h3 M1 10h3 M12 6h3 M12 10h3', [
    ...pwr(),
    p('i2c', 'I2C', 'right', 0.2, 'i2c'), p('spi', 'SPI', 'right', 0.4, 'spi'),
    p('uart', 'UART', 'right', 0.6, 'uart'), p('usb', 'USB', 'right', 0.8, 'usb'),
    p('gpio1', 'GPIO', 'bottom', 0.2, 'gpio'), p('gpio2', 'GPIO', 'bottom', 0.4, 'gpio'),
    p('pwm', 'PWM', 'bottom', 0.6, 'pwm'), p('adc', 'ADC', 'bottom', 0.8, 'adc'),
    p('can', 'CAN', 'top', 0.5, 'can'),
    // The programming and debug pins (SWD/JTAG), for a debug header or probe.
    // A bare pin like the debug header's own SWD, so either end judges nothing.
    p('swd', 'SWD', 'top', 0.2, 'gpio'),
  ], DRAWS),
  sbc: part('sbc', 'compute', 'SoC / SBC', 'M2 3h12v10H2z M4.5 5.5h3v3h-3z M10 5.5h2.5 M10 8h2.5 M4.5 11h7', [
    ...pwr(),
    p('eth', 'ETH', 'right', 0.25, 'eth'), p('usb', 'USB', 'right', 0.5, 'usb'),
    p('uart', 'UART', 'right', 0.75, 'uart'),
    p('gpio1', 'GPIO', 'bottom', 0.2, 'gpio'), p('gpio2', 'GPIO', 'bottom', 0.4, 'gpio'),
    p('i2c', 'I2C', 'bottom', 0.6, 'i2c'), p('spi', 'SPI', 'bottom', 0.8, 'spi'),
  ], DRAWS),
  fpga: part('fpga', 'compute', 'FPGA', 'M3 3h10v10H3z M6.3 3v10 M9.6 3v10 M3 6.3h10 M3 9.6h10', [
    ...pwr(),
    p('spi', 'SPI', 'right', 0.25, 'spi'), p('uart', 'UART', 'right', 0.5, 'uart'),
    p('gpio1', 'IO', 'right', 0.75, 'gpio'),
    p('gpio2', 'IO', 'bottom', 0.33, 'gpio'), p('gpio3', 'IO', 'bottom', 0.66, 'gpio'),
  ], DRAWS),
  dsp: part('dsp', 'compute', 'DSP', 'M3 3h10v10H3z M5 8h1.5l1-2 1.5 4 1-2H11', [
    ...pwr(),
    p('spi', 'SPI', 'right', 0.33, 'spi'), p('i2c', 'I2C', 'right', 0.66, 'i2c'),
    p('adc1', 'ADC', 'bottom', 0.33, 'adc'), p('adc2', 'ADC', 'bottom', 0.66, 'adc'),
  ], DRAWS),
  // Sensors
  temp: part('temp', 'sensors', 'Temp sensor', 'M7 2a1.5 1.5 0 0 1 3 0v7a3 3 0 1 1-3 0z M8.5 6v5',
    [...pwr(), p('i2c', 'I2C', 'left', 0.5, 'i2c')], DRAWS),
  imu: part('imu', 'sensors', 'IMU', 'M8 8m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0 M8 1v3 M8 12v3 M1 8h3 M12 8h3',
    [...pwrWide(), p('i2c', 'I2C', 'left', 0.4, 'i2c'), p('spi', 'SPI', 'left', 0.6, 'spi')], DRAWS),
  gps: part('gps', 'sensors', 'GPS', 'M8 15s-5-4.5-5-8a5 5 0 1 1 10 0c0 3.5-5 8-5 8z M8 7m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0',
    [...pwr(), p('uart', 'UART', 'left', 0.5, 'uart'), p('ant', 'ANT', 'top', 0.5, 'rf')], DRAWS),
  camera: part('camera', 'sensors', 'Camera', 'M2 5h3l1.5-2h3L11 5h3v8H2z M8 9m-2.2 0a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0',
    [...pwrWide(), p('i2c', 'CTRL', 'left', 0.4, 'i2c'), p('spi', 'DATA', 'left', 0.6, 'spi')], DRAWS),
  adcin: part('adcin', 'sensors', 'Analog input', 'M2 11c2-6 4-6 6 0 M8 11h2V8h2V5h2',
    [...pwr(), p('out', 'OUT', 'left', 0.5, 'adc')], DRAWS),
  sensor: part('sensor', 'sensors', 'Sensor', 'M8 8m-1.2 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0 M4.5 4.5a5 5 0 0 0 0 7 M11.5 4.5a5 5 0 0 1 0 7',
    [...pwrWide(), p('i2c', 'I2C', 'left', 0.4, 'i2c'), p('int', 'INT', 'left', 0.6, 'gpio')], DRAWS),
  // Actuators (power on top, control on the left)
  motor: part('motor', 'actuators', 'Motor + driver', 'M2 6h3V4h6v8H5v-2H2z M11 6h3v4h-3 M6.5 6.5v3 M8.5 6.5v3',
    [...pwr('top'), p('pwm', 'PWM', 'left', 0.5, 'pwm')], DRAWS),
  servo: part('servo', 'actuators', 'Servo', 'M2 9h12v4H2z M6 9V5.5a2 2 0 0 1 4 0V9 M8 5.5 11 2.5',
    [...pwr('top'), p('pwm', 'PWM', 'left', 0.5, 'pwm')], DRAWS),
  relay: part('relay', 'actuators', 'Relay', 'M1 8h4 M11 8h4 M5 8l5.5-4',
    [...pwr('top'), p('in', 'IN', 'left', 0.5, 'gpio')], DRAWS),
  led: part('led', 'actuators', 'LED', 'M5 2h6v6a3 3 0 0 1-6 0z M5 8h6 M6.5 11v3 M9.5 11v3',
    [...pwr('top'), p('in', 'IN', 'left', 0.5, 'gpio')], DRAWS),
  display: part('display', 'actuators', 'Display', 'M2 3h12v8H2z M4 5h8v4H4z M5 11v2.5 M7 11v2.5 M9 11v2.5 M11 11v2.5',
    [...pwr('top'), p('i2c', 'I2C', 'left', 0.35, 'i2c'), p('spi', 'SPI', 'left', 0.7, 'spi')], DRAWS),
  buzzer: part('buzzer', 'actuators', 'Buzzer', 'M2 6h3l4-3v10l-4-3H2z M11 5a4 4 0 0 1 0 6 M13 3a7 7 0 0 1 0 10',
    [...pwr('top'), p('in', 'IN', 'left', 0.5, 'pwm')], DRAWS),
  // Power (outputs on the right)
  battery: part('battery', 'power', 'Battery', 'M2 5h10v6H2z M12 7h2v2h-2 M4 7v2 M6.5 7v2',
    [p('out', 'OUT', 'right', 0.35, 'power'), p('gnd', 'GND', 'right', 0.7, 'gnd')], STORES),
  regulator: part('regulator', 'power', 'Regulator', 'M4 4h8v8H4z M1 8h3 M12 8h3 M6 8h1l1-2 1 3 1-1',
    [p('in', 'IN', 'left', 0.5, 'power'), p('out', 'OUT', 'right', 0.35, 'power'), p('gnd', 'GND', 'right', 0.7, 'gnd')], REGULATES),
  // A charger's OUT and BAT pins sit on the cell, so for the budget it carries
  // the battery's rail through rather than heading one of its own.
  charger: part('charger', 'power', 'Charger', 'M3 3h10v10H3z M8.5 5 6.5 8.5h2L7 11l3-4H8z',
    [p('in', 'USB IN', 'left', 0.5, 'usb'), p('out', 'OUT', 'right', 0.35, 'power'), p('gnd', 'GND', 'right', 0.7, 'gnd'), p('bat', 'BAT', 'bottom', 0.5, 'power')], { passes: ['out', 'bat'] }),
  solar: part('solar', 'power', 'Solar panel', 'M2 4h12l-2 8H4z M5.5 4l-1 8 M10.5 4l1 8 M2.7 8h10.6',
    [p('out', 'OUT', 'right', 0.5, 'power')], SUPPLIES),
  // Net symbols: a rail label and a ground symbol stand for a whole net, so
  // every part can be wired to a symbol beside it instead of a long wire
  // across the board to the supply. Rail labels with the same name are one
  // rail in the power budget (power.js); `net` marks them as neither supply
  // nor load, and they are drawings, not bill-of-materials lines.
  railsym: part('railsym', 'power', 'Rail label', 'M3 4h10 M8 4v10 M5.5 1.5h5',
    [p('net', 'NET', 'bottom', 0.5, 'power')], { net: true, defaultLabel: '3V3' }),
  gndsym: part('gndsym', 'power', 'Ground symbol', 'M8 2v6 M3 8h10 M5 10.5h6 M7 13h2',
    [p('net', 'GND', 'top', 0.5, 'gnd')], { net: true, defaultLabel: 'GND' }),
  jack: part('jack', 'power', 'Power jack', 'M2 5h8v6H2z M10 6h4 M10 10h4 M4 5V3',
    [p('out', 'OUT', 'right', 0.35, 'power'), p('gnd', 'GND', 'right', 0.7, 'gnd')], SUPPLIES),
  // Connectivity
  wifi: part('wifi', 'connectivity', 'WiFi / BLE', 'M1.5 6a9 9 0 0 1 13 0 M4 8.8a5.5 5.5 0 0 1 8 0 M6.5 11.5a2.5 2.5 0 0 1 3 0 M8 14h.01',
    [...pwrWide(), p('uart', 'UART', 'left', 0.4, 'uart'), p('spi', 'SPI', 'left', 0.6, 'spi'), p('ant', 'ANT', 'top', 0.5, 'rf')], DRAWS),
  lora: part('lora', 'connectivity', 'LoRa', 'M8 8m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M5 5a4.5 4.5 0 0 0 0 6 M11 5a4.5 4.5 0 0 1 0 6 M3 3a8 8 0 0 0 0 10 M13 3a8 8 0 0 1 0 10',
    [...pwr(), p('spi', 'SPI', 'left', 0.5, 'spi'), p('ant', 'ANT', 'top', 0.5, 'rf')], DRAWS),
  cellular: part('cellular', 'connectivity', 'Cellular', 'M2 13v-3 M5.5 13V7 M9 13V4 M12.5 13V1.5',
    [...pwr(), p('uart', 'UART', 'left', 0.5, 'uart'), p('ant', 'ANT', 'top', 0.5, 'rf')], DRAWS),
  ethphy: part('ethphy', 'connectivity', 'Ethernet PHY', 'M3 3h10v7H3z M5 10v3 M11 10v3 M5.5 5.5v2 M8 5.5v2 M10.5 5.5v2',
    [...pwr(), p('eth', 'ETH', 'right', 0.5, 'eth'), p('mii', 'MII', 'bottom', 0.5, 'gpio')], DRAWS),
  // VBUS is a supply pin, not a consumption one: a USB socket is the commonest
  // 5V source on a hobby board, so it heads a rail like any other supply. It
  // is deliberately not named "vcc" - the checks require a vcc pin to be
  // wired, and a board that only uses the data pins is not wrong.
  usbport: part('usbport', 'connectivity', 'USB port', 'M8 2v12 M8 11 4.5 9V6.5 M8 9l3.5-2V4.5 M8 2 6.5 4h3z',
    [p('vbus', 'VBUS', 'right', 0.2, 'power'), p('usb', 'USB', 'right', 0.6, 'usb')],
    { trio: true, fields: [LIMIT_FIELD], feeds: ['vbus'] }),
  cantrx: part('cantrx', 'connectivity', 'CAN transceiver', 'M1 8h14 M4 8V5h3v3 M9 8v3h3V8',
    [...pwr('top'), p('mcu', 'TX/RX', 'left', 0.5, 'can'), p('bus', 'BUS', 'right', 0.5, 'can')], DRAWS),
  // Two supplies, one per logic level: VCCA for the A side, VCCB for the B
  // side. The data pins are bare pins, so an I2C, UART or GPIO line can pass
  // through without a bus mismatch.
  levelshift: part('levelshift', 'connectivity', 'Level shifter', 'M5 13V3 M2.5 5.5 5 3l2.5 2.5 M11 3v10 M8.5 10.5 11 13l2.5-2.5',
    [p('vcc', 'VCCA', 'top', 0.3, 'power'), p('vccb', 'VCCB', 'top', 0.7, 'power'), p('gnd', 'GND', 'bottom', 0.5, 'gnd'),
      p('a', 'A', 'left', 0.5, 'gpio'), p('b', 'B', 'right', 0.5, 'gpio')], DRAWS),
  usbuart: part('usbuart', 'connectivity', 'USB-UART bridge', 'M2 5h12v6H2z M4.5 8h2 M9.5 8h2 M5 3v2 M11 11v2',
    [...pwr('top'), p('usb', 'USB', 'left', 0.5, 'usb'), p('uart', 'UART', 'right', 0.5, 'uart')], DRAWS),
  antenna: part('antenna', 'connectivity', 'RF antenna', 'M8 15V6 M3 2a7 7 0 0 1 10 0 M5.3 4.2a4 4 0 0 1 5.4 0 M8 6m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
    [p('feed', 'FEED', 'bottom', 0.5, 'rf')]),
  // Robotics
  stepper: part('stepper', 'robotics', 'Stepper + driver', 'M8 8m-5.5 0a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0 M8 8m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0 M8 2.5v2 M8 11.5v2 M2.5 8h2 M11.5 8h2 M4.1 4.1l1.4 1.4 M10.5 10.5l1.4 1.4 M11.9 4.1l-1.4 1.4 M5.5 10.5l-1.4 1.4',
    [...pwr('top'), p('step', 'STEP', 'left', 0.35, 'gpio'), p('dir', 'DIR', 'left', 0.7, 'gpio')], DRAWS),
  encoder: part('encoder', 'robotics', 'Encoder', 'M8 8m-5.5 0a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0 M8 2.5v2.5 M8 11v2.5 M2.5 8h2.5 M11 8h2.5 M8 8m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
    [...pwrWide(), p('a', 'A', 'left', 0.4, 'gpio'), p('b', 'B', 'left', 0.6, 'gpio')], DRAWS),
  lidar: part('lidar', 'robotics', 'LiDAR', 'M8 8m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M8 8 14 4 M10 2.5a6 6 0 0 1 3.5 3 M8 8 2 12 M4.5 13.5a6 6 0 0 1-2.4-3.7',
    [...pwr(), p('uart', 'UART', 'left', 0.5, 'uart')], DRAWS),
  ultrasonic: part('ultrasonic', 'robotics', 'Ultrasonic', 'M5 8m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M11 8m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M2 3h12v10H2z',
    [...pwrWide(), p('trig', 'TRIG', 'left', 0.4, 'gpio'), p('echo', 'ECHO', 'left', 0.6, 'gpio')], DRAWS),
  tof: part('tof', 'robotics', 'ToF sensor', 'M3 5h4v6H3z M7 8h6 M10.5 5.5 13 8l-2.5 2.5',
    [...pwr(), p('i2c', 'I2C', 'left', 0.5, 'i2c')], DRAWS),
  limitswitch: part('limitswitch', 'robotics', 'Limit switch', 'M2 11h12 M4 11 10 5 M10.5 4.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M4 11m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
    [p('out', 'OUT', 'right', 0.5, 'gpio')]),
  // Robot compute and perception (vendor kits such as D-Robotics RDK boards
  // are presets on these generic parts; see presets.js).
  rdksoftware: part('rdksoftware', 'robotics', 'RDK software stage', 'M2 3h12v10H2z M5 6l-2 2 2 2 M11 6l2 2-2 2', [p('in', 'IN', 'left', 0.5, 'flow'), p('out', 'OUT', 'right', 0.5, 'flow')], { fields: [f('package', 'Package', { placeholder: 'e.g. hobot_dnn' }), f('runtime', 'Runtime (optional)', { placeholder: 'Not selected' }), f('target', 'Target RDK board')] }),
  aisbc: part('aisbc', 'robotics', 'AI SBC / robot kit', 'M2 3h12v10H2z M5.5 6h5v4h-5z M1 6h1 M1 10h1 M14 6h1 M14 10h1 M4 3V1.5 M8 3V1.5 M12 3V1.5', [
    ...pwr(),
    p('eth', 'ETH', 'right', 0.2, 'eth'), p('usb', 'USB', 'right', 0.4, 'usb'),
    p('uart', 'UART', 'right', 0.6, 'uart'), p('canfd', 'CAN FD', 'right', 0.8, 'canfd'),
    p('csi1', 'CSI1', 'bottom', 0.2, 'mipi'), p('csi2', 'CSI2', 'bottom', 0.4, 'mipi'),
    p('i2c', 'I2C', 'bottom', 0.6, 'i2c'), p('gpio', 'GPIO', 'bottom', 0.8, 'gpio'),
    p('spi', 'SPI', 'top', 0.35, 'spi'), p('uart2', 'UART2', 'top', 0.7, 'uart'),
  ], DRAWS),
  // Powered over the ribbon / cable, so no supply pins.
  mipicam: part('mipicam', 'robotics', 'MIPI camera', 'M2 5h3l1.5-2h3L11 5h3v7H2z M8 8.5m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M6 12v2.5 M10 12v2.5',
    [p('csi', 'CSI', 'left', 0.35, 'mipi'), p('i2c', 'CTRL', 'left', 0.7, 'i2c')]),
  depthcam: part('depthcam', 'robotics', 'Depth camera', 'M1.5 4h13v8h-13z M5 8m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0 M11 8m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0 M8 6v4',
    [p('usb', 'USB', 'left', 0.35, 'usb'), p('csi', 'CSI', 'left', 0.7, 'mipi')]),
  servobus: part('servobus', 'robotics', 'Serial servo', 'M2 6h8v5H2z M6 6V4a1.5 1.5 0 0 1 3 0v2 M10 8.5h4 M12 7v3',
    [...pwr('top'), p('bus', 'BUS', 'left', 0.5, 'rs485')], DRAWS),
  motorctl: part('motorctl', 'robotics', 'Motor controller', 'M2 4h9v8H2z M4 6.5h5 M4 9.5h3 M11 6h3 M11 10h3 M6.5 12v2',
    [...pwr(), p('canfd', 'CAN FD', 'top', 0.5, 'canfd'),
      p('m1', 'M1', 'right', 0.35, 'pwm'), p('m2', 'M2', 'right', 0.7, 'pwm'), p('enc', 'ENC', 'bottom', 0.5, 'gpio')], DRAWS),
  // Automotive
  vbat: part('vbat', 'automotive', 'Vehicle battery', 'M2 5h12v8H2z M4 5V3.5h2.5V5 M9.5 5V3.5H12V5 M4 8.5h3 M5.5 7v3 M9 8.5h3',
    [p('out', 'OUT', 'right', 0.35, 'power'), p('gnd', 'GND', 'right', 0.7, 'gnd')], STORES),
  fusebox: part('fusebox', 'automotive', 'Fuse box', 'M2 3h12v10H2z M5.5 3v10 M9 3v10 M3.2 5.5h1 M6.7 5.5h1 M10.2 5.5h1 M3.2 8.5h1 M6.7 8.5h1 M10.2 8.5h1',
    [p('in', 'IN', 'left', 0.5, 'power'),
      p('out1', 'OUT1', 'right', 0.25, 'power'), p('out2', 'OUT2', 'right', 0.5, 'power'), p('out3', 'OUT3', 'right', 0.75, 'power')], PROTECTS(['in', 'out1', 'out2', 'out3'])),
  obd: part('obd', 'automotive', 'OBD-II port', 'M2.5 5h11l-1.5 6h-8z M5 7h.01 M7 7h.01 M9 7h.01 M11 7h.01 M6 9h.01 M8 9h.01 M10 9h.01',
    [p('can', 'CAN', 'right', 0.5, 'can')]),
  lin: part('lin', 'automotive', 'LIN transceiver', 'M1 8h5 M10 8h5 M6 5h4v6H6z',
    [...pwr('top'), p('mcu', 'UART', 'left', 0.5, 'uart'), p('bus', 'LIN', 'right', 0.5, 'gpio')], DRAWS),
  // The bridge switches its supply onto the motor: OUT heads the motor's
  // rail and the motor current is drawn through VCC, like a regulator's.
  hbridge: part('hbridge', 'automotive', 'H-bridge', 'M4 3v10 M12 3v10 M4 8h8 M2 5h2 M2 11h2 M12 5h2 M12 11h2',
    [...pwr('top'), p('in1', 'IN1', 'left', 0.35, 'pwm'), p('in2', 'IN2', 'left', 0.7, 'pwm'), p('out', 'OUT', 'right', 0.5, 'power')], REGULATES),
  wheelspeed: part('wheelspeed', 'automotive', 'Wheel speed', 'M6 8m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M6 8m-1.2 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0 M11 8h1l1-2 1 4 1-2',
    [...pwr(), p('out', 'OUT', 'right', 0.5, 'adc')], DRAWS),
  // ADAS / vehicle compute and networks (Horizon Journey SoCs and Mono /
  // SuperDrive stacks are presets on these; see presets.js).
  autosoc: part('autosoc', 'automotive', 'Automotive SoC', 'M3 3h10v10H3z M5.5 5.5h5v5h-5z M8 1v2 M8 13v2 M1 8h2 M13 8h2 M3.5 3.5l-2-2 M12.5 3.5l2-2 M3.5 12.5l-2 2 M12.5 12.5l2 2', [
    ...pwr(),
    p('cam1', 'CAM1', 'top', 0.3, 'gmsl'), p('cam2', 'CAM2', 'top', 0.7, 'gmsl'),
    p('canfd', 'CAN FD', 'right', 0.25, 'canfd'), p('t1', 'T1', 'right', 0.5, 't1'), p('eth', 'ETH', 'right', 0.75, 'eth'),
    p('csi', 'CSI', 'bottom', 0.33, 'mipi'), p('uart', 'UART', 'bottom', 0.66, 'uart'),
  ], DRAWS),
  adas: part('adas', 'automotive', 'ADAS controller', 'M2 10.5h12v2H2z M3.5 10.5 5 7h6l1.5 3.5 M5 12.5v1 M11 12.5v1 M8 2.5v2 M5.5 3.5 6.5 5 M10.5 3.5 9.5 5', [
    ...pwr(),
    p('cam1', 'CAM1', 'top', 0.2, 'gmsl'), p('cam2', 'CAM2', 'top', 0.4, 'gmsl'),
    p('cam3', 'CAM3', 'top', 0.6, 'gmsl'), p('cam4', 'CAM4', 'top', 0.8, 'gmsl'),
    p('canfd', 'CAN FD', 'right', 0.25, 'canfd'), p('canfd2', 'CAN FD2', 'right', 0.5, 'canfd'), p('t1', 'T1', 'right', 0.75, 't1'),
    p('usb', 'USB', 'bottom', 0.5, 'usb'),
  ], DRAWS),
  // Camera modules take power over the coax link, so no supply pins.
  frontcam: part('frontcam', 'automotive', 'Front camera', 'M3 5.5h10v6H3z M8 8.5m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0 M6 5.5V4h4v1.5 M13 8.5h2',
    [p('out', 'VIDEO', 'right', 0.35, 'gmsl'), p('i2c', 'CTRL', 'right', 0.7, 'i2c')]),
  radar: part('radar', 'automotive', 'mmWave radar', 'M8 13V8 M8 8m-1.2 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0 M4.5 5.5a5 5 0 0 1 7 0 M2.5 3.5a8 8 0 0 1 11 0 M5 13h6',
    [...pwr(), p('canfd', 'CAN FD', 'right', 0.35, 'canfd'), p('t1', 'T1', 'right', 0.7, 't1')], DRAWS),
  t1switch: part('t1switch', 'automotive', 'T1 Ethernet switch', 'M2 5h12v6H2z M4 8h2 M7 8h2 M10 8h2 M4 11v2.5 M8 11v2.5 M12 11v2.5',
    [...pwr(), p('p1', 'P1', 'right', 0.25, 't1'), p('p2', 'P2', 'right', 0.5, 't1'), p('p3', 'P3', 'right', 0.75, 't1'),
      p('eth', 'ETH', 'bottom', 0.5, 'eth')], DRAWS),
  vgateway: part('vgateway', 'automotive', 'Vehicle gateway', 'M2 6h12v4H2z M4 8h.01 M6 8h.01 M1 3.5 3 6 M15 3.5 13 6 M1 12.5 3 10 M15 12.5 13 10 M8 2v4 M8 10v4',
    [...pwr(), p('canfd1', 'CAN FD1', 'right', 0.2, 'canfd'), p('canfd2', 'CAN FD2', 'right', 0.4, 'canfd'),
      p('can', 'CAN', 'right', 0.6, 'can'), p('t1', 'T1', 'right', 0.8, 't1'), p('obd', 'OBD', 'bottom', 0.5, 'can')], DRAWS),
  // System & Cloud
  // The hosts share the 24-box glyph style of the rest of the category so
  // the palette reads at one line weight (cloud, server, database and pc-case
  // are Lucide; the gateway and app are drawn here).
  cloud: nd('cloud', 'system', 'Cloud / MQTT', '#38bdf8', '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    [p('net', 'NET', 'left', 0.5, 'eth'), p('rf', 'RF', 'bottom', 0.5, 'rf')], { fields: NET_FIELDS }),
  server: nd('server', 'system', 'Server', '#818cf8', '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
    [p('net', 'NET', 'left', 0.5, 'eth'), p('db', 'DB', 'right', 0.5, 'eth')], { fields: NET_FIELDS }),
  database: nd('database', 'system', 'Database', '#f59e0b', '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
    [p('net', 'NET', 'left', 0.5, 'eth')], { fields: NET_FIELDS }),
  gateway: nd('gateway', 'system', 'Edge gateway', '#2dd4bf', '<rect x="2.5" y="13" width="19" height="7" rx="1.5"/><path d="M6.5 16.5h.01M10 16.5h.01"/><path d="M12 13V5"/><path d="m8.5 8.5 3.5-3.5 3.5 3.5"/>',
    [p('lan', 'LAN', 'left', 0.5, 'eth'), p('wan', 'WAN', 'right', 0.5, 'eth'), p('rf', 'RF', 'top', 0.5, 'rf')], { fields: NET_FIELDS }),
  mobile: nd('mobile', 'system', 'Mobile app', '#f472b6', '<rect x="6" y="2.5" width="12" height="19" rx="2"/><rect x="8.5" y="7" width="3" height="3" rx=".6"/><rect x="12.5" y="7" width="3" height="3" rx=".6"/><rect x="8.5" y="11" width="3" height="3" rx=".6"/><rect x="12.5" y="11" width="3" height="3" rx=".6"/><path d="M11 18h2"/>',
    [p('ble', 'BLE', 'left', 0.5, 'rf'), p('net', 'NET', 'bottom', 0.5, 'eth')], { fields: [f('platform', 'Platform', { options: ['iOS', 'Android', 'web', 'desktop'] }), VERSION] }),
  hostpc: nd('hostpc', 'system', 'Host PC', '#60a5fa', '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M15 14h.01"/><path d="M9 6h6"/><path d="M9 10h6"/>',
    [p('usb', 'USB', 'left', 0.5, 'usb'), p('eth', 'ETH', 'bottom', 0.5, 'eth')], { fields: NET_FIELDS }),
  // ---- Network, Security & Edge, Process Flow, and Threats ----
  // Modelled on net_draw's types: 24-box glyphs, per-type accents, real
  // flowchart shapes, and the dashed red border on threats. Devices link over
  // Ethernet, flow shapes over the untyped "flow" bus, threats over "link".
  // The device and threat glyphs are Lucide icons (ISC, see
  // THIRD_PARTY_NOTICES.md; markup from lucide-static 1.41.0); the flow glyphs
  // are the standard flowchart symbols drawn here.
  // Network
  internet: nd('internet', 'network', 'Internet', '#38bdf8', '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  accesspoint: nd('accesspoint', 'network', 'Access point', '#c084fc', '<path d="M5 4h14"/><path d="M7 4a5 5 0 0 0 10 0"/><path d="M8.5 13.5a5 5 0 0 0 7 0"/><path d="M5.5 16.5a9.5 9.5 0 0 0 13 0"/>',
    [p('rf', 'WLAN', 'top', 0.5, 'rf'), p('e', 'ETH', 'right', 0.5, 'eth'), p('s', 'ETH', 'bottom', 0.5, 'eth'), p('w', 'ETH', 'left', 0.5, 'eth')], { fields: NET_FIELDS }),
  router: nd('router', 'network', 'Router', '#a78bfa', '<rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6.01 18H6"/><path d="M10.01 18H10"/><path d="M15 10v4"/><path d="M17.84 7.17a4 4 0 0 0-5.66 0"/><path d="M20.66 4.34a8 8 0 0 0-11.31 0"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  switch: nd('switch', 'network', 'Switch', '#60a5fa', '<rect width="20" height="12" x="2" y="6" rx="2"/><path d="M12 12h.01"/><path d="M17 12h.01"/><path d="M7 12h.01"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  asn: nd('asn', 'network', 'ASN', '#818cf8', '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><text x="12" y="15" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" stroke="none">AS</text>',
    sides('eth', 'ETH'), { fields: [f('asn', 'AS number', { placeholder: 'e.g. AS64500' }), f('prefix', 'Prefix', { placeholder: 'e.g. 203.0.113.0/24' })] }),
  ipaddress: nd('ipaddress', 'network', 'IP Address', '#67e8f9', '<rect width="20" height="12" x="2" y="6" rx="2"/><text x="12" y="15" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" stroke="none">IP</text>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  // Security & Edge
  firewall: nd('firewall', 'security', 'Firewall', '#f87171', '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 9v6"/><path d="M16 15v6"/><path d="M16 3v6"/><path d="M3 15h18"/><path d="M3 9h18"/><path d="M8 15v6"/><path d="M8 3v6"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  waf: nd('waf', 'security', 'WAF', '#f43f5e', '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  proxy: nd('proxy', 'security', 'Proxy Server', '#e879f9', '<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  cdn: nd('cdn', 'security', 'CDN', '#38bdf8', '<path d="m10.586 5.414-5.172 5.172"/><path d="m18.586 13.414-5.172 5.172"/><path d="M6 12h12"/><circle cx="12" cy="20" r="2"/><circle cx="12" cy="4" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="4" cy="12" r="2"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  loadbalancer: nd('loadbalancer', 'security', 'Load Balancer', '#2dd4bf', '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  apigateway: nd('apigateway', 'security', 'API Gateway', '#22d3ee', '<path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2"/><path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06"/><path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  // Process Flow (shapes; the label sits inside, no badge or meta lines)
  startend: nd('startend', 'flow', 'Start / End', '#34d399', '<rect x="2.5" y="8.5" width="19" height="7" rx="3.5"/>',
    sides('flow', 'FLOW'), { shape: 'terminator', defaultLabel: 'Start' }),
  process: nd('process', 'flow', 'Process', '#60a5fa', '<rect x="3" y="7" width="18" height="10" rx="1"/>',
    sides('flow', 'FLOW'), { shape: 'process' }),
  decision: nd('decision', 'flow', 'Decision', '#fbbf24', '<path d="M12 4l8 8-8 8-8-8z"/>',
    sides('flow', 'FLOW'), { shape: 'decision', defaultLabel: 'Decision?' }),
  dataio: nd('dataio', 'flow', 'Data / I-O', '#22d3ee', '<path d="M8 7h13l-5 10H3z"/>',
    sides('flow', 'FLOW'), { shape: 'data' }),
  document: nd('document', 'flow', 'Document', '#94a3b8', '<path d="M4 5h16v10c-2 2.5-4 2.5-6 1s-4-1.5-6 0-3 1.5-4 .5z"/>',
    sides('flow', 'FLOW'), { shape: 'document' }),
  predefined: nd('predefined', 'flow', 'Subprocess', '#818cf8', '<rect x="3" y="7" width="18" height="10" rx="1"/><path d="M7 7v10M17 7v10"/>',
    sides('flow', 'FLOW'), { shape: 'predefined' }),
  preparation: nd('preparation', 'flow', 'Preparation', '#a78bfa', '<path d="M6.5 6.5h11l3.5 5.5-3.5 5.5h-11L3 12z"/>',
    sides('flow', 'FLOW'), { shape: 'prep' }),
  manualinput: nd('manualinput', 'flow', 'Manual Input', '#f472b6', '<path d="M3 10l18-4v11H3z"/>',
    sides('flow', 'FLOW'), { shape: 'manual' }),
  delay: nd('delay', 'flow', 'Delay', '#fb923c', '<path d="M3 7h11a5 5 0 0 1 0 10H3z"/>',
    sides('flow', 'FLOW'), { shape: 'delay' }),
  connector: nd('connector', 'flow', 'Connector', '#64748b', '<circle cx="12" cy="12" r="7"/>',
    sides('flow', 'FLOW'), { shape: 'connector', defaultLabel: 'A' }),
  storage: nd('storage', 'flow', 'Storage', '#2dd4bf', '<path d="M3 7.5v9c0 1.4 4 2.5 9 2.5s9-1.1 9-2.5v-9"/><ellipse cx="12" cy="7.5" rx="9" ry="2.5"/>',
    sides('flow', 'FLOW'), { shape: 'storage' }),
  // Threats
  threatactor: nd('threatactor', 'threats', 'Threat Actor', '#ef4444', '<path d="m12.5 17-.5-1-.5 1h1z"/><path d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="12" r="1"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('type', 'Type (STIX)', { options: STIX_ACTOR_TYPES }), f('sophistication', 'Sophistication (STIX)', { options: STIX_SOPHISTICATION }), f('motivation', 'Motivation (STIX)', { options: STIX_MOTIVATION }), f('org', 'Attribution', { placeholder: 'e.g. group / country' }), f('origin', 'Origin', { placeholder: 'e.g. 203.0.113.7' }), SEVERITY] }),
  insider: nd('insider', 'threats', 'Insider Threat', '#f97316', '<path d="m16.5 16.5 5 5"/><path d="M2 21a8 8 0 0 1 11.531-7.18"/><path d="m21.5 16.5-5 5"/><circle cx="10" cy="8" r="5"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('type', 'Type (STIX)', { options: INSIDER_TYPES }), f('motivation', 'Motivation (STIX)', { options: STIX_MOTIVATION }), f('owner', 'Account used', { placeholder: 'e.g. svc-build' }), SEVERITY] }),
  malware: nd('malware', 'threats', 'Malware', '#fb7185', '<path d="M12 20v-9"/><path d="M14 7a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4z"/><path d="M14.12 3.88 16 2"/><path d="M21 21a4 4 0 0 0-3.81-4"/><path d="M21 5a4 4 0 0 1-3.55 3.97"/><path d="M22 13h-4"/><path d="M3 21a4 4 0 0 1 3.81-4"/><path d="M3 5a4 4 0 0 0 3.55 3.97"/><path d="M6 13H2"/><path d="m8 2 1.88 1.88"/><path d="M9 7.13V6a3 3 0 1 1 6 0v1.13"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('family', 'Family / variant', { placeholder: 'e.g. LockBit 3.0' }), f('type', 'Type (STIX)', { options: STIX_MALWARE_TYPES }), SEVERITY] }),
  ransomware: nd('ransomware', 'threats', 'Ransomware', '#f43f5e', '<path d="M4 9.8V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2h-3"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M9 17v-2a2 2 0 0 0-4 0v2"/><rect width="8" height="5" x="3" y="17" rx="1"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('family', 'Family / variant', { placeholder: 'e.g. LockBit 3.0' }), SEVERITY] }),
  botnet: nd('botnet', 'threats', 'Botnet', '#a855f7', '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('family', 'Family / variant', { placeholder: 'e.g. Mirai' }), f('size', 'Size', { placeholder: 'e.g. 40k bots' }), SEVERITY] }),
  phishing: nd('phishing', 'threats', 'Phishing', '#eab308', '<path d="M6.5 12c.94-3.46 4.94-6 8.5-6 3.56 0 6.06 2.54 7 6-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6Z"/><path d="M18 12v.5"/><path d="M16 17.93a9.77 9.77 0 0 1 0-11.86"/><path d="M7 10.67C7 8 5.58 5.97 2.73 5.5c-1 1.5-1 5 .23 6.5-1.24 1.5-1.24 5-.23 6.5C5.58 18.03 7 16 7 13.33"/><path d="M10.46 7.26C10.2 5.88 9.17 4.24 8 3h5.8a2 2 0 0 1 1.98 1.67l.23 1.4"/><path d="m16.01 17.93-.23 1.4A2 2 0 0 1 13.8 21H9.5a5.96 5.96 0 0 0 1.49-3.98"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('campaign', 'Campaign', { placeholder: 'e.g. Q3 invoice lure' }), f('email', 'Sender / lure address', { placeholder: 'e.g. billing@example.net' }), SEVERITY] }),
  c2: nd('c2', 'threats', 'C2 Server', '#f87171', '<path d="M4.9 16.1C1 12.2 1 5.8 4.9 1.9"/><path d="M7.8 4.7a6.14 6.14 0 0 0-.8 7.5"/><circle cx="12" cy="9" r="2"/><path d="M16.2 4.8c2 2 2.26 5.11.8 7.47"/><path d="M19.1 1.9a9.96 9.96 0 0 1 0 14.1"/><path d="M9.5 18h5"/><path d="m8 22 4-11 4 11"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('ip', 'IP address', { placeholder: 'e.g. 198.51.100.7' }), f('dns', 'DNS name', { placeholder: 'e.g. cdn-update.example.net' }), SEVERITY] }),
  // More threats and weaknesses: 24-box glyphs drawn here, so the category
  // keeps one line weight (Misconfiguration is Lucide's sliders-horizontal).
  vulnerability: nd('vulnerability', 'threats', 'Vulnerability', '#f97316', '<path d="M12 2.5 19.5 5.5v6c0 5-3.5 8.3-7.5 9.5-4-1.2-7.5-4.5-7.5-9.5v-6z"/><path d="M12 7.5v4.5"/><path d="M12 15.5h.01"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('cve', 'CVE / reference', { placeholder: 'e.g. CVE-2025-1234' }), f('cvss', 'CVSS score', { placeholder: 'e.g. 8.1' }), f('affected', 'Affected component', { placeholder: 'e.g. bootloader' }), SEVERITY] }),
  misconfig: nd('misconfig', 'threats', 'Misconfiguration', '#fbbf24', '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('control', 'Control / CWE', { placeholder: 'e.g. CWE-284, open debug port' }), f('affected', 'Affected component'), SEVERITY] }),
  exploit: nd('exploit', 'threats', 'Exploit', '#f43f5e', '<path d="M13.5 2.5 5.5 13.5h6l-1.5 8 8-11h-6z"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('cve', 'CVE / reference', { placeholder: 'e.g. CVE-2025-1234' }), f('technique', 'ATT&CK technique', { placeholder: 'e.g. T1190' }), SEVERITY] }),
  supplychain: nd('supplychain', 'threats', 'Supply-chain compromise', '#e879f9', '<rect x="3" y="13" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="3.5" width="7.5" height="7.5" rx="1"/><path d="M10.5 16.75h3"/><path d="M17.25 11v3"/><path d="M6.75 13V9.5h6.75"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('vector', 'Vector', { options: ['dependency', 'build system', 'firmware image', 'vendor access', 'hardware implant'] }), f('affected', 'Affected component'), SEVERITY] }),
  ddos: nd('ddos', 'threats', 'DDoS flood', '#f97316', '<circle cx="12" cy="12" r="2.25"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><path d="m5.3 5.3 2.8 2.8M18.7 5.3l-2.8 2.8M5.3 18.7l2.8-2.8M18.7 18.7l-2.8-2.8"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('volume', 'Volume', { placeholder: 'e.g. 40 Gbps' }), f('vector', 'Vector', { options: ['volumetric', 'protocol', 'application', 'amplification'] }), SEVERITY] }),
  mitm: nd('mitm', 'threats', 'On-path attacker', '#ef4444', '<path d="M2.5 12h5.75M15.75 12h5.75"/><circle cx="12" cy="12" r="3.75"/><path d="M12 8.25V4.5M9.75 4.5h4.5"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('position', 'Position', { options: ['LAN', 'Wi-Fi', 'cellular', 'CAN bus', 'GNSS', 'OTA path'] }), SEVERITY] }),
  spoofing: nd('spoofing', 'threats', 'Sensor spoofing', '#fb923c', '<path d="M3 15a9 9 0 0 1 18 0"/><path d="M6.75 15a5.25 5.25 0 0 1 10.5 0"/><path d="M12 15h.01"/><path d="M4.5 19.5 19.5 4.5"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('target', 'Spoofed input', { options: ['GNSS', 'camera', 'radar', 'lidar', 'CAN', 'RF key', 'ultrasonic'] }), SEVERITY] }),
  credential: nd('credential', 'threats', 'Stolen credentials', '#eab308', '<circle cx="14.25" cy="9.75" r="4.5"/><path d="M11.25 12.75 3 21"/><path d="m6 18 2.25 2.25"/><path d="M8.25 15.75 10.5 18"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('type', 'Credential', { options: ['password', 'API key', 'signing key', 'certificate', 'session token', 'SIM / eSIM'] }), SEVERITY] }),
  dataleak: nd('dataleak', 'threats', 'Data exfiltration', '#e879f9', '<path d="M4.5 13.5v6h15v-6"/><path d="M12 15V3.75"/><path d="M8.25 7.5 12 3.75l3.75 3.75"/>',
    sides('link', 'LINK'), { threat: true, figure: 'outcome', fields: [f('channel', 'Channel', { options: ['HTTPS', 'DNS', 'cellular', 'USB', 'removable media', 'Bluetooth'] }), f('data', 'Data at risk', { placeholder: 'e.g. telemetry, keys' }), SEVERITY] }),
  physical: nd('physical', 'threats', 'Physical tampering', '#f87171', '<path d="M15.75 3.75 20.25 8.25 9 19.5 4.5 21 6 16.5z"/><path d="m13.5 6 4.5 4.5"/>',
    sides('link', 'LINK'), { threat: true, fields: [f('access', 'Access point', { options: ['debug port', 'OBD-II', 'ECU housing', 'harness', 'key fob', 'charging port'] }), SEVERITY] }),
  // ---- Security figures ----
  // Original illustrated vocabulary for security composition scenes:
  // request/payload/dump capsules, target-side memory/secrets/limit tiles,
  // application windows, and crash/execution outcomes. The adversary itself
  // is the Threat Actor above. Each carries `figure` — the fixed catalogue
  // presentation (capsule | tile | outcome) geometry.js and render.js share — and
  // the four logical link ports, so they compose with every other security
  // asset. The application windows are original window/code/module imagery
  // standing for the named platform, never vendor logos.
  httprequest: nd('httprequest', 'flow', 'HTTP request', '#38bdf8',
    '<rect x="2" y="8" width="20" height="8" rx="4"/>'
      + '<path d="M5.5 12h8"/><path d="M10.8 9.8 13 12l-2.2 2.2"/>',
    sides('link', 'LINK'), { figure: 'capsule', defaultLabel: 'HTTP request',
      fields: [f('method', 'Method', { options: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'] }), f('path', 'Path', { placeholder: 'e.g. /upload.php' })] }),
  payload: nd('payload', 'flow', 'Payload', '#fb923c',
    '<path d="M6 2.5h8.2L19 7.3V21.5H6z"/>'
      + '<path d="M14 3v4.5h4.6"/>'
      + '<path d="M9.6 12.2 7.8 14l1.8 1.8M13.4 12.2 15.2 14l-1.8 1.8"/>',
    sides('link', 'LINK'), { figure: 'capsule', defaultLabel: 'Payload',
      fields: [f('delivery', 'Delivery', { options: ['upload', 'query string', 'cookie', 'header', 'body'] }), f('content', 'Content', { placeholder: 'e.g. image carrying code' })] }),
  memorydump: nd('memorydump', 'flow', 'Memory dump', '#e879f9',
    '<rect x="4.5" y="3" width="15" height="11.5" rx="1.5"/>'
      + '<path d="M7.5 6.5h9M7.5 9h9M7.5 11.5h5"/>'
      + '<path d="M12 14.5v4"/><path d="M9.9 16.6 12 18.7l2.1-2.1"/><path d="M3 21.5h18"/>',
    sides('link', 'LINK'), { figure: 'capsule', defaultLabel: 'Memory dump',
      fields: [f('content', 'Contents', { placeholder: 'e.g. environment, temporary files' })] }),
  servermemory: nd('servermemory', 'system', 'Server memory', '#22d3ee',
    '<rect x="2.5" y="6" width="19" height="9.5" rx="1"/>'
      + '<rect x="5.5" y="8.5" width="5" height="4.5" rx="0.6"/><rect x="13.5" y="8.5" width="5" height="4.5" rx="0.6"/>'
      + '<path d="M5 15.5v2.8M8.5 15.5v2.8M12 15.5v2.8M15.5 15.5v2.8M19 15.5v2.8"/>',
    sides('link', 'LINK'), { figure: 'tile', defaultLabel: 'Server memory',
      fields: [f('size', 'Memory size', { placeholder: 'e.g. 8 GiB' }), f('role', 'Holds', { placeholder: 'e.g. request buffers' })] }),
  secretstore: nd('secretstore', 'system', 'Secret store', '#fbbf24',
    '<ellipse cx="8.5" cy="5.8" rx="6" ry="2.8"/>'
      + '<path d="M2.5 5.8v6.4c0 1.55 2.7 2.8 6 2.8s6-1.25 6-2.8V5.8"/>'
      + '<path d="M2.5 9c0 1.55 2.7 2.8 6 2.8s6-1.25 6-2.8"/>'
      + '<circle cx="17.3" cy="16" r="2.6"/><path d="M17.3 18.6V22"/><path d="M17.3 20.4h2.7"/>',
    sides('link', 'LINK'), { figure: 'tile', defaultLabel: 'Secret store',
      fields: [f('kind', 'Secret type', { options: ['credentials', 'API keys', 'signing keys', 'session tokens', 'environment variables'] }), f('location', 'Location', { placeholder: 'e.g. /run/secrets' })] }),
  memorylimit: nd('memorylimit', 'system', 'Memory limit', '#fb923c',
    '<path d="M4 17a8.5 8.5 0 0 1 16 0"/>'
      + '<path d="M12 17l4.3-5.7"/><circle cx="12" cy="17" r="1.7"/>'
      + '<path d="M12 6.6v1.7M6.4 11l1.2 1.2M17.6 11l-1.2 1.2"/><path d="M5 20.5h14"/>',
    sides('link', 'LINK'), { figure: 'tile', defaultLabel: 'Memory limit',
      fields: [f('limit', 'Configured limit', { placeholder: 'e.g. memory_limit = 128M' })] }),
  processcrash: nd('processcrash', 'threats', 'Process crash', '#f87171',
    '<rect x="3" y="4" width="18" height="16" rx="2"/>'
      + '<path d="M3 8.5h18"/><path d="M5.7 6.2h.01M8.1 6.2h.01"/>'
      + '<path d="M9.4 12l5.2 5.2M14.6 12l-5.2 5.2"/>',
    sides('link', 'LINK'), { threat: true, figure: 'outcome', defaultLabel: 'Process crash',
      fields: [f('trigger', 'Trigger', { placeholder: 'e.g. oversized request' }), SEVERITY] }),
  codeexec: nd('codeexec', 'threats', 'Code execution', '#f43f5e',
    '<rect x="3" y="4" width="18" height="16" rx="2"/>'
      + '<path d="M3 8.5h18"/><path d="M5.7 6.2h.01M8.1 6.2h.01"/>'
      + '<path d="M6.4 11.8l2.6 2.4-2.6 2.4"/><path d="M11.6 16.6h6"/>',
    sides('link', 'LINK'), { threat: true, figure: 'outcome', defaultLabel: 'Code execution',
      fields: [f('precondition', 'Precondition', { placeholder: 'e.g. unsanitized include path' }), SEVERITY] }),
  phpapp: nd('phpapp', 'system', 'PHP application', '#818cf8',
    '<rect x="3" y="3.5" width="18" height="17" rx="2"/>'
      + '<path d="M3 8h18"/><path d="M5.7 5.7h.01M8.1 5.7h.01"/>'
      + '<path d="M10.2 11.4 7.8 13.8l2.4 2.4"/><path d="M13.8 11.4l2.4 2.4-2.4 2.4"/>',
    sides('link', 'LINK'), { figure: 'tile', defaultLabel: 'PHP application', fields: [VERSION] }),
  wordpressapp: nd('wordpressapp', 'system', 'WordPress application', '#60a5fa',
    '<rect x="3" y="3.5" width="18" height="17" rx="2"/>'
      + '<path d="M3 8h18"/><path d="M5.7 5.7h.01M8.1 5.7h.01"/>'
      + '<path d="M6.5 11h11"/><rect x="6.5" y="13.5" width="4.6" height="4.6" rx="0.8"/><path d="M13.4 16.8h4.1M13.4 14.2h4.1"/>',
    sides('link', 'LINK'), { figure: 'tile', defaultLabel: 'WordPress application', fields: [VERSION] }),
  drupalapp: nd('drupalapp', 'system', 'Drupal application', '#2dd4bf',
    '<rect x="3" y="3.5" width="18" height="17" rx="2"/>'
      + '<path d="M3 8h18"/><path d="M5.7 5.7h.01M8.1 5.7h.01"/>'
      + '<rect x="6.3" y="10.3" width="4.4" height="4.4" rx="0.8"/><rect x="13.3" y="10.3" width="4.4" height="4.4" rx="0.8"/>'
      + '<rect x="6.3" y="15.5" width="4.4" height="3.4" rx="0.8"/><rect x="13.3" y="15.5" width="4.4" height="3.4" rx="0.8"/>',
    sides('link', 'LINK'), { figure: 'tile', defaultLabel: 'Drupal application', fields: [VERSION] }),
  joomlaapp: nd('joomlaapp', 'system', 'Joomla application', '#f97316',
    '<rect x="3" y="3.5" width="18" height="17" rx="2"/>'
      + '<path d="M3 8h18"/><path d="M5.7 5.7h.01M8.1 5.7h.01"/>'
      + '<rect x="5" y="10.8" width="5.4" height="5.4" rx="1"/><rect x="13.6" y="10.8" width="5.4" height="5.4" rx="1"/>'
      + '<path d="M10.4 13.5h3.2"/>',
    sides('link', 'LINK'), { figure: 'tile', defaultLabel: 'Joomla application', fields: [VERSION] }),
  // Storage / Misc
  eeprom: part('eeprom', 'misc', 'EEPROM / Flash', 'M4 3h8v10H4z M4 6h8 M4 9h8 M2 5h2 M2 8h2 M2 11h2 M12 5h2 M12 8h2 M12 11h2',
    [...pwrWide(), p('spi', 'SPI', 'left', 0.4, 'spi'), p('i2c', 'I2C', 'left', 0.6, 'i2c')], DRAWS),
  sdcard: part('sdcard', 'misc', 'SD card', 'M4 2h6l3 3v9H4z M6 4v2 M8 4v2 M10 4v2',
    [...pwr(), p('spi', 'SPI', 'left', 0.5, 'spi')], DRAWS),
  rtc: part('rtc', 'misc', 'RTC', 'M8 8m-6 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0 M8 4.5V8l2.5 1.5',
    [...pwr(), p('i2c', 'I2C', 'left', 0.5, 'i2c')], DRAWS),
  crystal: part('crystal', 'misc', 'Crystal', 'M5 4h6v8H5z M3 6v4 M1 8h2 M13 6v4 M13 8h2',
    [p('osc', 'OSC', 'right', 0.5, 'gpio')]),
  debug: part('debug', 'misc', 'Debug header', 'M3 4h10v8H3z M5.5 6.5h.01 M8 6.5h.01 M10.5 6.5h.01 M5.5 9.5h.01 M8 9.5h.01 M10.5 9.5h.01',
    [p('swd', 'SWD', 'right', 0.35, 'gpio'), p('uart', 'UART', 'right', 0.7, 'uart')]),
  ic: part('ic', 'misc', 'Generic IC', 'M5 3h6v10H5z M3 5h2 M3 8h2 M3 11h2 M11 5h2 M11 8h2 M11 11h2 M7 3a1 1 0 0 0 2 0',
    [...pwrWide(), p('io1', 'IO', 'left', 0.4, 'gpio'), p('io2', 'IO', 'left', 0.6, 'gpio')], DRAWS),
  header: part('header', 'misc', 'Pin header', 'M2 6h12v4H2z M4.5 8h.01 M7 8h.01 M9.5 8h.01 M12 8h.01',
    [p('p1', 'P1', 'left', 0.5, 'gpio'), p('p2', 'P2', 'right', 0.5, 'gpio')]),
  testpoint: part('testpoint', 'misc', 'Test point', 'M8 8m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M8 8m-4.5 0a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0 M8 1v2.5 M8 12.5V15',
    [p('tp', 'TP', 'right', 0.5, 'gpio')]),
  fuse: part('fuse', 'misc', 'Fuse', 'M1 8h3 M12 8h3 M4 5.5h8v5H4z M5 8h6',
    [p('in', 'IN', 'left', 0.5, 'power'), p('out', 'OUT', 'right', 0.5, 'power')], PROTECTS(['in', 'out'])),
  generic: part('generic', 'misc', 'Custom box', 'M2 5V2h3 M11 2h3v3 M14 11v3h-3 M5 14H2v-3', [
    p('top', 'P1', 'top', 0.5, 'gpio'), p('right', 'P2', 'right', 0.5, 'gpio'),
    p('bottom', 'P3', 'bottom', 0.5, 'gpio'), p('left', 'P4', 'left', 0.5, 'gpio'),
  ]),
  // ---- Operating Systems ----
  // Monochrome brand-mark silhouettes so a host can be identified at a glance.
  // The mark is original artwork (not a verbatim trademark copy); the card
  // label and version field carry the exact product name.
  linux: nd('linux', 'os', 'Linux', '#fbbf24', '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  windows: nd('windows', 'os', 'Windows', '#60a5fa', '<path fill="currentColor" stroke="none" d="M3 5.5h8.2v6.2H3zM12.8 5.5H21v6.2h-8.2zM3 12.8h8.2V19H3zM12.8 12.8H21V19h-8.2z"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  macos: nd('macos', 'os', 'macOS', '#94a3b8', '<path fill="currentColor" stroke="none" d="M16.4 12.9c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.8-3.5.8-.7 0-1.8-.8-3-.8-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 6.9 1.2 9.2.8 1.1 1.7 2.4 2.9 2.4 1.2 0 1.6-.7 3-.7 1.4 0 1.8.7 3 .7 1.2 0 2-1.1 2.8-2.2.9-1.3 1.3-2.5 1.3-2.6-.1 0-2.5-1-2.5-3.8zM14.1 5.5c.6-.8 1-1.8.9-2.9-.9 0-2 .6-2.6 1.4-.6.7-1.1 1.7-.9 2.7 1 .1 2-.5 2.6-1.2z"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  android: nd('android', 'os', 'Android', '#34d399', '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M17.6 9.5l1.8-3.1a.5.5 0 1 0-.86-.5L16.6 9.2a10 10 0 0 0-9.2 0L5.46 5.9a.5.5 0 1 0-.86.5l1.8 3.1A10 10 0 0 0 3 17h18a10 10 0 0 0-3.4-7.5zM9.5 14a1.25 1.25 0 1 1 0-2.5A1.25 1.25 0 0 1 9.5 14zm5 0a1.25 1.25 0 1 1 0-2.5A1.25 1.25 0 0 1 14.5 14z"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  ios: nd('ios', 'os', 'iOS', '#94a3b8', '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  ubuntu: nd('ubuntu', 'os', 'Ubuntu', '#fb923c', '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="4.8" r="1.8"/><circle cx="5.7" cy="15.4" r="1.8"/><circle cx="18.3" cy="15.4" r="1.8"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  debian: nd('debian', 'os', 'Debian', '#f43f5e', '<path d="M12 12a8.5 8.5 0 1 1 8.5-8.5a5.5 5.5 0 1 1-5.5 5.5a2.5 2.5 0 1 1 2.5-2.5"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  alpine: nd('alpine', 'os', 'Alpine Linux', '#38bdf8', '<path d="m3 18 6-10 2 3.5L13 8l8 10z"/><path d="M8 18h10"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  // ---- Facilities ----
  // Physical locations and access control for architecture and security
  // diagrams (buildings, perimeter, cameras). Original Lucide-style glyphs.
  building: nd('building', 'facilities', 'Building', '#f59e0b', '<rect x="4" y="2" width="16" height="20" rx="1"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M16 6h.01M8 10h.01M16 10h.01M8 14h.01M16 14h.01"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  datacenter: nd('datacenter', 'facilities', 'Data center', '#f59e0b', '<path d="M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16"/><path d="M2 21h20"/><path d="M7 9h.01M11 9h.01M15 9h.01M7 13h.01M11 13h.01M15 13h.01M7 17h.01M11 17h.01"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  factory: nd('factory', 'facilities', 'Factory', '#f59e0b', '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"/><path d="M17 18h1M12 18h1M7 18h1"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  warehouse: nd('warehouse', 'facilities', 'Warehouse', '#f59e0b', '<path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/><rect width="12" height="12" x="6" y="10"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  rack: nd('rack', 'facilities', 'Server rack', '#f59e0b', '<rect x="3" y="3" width="18" height="6" rx="1"/><rect x="3" y="15" width="18" height="6" rx="1"/><path d="M7 6h.01M7 18h.01M11 6h.01M11 18h.01"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  cctv: nd('cctv', 'facilities', 'Surveillance camera', '#f59e0b', '<path d="M7 9a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2z"/><path d="M8 9V5h6v4"/><path d="M8 21v-2"/><path d="M14 13h.01"/>',
    [p('net', 'NET', 'right', 0.5, 'eth')]),
  door: nd('door', 'facilities', 'Access door', '#f59e0b', '<path d="M6 21V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v16"/><path d="M2 21h20"/><circle cx="13.5" cy="12" r="1.5"/>',
    []),
  badge: nd('badge', 'facilities', 'Access badge', '#f59e0b', '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M13 12h6M13 15h4"/>',
    []),
  // ---- Servers, services and controls for CVE analysis ----
  // The affected component in a finding is a real deployment unit (a web
  // server, a library, a kernel), not a generic box; these give those units
  // recognizable shapes. Mitigations map to controls (SIEM, VPN, HSM, IDS).
  webserver: nd('webserver', 'security', 'Web server', '#f87171', '<rect x="2" y="3" width="20" height="7" rx="1"/><rect x="2" y="14" width="20" height="7" rx="1"/><path d="M6 6.5h.01M6 17.5h.01M16 6.5l-3 2 3 2"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  appserver: nd('appserver', 'security', 'Application server', '#fb7185', '<rect x="2" y="3" width="20" height="7" rx="1"/><rect x="2" y="14" width="20" height="7" rx="1"/><path d="M6 6.5h.01M6 17.5h.01M8 17.5l2-1.5-2-1.5M14 17.5l-2-1.5 2-1.5"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  dnsserver: nd('dnsserver', 'network', 'DNS server', '#818cf8', '<rect x="2" y="3" width="20" height="7" rx="1"/><rect x="2" y="14" width="20" height="7" rx="1"/><path d="M6 6.5h.01M6 17.5h.01M16 17l2-2-2-2M16 17l-2-2 2-2"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  mailserver: nd('mailserver', 'network', 'Mail server', '#a78bfa', '<rect x="2" y="3" width="20" height="7" rx="1"/><rect x="2" y="14" width="20" height="7" rx="1"/><path d="M4 16l4-3 4 3 4-3 4 3"/><path d="M6 6.5h.01"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  container: nd('container', 'system', 'Container', '#2dd4bf', '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5"/><path d="M12 22V12"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  vm: nd('vm', 'system', 'Virtual machine', '#67e8f9', '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M7 7h10v10H7z"/><path d="M7 17l4-6 2 3 2-2"/>',
    sides('eth', 'ETH'), { fields: OS_FIELDS }),
  kubernetes: nd('kubernetes', 'system', 'Kubernetes cluster', '#38bdf8', '<path d="M12 2 20 6.5v11L12 22 4 17.5v-11z"/><circle cx="12" cy="12" r="2.5"/><path d="M12 9.5V4M12 14.5V20M9.5 12H4M14.5 12H20"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  package: nd('package', 'system', 'Software package', '#f472b6', '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    sides('link', 'LINK'), { fields: [VERSION] }),
  kernel: nd('kernel', 'system', 'Kernel / driver', '#f97316', '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h1"/><path d="M16 3h1a2 2 0 0 1 2 2v5a2 2 0 0 0 2 2 2 2 0 0 0-2 2v5a2 2 0 0 1-2 2h-1"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/>',
    sides('link', 'LINK'), { fields: [VERSION] }),
  daemon: nd('daemon', 'system', 'Service / daemon', '#94a3b8', '<path d="M18.95 10.14 21.38 10.51 21.38 13.49 18.95 13.86 18.24 15.60 19.69 17.58 17.58 19.69 15.60 18.24 13.86 18.95 13.49 21.38 10.51 21.38 10.14 18.95 8.40 18.24 6.42 19.69 4.31 17.58 5.76 15.60 5.05 13.86 2.62 13.49 2.62 10.51 5.05 10.14 5.76 8.40 4.31 6.42 6.42 4.31 8.40 5.76 10.14 5.05 10.51 2.62 13.49 2.62 13.86 5.05 15.60 5.76 17.58 4.31 19.69 6.42 18.24 8.40z"/><circle cx="12" cy="12" r="3"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  queue: nd('queue', 'system', 'Message queue', '#e879f9', '<rect x="2" y="8" width="4" height="8" rx="1"/><rect x="7.5" y="8" width="4" height="8" rx="1"/><rect x="13" y="8" width="4" height="8" rx="1"/><path d="M18.5 12H22M20 9.5l2.5 2.5-2.5 2.5"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  cache: nd('cache', 'system', 'Cache', '#fbbf24', '<ellipse cx="8.5" cy="5.8" rx="6" ry="2.8"/><path d="M2.5 5.8v12.4c0 1.55 2.7 2.8 6 2.8 1 0 1.9-.1 2.7-.3M14.5 5.8v3.7"/><path d="m19 11-4.5 5.5h3.5l-1 5 4.5-6h-3.5z"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  siem: nd('siem', 'security', 'SIEM', '#f43f5e', '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M8 13l3-3 3 2 3-4"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  idsips: nd('idsips', 'security', 'IDS / IPS', '#fb7185', '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M8 13h2M12 13h2M14 10l2 6"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  vpn: nd('vpn', 'security', 'VPN gateway', '#38bdf8', '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8 7l8 9"/><rect x="8.5" y="9" width="6" height="7" rx="1"/><path d="M10.5 9V7a1.5 1.5 0 0 1 3 0v2"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  hsm: nd('hsm', 'security', 'HSM', '#eab308', '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><circle cx="9.5" cy="11.5" r="2"/><path d="M11 12.5 15 16"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  // ---- Servers, storage and endpoints (net_draw parity) ----
  mgmtserver: nd('mgmtserver', 'system', 'Management server', '#e879f9', '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M8 12l4-4 3 3 4-5"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  updateserver: nd('updateserver', 'system', 'Update server', '#e879f9', '<path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/><path d="M12 3v12M7 10l5 5 5-5"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  backupserver: nd('backupserver', 'system', 'Backup server', '#e879f9', '<path d="M3 12a9 9 0 1 0 2.64-6.36L3 8"/><path d="M3 3v5h5"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  telephonyserver: nd('telephonyserver', 'system', 'Telephony server', '#e879f9', '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  hypervisor: nd('hypervisor', 'system', 'Hypervisor', '#e879f9', '<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  san: nd('san', 'system', 'SAN', '#e879f9', '<rect x="2" y="2" width="20" height="20" rx="2"/><circle cx="12" cy="7.5" r="2.5"/><circle cx="12" cy="16.5" r="2.5"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  nas: nd('nas', 'system', 'NAS', '#e879f9', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h10M7 13h10M7 17h4"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  // Endpoints
  workstation: nd('workstation', 'endpoints', 'Workstation', '#2dd4bf', '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  laptop: nd('laptop', 'endpoints', 'Laptop', '#2dd4bf', '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  phone: nd('phone', 'endpoints', 'Phone', '#2dd4bf', '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2M9 7h.01M12 7h.01M15 7h.01M9 10h.01M12 10h.01M15 10h.01"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  printer: nd('printer', 'endpoints', 'Printer', '#2dd4bf', '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  scanner: nd('scanner', 'endpoints', 'Scanner', '#2dd4bf', '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  fax: nd('fax', 'endpoints', 'Fax', '#2dd4bf', '<path d="M6 9V3h9l3 3v3"/><path d="M6 9H3v12h8"/><rect x="13" y="9" width="8" height="12" rx="1"/><path d="M16 14h2M16 17h2M6 13h2M6 16h2"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  cardreader: nd('cardreader', 'endpoints', 'Card reader', '#2dd4bf', '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="M6 15h4"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  barcodereader: nd('barcodereader', 'endpoints', 'Barcode reader', '#2dd4bf', '<path d="M3 5v14"/><path d="M8 5v14"/><path d="M12 5v14"/><path d="M17 5v14"/><path d="M21 5v14"/><path d="M3 5h18"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  iot: nd('iot', 'endpoints', 'IoT device', '#2dd4bf', '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6M9 12h6M9 15h3"/><path d="M17 3a4 4 0 0 1 4 4"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  ot: nd('ot', 'endpoints', 'OT device', '#2dd4bf', '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    sides('eth', 'ETH'), { fields: NET_FIELDS }),
  // People
  // People and places link to what they use or contain, and carry the
  // identity lines net_draw's nodes have (owner, address, coordinates).
  person: nd('person', 'people', 'Person', '#f472b6', '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    sides('link', 'LINK'), { fields: [f('role', 'Role / title', { placeholder: 'e.g. Finance manager' }), f('email', 'Email address', { placeholder: 'e.g. a.lee@example.com' }), f('org', 'Organisation', { placeholder: 'e.g. Example Ltd' })] }),
  email: nd('email', 'people', 'Email', '#f472b6', '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    sides('link', 'LINK'), { fields: [f('email', 'Email address', { placeholder: 'e.g. billing@example.com' }), f('owner', 'Owner / user', { placeholder: 'e.g. accounts team' })] }),
  // Locations
  organisation: nd('organisation', 'facilities', 'Organisation', '#f59e0b', '<circle cx="9" cy="8" r="3"/><path d="M3 21a6 6 0 0 1 12 0"/><circle cx="16" cy="9" r="2"/><path d="M16 15a4 4 0 0 1 5 4"/>',
    sides('link', 'LINK'), { fields: [f('sector', 'Sector / industry', { placeholder: 'e.g. logistics' }), f('dns', 'Domain', { placeholder: 'e.g. example.com' }), f('hq', 'Headquarters', { placeholder: 'e.g. Shenzhen' })] }),
  city: nd('city', 'facilities', 'City', '#f59e0b', '<path d="M2 21h20"/><path d="M4 21V8h5v13M9 12h3M9 16h3"/><path d="M12 21V5h5v16M12 9h3M12 13h3"/><path d="M17 21V10h5v11"/>',
    sides('link', 'LINK'), { fields: [f('country', 'Country', { placeholder: 'e.g. China' }), f('coords', 'Coordinates', { placeholder: 'e.g. 22.54, 114.06' })] }),
  location: nd('location', 'facilities', 'Location / site', '#f59e0b', '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
    sides('link', 'LINK'), { fields: [f('address', 'Address', { placeholder: 'e.g. 12 Harbour Rd' }), f('coords', 'Coordinates', { placeholder: 'e.g. 22.54, 114.06' })] }),
  poi: nd('poi', 'facilities', 'Place of interest', '#f59e0b', '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>',
    sides('link', 'LINK'), { fields: [f('address', 'Address', { placeholder: 'e.g. 12 Harbour Rd' }), f('coords', 'Coordinates', { placeholder: 'e.g. 22.54, 114.06' })] }),
};

export function getPart(kind) {
  return Object.hasOwn(PARTS, kind) ? PARTS[kind] : PARTS.generic;
}

// Old port ids that saved files may still reference, per kind. Renaming a
// port above must add its old id here or every wire on it in existing files
// is dropped on load. Shape: { [kind]: { [oldPortId]: newPortId } }.
export const PORT_ALIASES = {};

// Retired kinds that saved files may still use, mapped to the part that
// replaced them. The illustrated Attacker figure duplicated Threat Actor;
// its origin and severity fields carry over unchanged.
export const KIND_ALIASES = { attacker: 'threatactor' };

// What the nets of a KiCad netlist carry: ground, a supply rail, or one signal
// of a bus. Read from net names and pin names, which is all a netlist has, so
// the import presents the result as a reading to confirm, not as a fact.

// "/Power/USB.VBUS" and "Net-(U1-~{CS})" down to the words that mean something.
export const plain = (text) => String(text ?? '').replace(/~\{([^}]*)\}/g, '$1').replace(/[_^]\{([^}]*)\}/g, '$1');
export const isAutoNamed = (name) => /^(Net-\(|unconnected-\(|N\$|NetR?\d)/i.test(name);
export function shortName(name) {
  const last = plain(name).split('/').filter(Boolean).at(-1) ?? '';
  return last.replace(/^[A-Za-z]\w*\.(?=\D)/, '');
}

const GROUND = /^([ADPS]|SIG|CHASSIS|SHIELD|EARTH|PWR|USB|RF|ISO)?_?GND(_?\w*)?$|^V?SS[AD]?$|^VSS|^EARTH$|^0V$/i;
const RAIL = /^[+-]?\d+([.,]\d+)?V\d*[ADPL]?(_\w+)?$|^\+\d+([.,]\d+)?V\d*DAC$|^\+[A-Z]\w*|^([ADP]?V(CC|DD|BUS|IN|BAT+|SYS|OUT|IO|PP|MOT|EXT|REG|M|S|33|50))([_\d]\w*)?$|^(BAT+|PWR|3V3|5V|1V8)(_\w+)?$/i;
const NOT_RAIL = /SENSE|SNS|ADC|MEAS|MON|DIV|_EN$|_FB$|_PG$|GOOD|OK$|FAULT|_INT$|_ON$|_OFF$|_?(BUT|BTN|KEY|SW)(TON)?$/i;
const SUPPLY_PIN = /^[ADP]?V(CC|DD|BUS|IN|BAT+|SYS|IO|S|M|MOT|REF|TREF|I|DD3P3)([\w/]*)$|^([+]?\d+(\.\d+)?V\d*|\+|V\+|VS|VM|IN)$/i;
const OUTPUT_PIN = /^(VO|VOUT\d*|OUT\d*|SW\d?|LX\d?|VSW|VOS|VREG\w*|VBUSOUT|VSYS)$/i;
export const isGroundName = (name) => GROUND.test(shortName(name));
export const isGroundPin = (fn) => GROUND.test(plain(fn)) || /^(EP|PAD|-)$/i.test(plain(fn));
export function isRailName(name) {
  const text = shortName(name);
  if (isAutoNamed(name) || NOT_RAIL.test(text)) return false;
  return RAIL.test(text) || /(^|[_+])P?\d+(\.\d+)?V\d*$/i.test(text);
}
export const isSupplyPin = (pin) => /^power_(in|out)/.test(pin.type) || SUPPLY_PIN.test(plain(pin.fn));
export const isOutputPin = (pin) => /^power_out/.test(pin.type) || OUTPUT_PIN.test(plain(pin.fn));

// "+3V3", "3.3V", "VCC_1V8", "VDD5V0", "P3V3", "+12V": the voltage a rail's name states, or null.
// "VBUS" and "VCC" state none.
export function railVolts(name) {
  const text = shortName(name).toUpperCase();
  if (text.startsWith('-')) return null;
  const m = /(?:^|[^0-9A-Z.])(?:[AD]?V(?:CC|DD|IO|IN|BUS)|P)?(\d{1,2})V(\d{1,2})(?![0-9])/.exec(text) || /(?:^|[^0-9A-Z.])(?:[AD]?V(?:CC|DD|IO|IN|BUS)|P)?(\d{1,2}(?:[.,]\d+)?)V(?![0-9])/.exec(text);
  if (!m) return null;
  const volts = Number(m[2] ? `${m[1]}.${m[2]}` : m[1].replace(',', '.'));
  return volts > 0 && volts <= 60 ? volts : null;
}

// One function word of a pin or net name, as the bus and role it stands for.
// `weak` words mean this only on a part that is known to speak that bus.
const ROLES = [
  [/^SDA\d*$|^I2C\w*SDA$/, 'i2c', 'sda'], [/^SCL\d*$|^I2C\w*SCL$/, 'i2c', 'scl'],
  [/^(MOSI|COPI|PICO)\d*$/, 'spi', 'mosi'], [/^(MISO|CIPO|POCI)\d*$/, 'spi', 'miso'], [/^(SCK|SCLK|SPICLK|SPICK)\d*$/, 'spi', 'sck'],
  [/^N?(CS|SS)[NB]?\d*$|^NSS\d*$|^(SPICS)\d*$/, 'spi', 'cs'],
  [/^(CLK|CK)$/, 'spi', 'sck', 'weak'], [/^(SDI|DI|SI|CMD)$/, 'spi', 'mosi', 'weak'], [/^(SDO|DO|SO|DAT0)$/, 'spi', 'miso', 'weak'],
  [/^(IO[0-3]|D[0-3]|DAT[1-3]|WP|HOLD|CD)$/, 'spi', 'data', 'weak'],
  [/^CAN_?H\d*$/, 'can', 'h'], [/^CAN_?L\d*$/, 'can', 'l'], [/^(U\d)?(TXD?|UTX)\d*$|^TXD\w?$/, 'uart', 'tx'], [/^(U\d)?(RXD?|URX)\d*$|^RXD\w?$/, 'uart', 'rx'],
  [/^(RTS|CTS)\d*$/, 'uart', 'flow'], [/^(U(SB)?\d*)?(D\+|DP)\d*$/, 'usb', 'dp'], [/^(U(SB)?\d*)?(D-|DM|DN)\d*$/, 'usb', 'dm'], [/^CC[12]$/, 'usb', 'cc'],
  [/^(SWDIO|TMS)$/, 'swd', 'io'], [/^(SWCLK|SWDCLK|TCK)$/, 'swd', 'clk'], [/^(SWO|TDO|TDI|TRST)$/, 'swd', 'trace'],
  [/^(ANT\d?|RFIN|RFIO|RFOUT|LNAIN)$/, 'rf', 'feed'], [/^(PWM\d*|SERVO\d*)$/, 'pwm', 'out'], [/^(ADC\d*|AIN\d*|ANALOG|SENSE)$/, 'adc', 'in'], [/^A\d$/, 'adc', 'in', 'weak'],
];
// A whole name that settles the bus whatever its parts are called: the
// transmit line of a CAN controller is not a serial port.
const WHOLE = [
  [/HDMI|PCIE?_|PCIE|SATA|DISPLAYPORT/i, 'link'], [/MIPI|DPHY|\b(CSI|DSI)\d?_/i, 'mipi'], [/(^|[^A-Z])(CAN|TWAI)\d?[_.-]?(TXD?|RXD?)/i, 'can'],
  [/ETH|RGMII|RMII|(^|_)(TRD|MDI|TD|RD)\d?[_.]?[PN+-]/i, 'eth'],
];
const WHOLE_ROLE = [[/TXD?/i, 'tx'], [/RXD?/i, 'rx']];

export function rolesIn(text) {
  const name = plain(text).toUpperCase();
  const whole = WHOLE.find(([pattern]) => pattern.test(name));
  if (whole) return [{ bus: whole[1], role: whole[1] === 'can' ? WHOLE_ROLE.find(([p]) => p.test(name))[1] : name, weight: 4 }];
  const found = [], add = (word, joined) => {
    for (const [pattern, bus, role, weak] of ROLES) if (pattern.test(word)) { found.push({ bus, role, weak: !!weak, joined }); return; }
  };
  // "USB_D+" splits into USB and D+, "LNA_IN" reads as one word.
  for (const part of name.split(/[/,()\s]+/).filter(Boolean)) {
    add(part.replace(/[_.]/g, ''), true);
    for (const word of part.split(/[_.]|(?<=[A-Z0-9])-(?=[A-Z0-9])/).filter(Boolean)) if (word !== part) add(word, false);
  }
  return found.filter((f, i) => found.findIndex((g) => g.bus === f.bus && g.role === f.role) === i);
}

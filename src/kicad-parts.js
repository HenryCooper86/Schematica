// What each component of a KiCad netlist is: a block worth drawing, and as
// which part, or a detail the architecture leaves out. Three kinds of evidence,
// strongest first: a number in the datasheet table (part-facts.js), a known
// family of part numbers, and the symbol library it came from. The evidence is
// kept with the answer, because the import shows it before anything is drawn.
import { factFor } from './part-facts.js';

// Families by the start of their part number, after a maker's prefix.
const FAMILIES = [
  ['mcu', /^(ESP32|ESP8266|ESP(WROOM|12)|STM32|AT(X)?MEGA|ATTINY|ATSAM|SAMD|RP2040|RP2350|NRF5[1-4]|PIC(1[0268]|24|32)|DSPIC|MSP430|LPC\d|MIMXRT|GD32|CH32|CC(13|26|32)\d|EF[MR]32|TM4C|XMC\d|MK\d{2}|R7FA|BM15|TEENSY|ARDUINO)/],
  ['sbc', /^(RASPBERRY|COMPUTEMODULE|JETSON|BEAGLE|ORANGEPI)/],
  ['fpga', /^(ICE40|LFE5|LCMXO|XC[3-7]|10M\d|EP[234]C|5CE|GW1N)/],
  ['temp', /^(BME[267]\d\d|BMP\d{3}|SHT\d|DHT\d|HDC\d|SI70|AHT\d|LM75|LM35(?!\d)|TMP\d|MCP9808|DS18B20|LPS2|MS5[68])/],
  ['imu', /^(MPU[69]|ICM2|ICM4|BMI\d|BNO\d|LSM|LIS[23]|ADXL|MMA8|KX\d|QMC5883|HMC5883)/],
  ['gps', /^(NEO[6-9M]|MAXM|SAMM|ZEDF|L[78]\dK?$|QUECTELL)/],
  ['tof', /^VL(53|61)/],
  ['rtc', /^(DS3231|DS1307|DS323|PCF85[26]3|PCF2129|RV[38]|MCP794)/],
  ['eeprom', /^(W25[QNXR]|GD25|MX25|AT25|IS25|MT25|SST25|24(LC|AA|C)|AT24|M24[CM]|CAT24|FM2[45]|MR25)/],
  ['cantrx', /^(MCP25[56][0-9]|TJA104|TJA105|SN65HVD2[35]|TCAN|ISO10[45]|MAX305|LTC287)/],
  ['lin', /^(TJA102|MCP200[34]|SN65HVDA1)/],
  ['usbuart', /^(CP21|FT2[23]|CH34|CH910|MCP2221|PL2303)/],
  ['ethphy', /^(LAN8[67]|DP838|KSZ80|RTL82|W5[15]00|ENC28)/],
  ['lora', /^(SX12|RFM9|RA0|E22|LLCC68)/],
  ['cellular', /^(SIM[78]|BG9|BC[69]|EC2|EG9|SARA|NRF91)/],
  ['wifi', /^(CYW43|ATWIN|RN4[28]|WF121|HC0[56])/],
  ['charger', /^(TP405|MCP738|BQ2[1459]|LTC40|IP53|NPM1[13]|MAX1555)/],
  ['regulator', /^(AMS1117|L[MD]1117|AP211|AP22[01]|AP734|AP34|AP62|AP63|MCP17|[LU]?M?A?78[LM]?\d\d|79[LM]?\d\d|L78|LP59|LP29|TPS7|TPS5[46]|TPS6[123]|TLV6[12]|TLV7|XC6|HT7[35]|MIC5|RT[89]\d|LM25|LM26|LMR|MP[12]\d{3}|MT36|NCP11|SPX|ME62|ICL7660|LT1\d{3}|LTC3|MAX17)/],
  ['stepper', /^(A4988|DRV8825|TMC[2-5])/],
  ['hbridge', /^(DRV8|TB6612|L29[38]|L911|BTS7|VNH|MX1508)/],
  ['levelshift', /^(TXB01|TXS01|TXU|LSF01|PCA9306|SN74LVC[128]T45)/],
  ['display', /^(SSD13|SH11|ILI9|ST77|HD4478|GDE)/],
  ['led', /^(WS28|SK68|APA10)/],
];
// Symbol libraries of the KiCad installation; project libraries that copy
// their symbols usually keep the part name, which the lists above catch.
const LIBRARIES = [
  ['mcu', /^(MCU_|RF_Module:(ESP|nRF|STM|RAK|MDBT|WB|Particle))/], ['sbc', /^(Module:(Raspberry|Compute|Beagle)|CPU)/], ['mcu', /^(Module|MCU_Module):/],
  ['fpga', /^(FPGA|CPLD)_/], ['dsp', /^DSP_/], ['temp', /^Sensor_(Temperature|Humidity|Pressure)/], ['imu', /^Sensor_(Motion|Magnetic)/],
  ['tof', /^Sensor_(Distance|Proximity)/], ['sensor', /^Sensor/], ['gps', /^RF_GPS/], ['lora', /^RF_Module:(RFM|SX|RA|E22)/], ['cellular', /^RF_GSM/],
  ['wifi', /^RF_(Bluetooth|WiFi|ZigBee|Module)/], ['rtc', /^Timer_RTC/], ['eeprom', /^Memory_/], ['cantrx', /^Interface_CAN_LIN/], ['usbuart', /^Interface_USB/],
  ['ethphy', /^Interface_Ethernet/], ['levelshift', /^Logic_LevelTranslator/], ['regulator', /^Regulator_/], ['charger', /^Battery_Management/],
  ['hbridge', /^Driver_Motor/], ['display', /^(Display|Driver_Display)/], ['relay', /^Relay/], ['motor', /^Motor/], ['buzzer', /^Device:(Buzzer|Speaker)/],
  ['battery', /^Device:Battery/], ['solar', /^Device:Solar/], ['antenna', /^Device:Antenna/], ['led', /^LED:/],
  ['ic', /^(74|4xxx|Amplifier_|Analog|Audio|Comparator|Connector_|Interface|Logic_|Oscillator|Potentiometer_Digital|Power_Management|Reference_|Timer|Transistor_Array|Video)/],
];
// A symbol's own description, for parts drawn in a project's own library.
const DESCRIPTIONS = [
  ['cantrx', /\bCAN\b.*transceiver/i], ['ethphy', /ethernet.*(phy|controller)/i], ['usbuart', /usb.*(uart|serial)/i], ['imu', /acceleromet|gyroscop|magnetomet/i],
  ['temp', /(temperature|humidity|pressure).*sensor/i], ['charger', /battery charger|\bPMIC\b/i], ['levelshift', /level (translator|shifter)/i],
  ['regulator', /regulator|\bLDO\b|step-?(down|up)|\bbuck\b|\bboost\b|DC-?DC/i], ['eeprom', /flash memory|eeprom/i], ['rtc', /real.?time clock/i],
  ['sbc', /compute module|single.?board/i], ['mcu', /microcontroller|\bMCU\b/i], ['fpga', /\bFPGA\b/], ['sensor', /\bsensor\b/i],
];
const CONNECTORS = [
  ['usbport', /^USB|USB_(A|B|C|MICRO|MINI)|TYPE-?C/i], ['jack', /BARREL|DC_?JACK|POWER_?JACK/i], ['sdcard', /SD_?CARD|MICRO_?SD/i], ['debug', /JTAG|SWD|ICSP|TAG-?CONNECT|\bUPDI\b/i],
  ['obd', /\bOBD/i], ['antenna', /COAX|\bSMA\b|\bU\.?FL\b|ANTENNA/i],
];

const MECHANICAL = /^(H|MH|LOGO|FID|NT|TP|G|MP|REF|M)\d/;
const MECHANICAL_LIB = /mounting|fiducial|logo|testpoint|solder_?nut|m\.2_?screw|heatsink|nettie|graphic/i;
const PROTECTION = /ESD|\bTVS\b|surge|transient.?volt|\b(RCLAMP|PUSB|USBLC|PRTR|TPD\dE|SRV05|SP05)/i;
const RESISTOR = /^R\d/, JOINERS = /^(L|FB|F|FL)\d/;

const tidy = (text) => { const t = String(text ?? '').trim(); return /^[~?*-]*$/.test(t) ? '' : t; };
// "Texas_SN65HVD230" and "SN65HVD230-Q1" are read from the number on.
const number = (text) => text.toUpperCase().replace(/^[A-Z]{4,}_(?=[A-Z]*\d)/, '').replace(/[\s_-]+/g, '');
const prefix = (ref) => /^[A-Za-z]+/.exec(ref)?.[0].toUpperCase() ?? '';

// Ohms of "4.7k", "4k7", "0R", "22", "1M"; null when it is not a plain value.
export function ohms(text) {
  const m = /^(\d+(?:[.,]\d+)?)\s*([RΩkKM]?)(\d*)\s*(?:Ω|ohms?)?(?:[\s/,].*)?$/.exec(tidy(text));
  if (!m || (m[3] && (!m[2] || /[.,]/.test(m[1])))) return null;
  return Number(`${m[1].replace(',', '.')}${m[3] ? `.${m[3]}` : ''}`) * ({ k: 1e3, K: 1e3, M: 1e6 }[m[2]] || 1);
}

// The texts that may hold the part number, the ones a person filled in first.
function partNumbers({ value, part, lib, fields = {} }) {
  const filled = Object.entries(fields).filter(([name]) => /^(mpn|mfr.*|part ?(no|num(ber)?)|manufacturer.?part.*|p\/n)$/i.test(name.replaceAll('_', ' '))).map(([, v]) => v);
  // A microcontroller symbol ends in "x" where its package code would be.
  const library = /^MCU_/.test(lib) ? (text) => text.replace(/x+$/, '') : (text) => text;
  return [...filled, library(tidy(value)), library(tidy(part))].map(tidy).filter(Boolean);
}

// { role: 'block', kind, partNumber, why } for what is drawn; `why` is
// 'datasheet', 'number', 'library', 'description', 'connector' or 'unknown'.
// Everything else is { role: 'detail', passive } with how its pins may join
// two nets: a 'series' resistor, a 'join' (inductor, ferrite, fuse, closed
// jumper), or nothing.
export function recognise(component) {
  const { ref = '', value = '', part = '', lib = '', description = '' } = component;
  const symbol = `${lib}:${part}`, letters = prefix(ref), texts = partNumbers(component), about = `${symbol} ${value} ${description}`;
  if (MECHANICAL.test(ref) && (MECHANICAL_LIB.test(about) || /^(H|MH|LOGO|FID|NT|TP)\d/.test(ref)) || /^Mechanical:|^Graphic:/.test(symbol)) return { role: 'detail', passive: /^NT\d/.test(ref) ? 'join' : null };
  if (RESISTOR.test(ref)) return { role: 'detail', passive: 'series' };
  if (JOINERS.test(ref) || /^Device:(L|Fuse|Polyfuse|FerriteBead)(_|$)/.test(symbol)) return { role: 'detail', passive: 'join' };
  if (letters === 'JP' || letters === 'SJ' || letters === 'SB') return { role: 'detail', passive: /bridged|closed/i.test(part) ? 'join' : null };
  const known = texts.find((text) => factFor({ sublabel: text }));
  const block = (kind, why) => ({ role: 'block', kind, why, partNumber: known || texts[0] || '' });
  const family = (kinds) => kinds.find(([, pattern]) => texts.some((text) => pattern.test(number(text))))?.[0];
  const library = LIBRARIES.find(([, pattern]) => pattern.test(symbol))?.[0];
  const byNumber = family(FAMILIES);
  // A diode, transistor, switch, capacitor or crystal is a detail, except an
  // LED with its own controller.
  if (/^(C|D|Q|T|SW|S|RV|RN|RT|VR|Y|XT|XTAL|LED)$/.test(letters) && byNumber !== 'led' && !known) return { role: 'detail', passive: null };
  if (!known && !byNumber && PROTECTION.test(about) && !/^(J|P|CN|USB|X)$/.test(letters)) return { role: 'detail', passive: null };
  if (known) return block(byNumber || library || 'ic', 'datasheet');
  if (byNumber) return block(byNumber, 'number');
  if (/^(J|P|CN|CON|X|USB)$/.test(letters) || /^Connector/.test(lib)) {
    const socket = CONNECTORS.find(([, pattern]) => [part, value].some((text) => pattern.test(text)))?.[0];
    return { ...block(socket || 'header', 'connector'), partNumber: socket ? texts[0] || '' : tidy(value) };
  }
  if (library) return block(library, 'library');
  if (letters === 'BT') return block('battery', 'library');
  if (letters === 'AE' || letters === 'ANT') return block('antenna', 'library');
  const described = DESCRIPTIONS.find(([, pattern]) => pattern.test(`${description} ${Object.entries(component.fields || {}).filter(([k]) => /description/i.test(k)).map(([, v]) => v).join(' ')}`))?.[0];
  return described ? block(described, 'description') : block('ic', 'unknown');
}

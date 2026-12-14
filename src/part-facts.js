// Electrical limits of common parts, each read from the document named beside
// it. A part is listed only with what its datasheet states: a figure that was
// not found is left out, and a family name that covers several parts ("STM32F4",
// "W25Q128", which is also sold as a 1.8 V part) matches nothing.
//
//   supply   the range of its supply input, in volts
//   output   what a regulator drives
//   logic    the range its signal pins may run at. With one marked rail on the
//            part this narrows to that rail, unless `fixed`
//   tolerant the most an I2C pin may be pulled up to, when above its supply
//   buses    what each bus supports: { bps } where the document gives a rate
//   ports    the same for one named port, where a bus has two different pins
//
// These describe the bare part. A breakout board with its own regulator or
// level shifter takes other voltages, which is why nothing is filled in
// without being asked for.
const bosch = (file) => `https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/${file}`;
const ti = (file) => `https://www.ti.com/lit/ds/symlink/${file}`;
const nxp = (file) => `https://www.nxp.com/docs/en/data-sheet/${file}`;
const microchip = (file) => `https://ww1.microchip.com/downloads/en/${file}`;

export const PART_FACTS = [
  // Controllers. On the STM32 parts every pin that carries I2C is marked 5 V
  // tolerant in the pin table. Other pins vary, so their GPIO is left out:
  // a 5 V signal is safe on some of them and not on others.
  { part: 'STM32F405', match: /^STM32F405[ORVZ]?[EG]?[THY]?[67]?$/, supply: [1.8, 3.6], logic: [1.8, 3.6], tolerant: 5.5,
    buses: { i2c: { bps: 400000 }, spi: { bps: 42000000 }, uart: { bps: 10500000 }, can: { bps: 1000000 } },
    source: 'ST STM32F405xx datasheet, DS8626 rev 12, tables 5, 7 and 14, sections 3.22 to 3.29.', url: 'https://www.st.com/resource/en/datasheet/stm32f405rg.pdf' },
  { part: 'STM32F103x8/xB', match: /^STM32F103[TCRV][8B][THUI]?[67]?$/, supply: [2, 3.6], logic: [2, 3.6], tolerant: 5.5,
    buses: { i2c: { bps: 400000 }, spi: { bps: 18000000 }, uart: { bps: 4500000 }, can: { bps: 1000000 } },
    source: 'ST STM32F103x8/xB datasheet, DS5319 rev 20, tables 5 and 9, sections 2.3.16 to 2.3.19.', url: 'https://www.st.com/resource/en/datasheet/stm32f103c8.pdf' },
  { part: 'STM32H573', match: /^STM32H573[A-Z]{0,2}[A-Z]?[367]?Q?$/, supply: [1.71, 3.6], logic: [1.71, 3.6], tolerant: 5.5,
    buses: { i2c: { bps: 1000000 }, spi: {}, uart: { bps: 20000000 }, can: {} },
    source: 'ST STM32H573xx datasheet, DS14121 rev 5, tables 8 and 21 and the pin table, section 3.39.1.', url: 'https://www.st.com/resource/en/datasheet/stm32h573ii.pdf' },
  // Only a nominal 1.8 to 3.3 V is given for the supply, not limits, so no
  // `supply`: a real 3.3 V regulator swings a little above its nominal value.
  { part: 'RP2040', match: /^RP2040$/, logic: [1.8, 3.3],
    buses: { i2c: { bps: 1000000 }, spi: { bps: 62500000 }, uart: { bps: 7800000 }, gpio: {}, pwm: {} },
    source: 'Raspberry Pi RP2040 Datasheet release 13, sections 1.4.2, 4.2.1, 4.3.3 and 4.4.3.4.', url: 'https://pip-assets.raspberrypi.com/categories/814-rp2040/documents/RP-008371-DS-2-rp2040-datasheet.pdf' },
  { part: 'ESP32', match: /^ESP32$/, supply: [3, 3.6], logic: [3, 3.6],
    buses: { i2c: { bps: 400000 }, spi: {}, uart: { bps: 5000000 }, can: { bps: 1000000 }, gpio: {}, pwm: {} },
    source: 'Espressif ESP32 Series datasheet version 5.3, tables 5-2 and 5-3, section 4.8.', url: 'https://documentation.espressif.com/esp32_datasheet_en.pdf' },
  { part: 'ESP32-S3', match: /^ESP32S3$/, supply: [3, 3.6], logic: [3, 3.6],
    buses: { i2c: { bps: 400000 }, spi: { bps: 80000000 }, uart: { bps: 5000000 }, can: { bps: 1000000 }, gpio: {}, pwm: {} },
    source: 'Espressif ESP32-S3 Series datasheet version 2.2, tables 5-2 and 5-4, section 4.2.1.', url: 'https://documentation.espressif.com/esp32-s3_datasheet_en.pdf' },
  { part: 'ESP32-C3', match: /^ESP32C3$/, supply: [3, 3.6], logic: [3, 3.6],
    buses: { i2c: { bps: 400000 }, spi: { bps: 80000000 }, uart: { bps: 5000000 }, can: { bps: 1000000 }, gpio: {}, pwm: {} },
    source: 'Espressif ESP32-C3 Series datasheet version 2.5, tables 5-2 and 5-4, section 4.2.1.', url: 'https://documentation.espressif.com/esp32-c3_datasheet_en.pdf' },
  { part: 'ESP32-C6', match: /^ESP32C6$/, supply: [3, 3.6], logic: [3, 3.6],
    buses: { i2c: { bps: 400000 }, spi: { bps: 80000000 }, uart: { bps: 5000000 }, can: { bps: 1000000 }, gpio: {}, pwm: {} },
    source: 'Espressif ESP32-C6 Series datasheet version 1.6, tables 5-2 and 5-4, section 4.2.1.', url: 'https://documentation.espressif.com/esp32-c6_datasheet_en.pdf' },
  { part: 'ATmega328P', match: /^ATMEGA328P([AMP]U)?$/, supply: [2.7, 5.5], logic: [2.7, 5.5],
    buses: { i2c: { bps: 400000 }, spi: {}, uart: {}, gpio: {}, pwm: {} },
    source: 'Microchip ATmega328P automotive datasheet, 7810D, sections 28.2 and 28.4, table 28-7.', url: microchip('DeviceDoc/Atmel-7810-Automotive-Microcontrollers-ATmega328P_Datasheet.pdf') },
  { part: 'nRF52840', match: /^NRF52840(QIAA)?$/, supply: [1.7, 3.6], logic: [1.7, 3.6],
    buses: { i2c: { bps: 400000 }, spi: { bps: 32000000 }, uart: { bps: 1000000 }, gpio: {}, pwm: {} },
    source: 'Nordic nRF52840 Product Specification v1.11, recommended operating conditions, TWIM, SPIM and UARTE.', url: 'https://docs.nordicsemi.com/bundle/ps_nrf52840/page/keyfeatures_html5.html' },

  // Sensors
  { part: 'BME280', match: /^BME280$/, supply: [1.71, 3.6], logic: [1.2, 3.6], buses: { i2c: { bps: 3400000 }, spi: { bps: 10000000 } },
    source: 'Bosch BME280 data sheet, BST-BME280-DS001 rev 1.24, key features and table 34.', url: bosch('bst-bme280-ds002.pdf') },
  { part: 'BMI088', match: /^BMI088$/, supply: [2.4, 3.6], logic: [1.2, 3.6], buses: { i2c: { bps: 400000 }, spi: { bps: 10000000 } },
    source: 'Bosch BMI088 data sheet, BST-BMI088-DS000 rev 1.9, tables 1, 12 and 13.', url: bosch('bst-bmi088-ds001.pdf') },
  { part: 'BNO055', match: /^BNO055$/, supply: [2.4, 3.6], logic: [1.7, 3.6], buses: { i2c: { bps: 400000 }, uart: { bps: 115200 } },
    source: 'Bosch BNO055 data sheet, BST-BNO055-DS000 rev 1.8, tables 0-1 and 4-8, section 4.7.', url: bosch('bst-bno055-ds000.pdf') },
  { part: 'MPU-6050', match: /^MPU6050$/, supply: [2.375, 3.46], logic: [1.71, 3.46], buses: { i2c: { bps: 400000 } },
    source: 'InvenSense MPU-6000/MPU-6050 Product Specification, PS-MPU-6000A-00 rev 3.4, sections 6.3 and 6.7.', url: 'https://www.mikrocontroller.net/attachment/236856/MPU-6050.pdf' },
  // The other I/O mode of this sensor is 1.6 to 1.9 V; nothing between is valid.
  { part: 'VL53L0X', match: /^VL53L0C?XV?$/, supply: [2.6, 3.5], logic: [2.6, 3.5], buses: { i2c: { bps: 400000 } },
    source: 'ST VL53L0X datasheet, DS11555 rev 6, table 8, with the I/O set to its 2V8 mode.', url: 'https://www.makerguides.com/wp-content/uploads/2024/09/vl53l0x-datasheet.pdf' },
  // SDA takes 6 V at any supply but SCL only its supply, so no `tolerant`.
  { part: 'INA219', match: /^INA219[AB]?$/, supply: [3, 5.5], logic: [3, 5.5], buses: { i2c: { bps: 2560000 } },
    source: 'TI INA219 datasheet, SBOS448G, section 7 and the bus timing table.', url: 'https://www.ti.com/document-viewer/INA219/datasheet/specifications' },
  { part: 'ADS1115', match: /^ADS111[345]$/, supply: [2, 5.5], logic: [2, 5.5], tolerant: 5.5, buses: { i2c: { bps: 3400000 } },
    source: 'TI ADS111x datasheet, SBAS444E, tables 5.3 and 5.6.', url: ti('ads1115.pdf') },
  { part: 'SHT31', match: /^SHT3[015](DIS)?$/, supply: [2.15, 5.5], logic: [2.15, 5.5], buses: { i2c: { bps: 1000000 } },
    source: 'Sensirion SHT3x-DIS datasheet, version 7, tables 3 and 21.', url: 'https://sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf' },
  { part: 'ADXL345', match: /^ADXL345$/, supply: [2, 3.6], logic: [1.7, 3.6], buses: { i2c: { bps: 400000 }, spi: { bps: 5000000 } },
    source: 'Analog Devices ADXL345 data sheet rev E, tables 1, 10 and 12.', url: 'https://people.ece.ubc.ca/edc/7660.jan2018/ADXL345.pdf' },
  { part: 'DS3231', match: /^DS3231S?N?$/, supply: [2.3, 5.5], logic: [2.3, 5.5], buses: { i2c: { bps: 400000 } },
    source: 'Maxim DS3231 datasheet, 19-5170 rev 10, recommended operating conditions and features.', url: 'https://courses.physics.illinois.edu/PHYS371/sp2023/code/DS3231.pdf' },
  // The manual asks for a 5 V trigger pulse but gives no input threshold, so
  // only the Echo output, the pin that harms a 3.3 V input, is stated.
  { part: 'HC-SR04', match: /^HCSR04$/, supply: [4.5, 5.5], logic: [4.5, 5.5], ports: { echo: { direction: 'output' } },
    source: "HC-SR04 Product User's Manual, Cytron Technologies V1.0, sections 4 and 5.", url: 'https://web.eece.maine.edu/%7Ezhu/book/lab/HC-SR04%20User%20Manual.pdf' },
  { part: 'NEO-M8N', match: /^NEOM8[NQ]$/, supply: [2.7, 3.6], logic: [2.7, 3.6], buses: { uart: {}, i2c: { bps: 400000 }, spi: { bps: 5500000 } },
    source: 'u-blox NEO-M8 data sheet, UBX-13003366 R10, table 8 and section 1.13.', url: 'https://www.rcscomponents.kiev.ua/datasheets/neo-m8_datasheet.pdf' },
  { part: 'RPLIDAR A1', match: /^(RPLIDARA1(M8)?|A1M8)$/, supply: [4.9, 5.5], logic: [2.9, 3.5], fixed: true, buses: { uart: { bps: 115200 } },
    source: 'SLAMTEC RPLIDAR A1M8 datasheet, LD108 rev 3.0, figures 2-5 and 2-8.', url: 'https://www.waveshare.com/w/upload/6/61/LD108_SLAMTEC_rplidar_datasheet_A1M8_v3.0_en.pdf' },
  { part: 'RPLIDAR C1', match: /^(RPLIDARC1(M1(R2)?)?|C1M1(R2)?)$/, supply: [4.8, 5.2], logic: [2.9, 3.5], fixed: true, buses: { uart: { bps: 460800 } },
    source: 'SLAMTEC RPLIDAR C1 datasheet rev 1.0, figures 2-6 and 2-8.', url: 'https://files.waveshare.com/wiki/RPLIDAR-C1/SLAMTEC_rplidar_datasheet_C1_v1.0_en.pdf' },

  // Transceivers. The 5 V CAN parts take a 3.3 V transmit signal but answer
  // with a receive pin near 5 V: safe on some controller pins and not on
  // others, so their controller side is left for the reviewer.
  { part: 'MCP2551', match: /^MCP2551/, supply: [4.5, 5.5],
    source: 'Microchip MCP2551 data sheet, DS20001667G, section 2.2.', url: microchip('devicedoc/20001667g.pdf') },
  { part: 'TJA1050', match: /^TJA1050T?$/, supply: [4.75, 5.25],
    source: 'Philips TJA1050 product specification, 2003 Oct 22, quick reference data.', url: nxp('TJA1050.pdf') },
  { part: 'TJA1051', match: /^TJA1051(T(\/E)?)?$/, supply: [4.5, 5.5],
    source: 'NXP TJA1051 data sheet rev 9, table 1.', url: nxp('TJA1051.pdf') },
  { part: 'TJA1051T/3', match: /^TJA1051TK?\/3$/, supply: [4.5, 5.5], ports: { mcu: { logic: [2.8, 5.5], fixed: true } },
    source: 'NXP TJA1051 data sheet rev 9, table 1, the version with a VIO pin.', url: nxp('TJA1051.pdf') },
  { part: 'SN65HVD230', match: /^SN65HVD23[012]D?$/, supply: [3, 3.6], logic: [3, 3.6], ports: { mcu: { bps: 1000000 } },
    source: 'TI SN65HVD23x datasheet, SLOS346O, sections 1 and 8.3.', url: ti('sn65hvd230.pdf') },
  { part: 'TJA1021', match: /^TJA1021(TK?(\/[12]0)?)?$/, supply: [5.5, 27], ports: { mcu: { logic: [3.3, 5], fixed: true } },
    source: 'NXP TJA1021 data sheet rev 9, section 2.1 and table 7.', url: nxp('TJA1021.pdf') },

  // Radio, memory, security, expansion
  { part: 'SX1262', match: /^SX126[12]$/, supply: [1.8, 3.7], logic: [1.8, 3.7], buses: { spi: {} },
    source: 'Semtech SX1261/2 data sheet rev 1.1, tables 2-1 and 3-3.', url: 'https://datasheet.chipsmall.com/SX1262IMLTRT/249951.pdf' },
  // 104 MHz holds over the whole supply range; 133 MHz needs 3.0 V or more.
  { part: 'W25Q128JV', match: /^W25Q128JV/, supply: [2.7, 3.6], logic: [2.7, 3.6], buses: { spi: { bps: 104000000 } },
    source: 'Winbond W25Q128JV datasheet rev F, sections 9.2, 9.4 and 9.6.', url: 'https://www.winbond.com/resource-files/w25q128jv%20revf%2003272018%20plus.pdf' },
  { part: 'ATECC608B', match: /^ATECC608B/, supply: [2, 5.5], logic: [1.8, 5.5], fixed: true, buses: { i2c: { bps: 1000000 } },
    source: 'Microchip ATECC608B summary data sheet, DS40002239B, features.', url: 'https://cdn.sparkfun.com/assets/a/3/7/1/9/ATECC608B_datasheet.pdf' },
  { part: '24LC256', match: /^24LC256/, supply: [2.5, 5.5], logic: [2.5, 5.5], buses: { i2c: { bps: 400000 } },
    source: 'Microchip 24LC256 data sheet, DS20001203U, tables 1-1 and 1-2.', url: microchip('DeviceDoc/20001203U.pdf') },
  // 400 kHz needs 2.7 V or more, and 1.7 MHz needs 4.5 V.
  { part: 'MCP23017', match: /^MCP23017/, supply: [1.8, 5.5], logic: [1.8, 5.5], buses: { i2c: { bps: 400000 } },
    source: 'Microchip MCP23017 data sheet, DS20001952C, features, DC and I2C characteristics.', url: microchip('DeviceDoc/20001952C.pdf') },
  { part: 'MCP2515', match: /^MCP2515/, supply: [2.7, 5.5], logic: [2.7, 5.5], buses: { spi: { bps: 10000000 } },
    source: 'Microchip MCP2515 data sheet, DS20001801K, features and DC characteristics.', url: 'https://cdn.sparkfun.com/assets/1/0/e/4/0/MCP2515-Family-Data-Sheet-DS20001801K.pdf' },
  { part: 'PCA9685', match: /^PCA9685/, supply: [2.3, 5.5], logic: [2.3, 5.5], tolerant: 5.5, buses: { i2c: { bps: 1000000 } },
    source: 'NXP PCA9685 data sheet rev 4, sections 1 and 2.', url: nxp('PCA9685.pdf') },
  { part: 'W5500', match: /^W5500$/, supply: [2.97, 3.63], logic: [2.97, 3.63], buses: { spi: { bps: 33300000 } },
    source: 'WIZnet W5500 datasheet version 1.1.0, sections 5.3 and 5.5.4.', url: 'https://docs.wiznet.io/img/products/w5500/W5500_ds_v110e.pdf' },

  // Regulators
  { part: 'AMS1117-3.3', match: /^AMS1117(CD)?3\.3$/, supply: [4.75, 12], output: [3.235, 3.365],
    source: 'Advanced Monolithic Systems AMS1117 datasheet, electrical characteristics of the 3.3 V version.', url: 'https://files.waveshare.com/upload/b/b8/AMS1117-datasheet.pdf' },
  { part: 'TPS7A02', match: /^TPS7A02/, supply: [1.5, 6],
    source: 'TI TPS7A02 datasheet, SBVS277C, section 6.3.', url: ti('tps7a02.pdf') },
];

// The part number is what the author wrote under the label: "BME280", "Bosch
// BME280", "hc-sr04". Words in front of the number are a maker's name. Words
// after it are not ignored: "BME280 breakout" is a different thing to power.
export function factFor(node) {
  const words = String(node?.sublabel ?? '').toUpperCase().trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const name = words.slice(i).join('').replace(/[-_]/g, '');
    const fact = PART_FACTS.find((f) => f.match.test(name));
    if (fact) return fact;
  }
  return null;
}

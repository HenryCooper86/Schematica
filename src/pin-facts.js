// Pins of common controllers that need care, from the maker's documentation.
// Only what the named page says is here, so a pin without an entry is not
// known to be free: the datasheet has the rest.
//   count/missing  which GPIO numbers exist
//   inputOnly      cannot drive a signal
//   flash          normally taken by the flash or PSRAM beside the chip
//   boot           read at reset to choose a start setting (a strapping pin)
//   usb            the built-in USB-JTAG until the firmware takes them over
const IDF = (chip) => `https://docs.espressif.com/projects/esp-idf/en/stable/${chip}/api-reference/peripherals/gpio.html`;
const BOOT = (chip) => `https://docs.espressif.com/projects/esptool/en/latest/${chip}/advanced-topics/boot-mode-selection.html`;
const MODULE = (name) => `https://documentation.espressif.com/${name}_datasheet_en.pdf`;
const span = (...pairs) => new Set(pairs.flatMap(([a, b = a]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)));

const PIN_FACTS = [
  { part: 'ESP32-S3', match: /^ESP32S3(?!\d)/, count: 49, missing: span([22, 25]), inputOnly: span(), flash: span([26, 32]), boot: span([0], [3], [45, 46]), usb: span([19, 20]), sources: [IDF('esp32s3'), MODULE('esp32-s3-wroom-1_wroom-1u')] },
  { part: 'ESP32-C3', match: /^ESP32C3(?!\d)/, count: 22, missing: span(), inputOnly: span(), flash: span([12, 17]), boot: span([2], [8, 9]), usb: span([18, 19]), sources: [IDF('esp32c3'), MODULE('esp32-c3-wroom-02')] },
  { part: 'ESP32-C6', match: /^ESP32C6(?!\d)/, count: 31, missing: span(), inputOnly: span(), flash: span([24, 30]), boot: span([8, 9]), usb: span([12, 13]), sources: [IDF('esp32c6'), BOOT('esp32c6')] },
  // The plain ESP32 and its modules; other letters after the dash are other
  // chips, and the PICO packages bring out other pins.
  { part: 'ESP32', match: /^ESP32($|D0|U4|WROOM|WROVER|MINI|DEVKIT)/, count: 40, missing: span([20], [24], [28, 31]), inputOnly: span([34, 39]), flash: span([6, 11]), boot: span([0], [2], [5], [12], [15]), usb: span(), sources: [IDF('esp32'), MODULE('esp32-wroom-32e_esp32-wroom-32ue')] },
];

export function pinFactsFor(node) {
  const name = String(node?.sublabel ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return PIN_FACTS.find((f) => f.match.test(name)) || null;
}

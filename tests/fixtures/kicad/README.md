# KiCad netlist fixtures

`generate.py` describes four small original designs and has KiCad 10 export each one, so
the files carry the library names, pin names and pin types of a real project:

| Design | What it exercises |
| --- | --- |
| `field-logger` (`.net` and `.xml`) | An ESP32-S3 with I2C, SPI, UART, USB and CAN, series resistors, a coin cell |
| `mixed-voltage` | A 5 V ATmega328P wired straight to 3.3 V parts: three faults the checks must find |
| `radio-node` | An STM32 with a LoRa radio, two SPI buses, SWD and a servo |
| `ethernet-node` | An ESP32 with RMII Ethernet, a boost converter and the habits of open boards: an oscillator called X1, a select that also runs to a header and a test pad, references such as PWR1 for an LED |

To write them again:

```sh
python3 tests/fixtures/kicad/generate.py --symbols /path/to/KiCad/symbols
```

File paths and dates are removed from the exports. The symbols come from KiCad's own
libraries ([CC-BY-SA 4.0 with an exception for designs](https://www.kicad.org/libraries/license/));
only names and pin numbers appear here.

# KiCad import on 23 open boards, 15 December 2026

The KiCad import had been tried only on designs made for its tests. This record
runs it on 23 published open-source designs, lists what it got wrong, and gives
the numbers before and after the fixes that followed. None of these designs is
copied into this repository. The cases they showed are rebuilt as an original
design, `tests/fixtures/kicad/ethernet-node.xml`, which `tests/kicad-architecture.test.js`
reads.

## How it was measured

For each design, KiCad 10.0.6 exported the root schematic of the latest revision with
`kicad-cli sch export netlist --format kicadsexpr`. The netlist then went through
`proposeArchitecture` in `src/kicad-import.js`, the code behind both the **Import a
KiCad netlist** window and the MCP server's import. For each board this record counts
the parts drawn as blocks, the blocks marked **Not recognised: choose what it is**,
and the findings at error level. A finding is a fault in the design if it is true and
an import mistake if it is not. Every error and every changed reading was checked
by hand against the netlist.

"Before" is commit c3a2120; "after" is the commit that adds this record.

## Results

| Design | Parts | Drawn as blocks | Not recognised | Errors |
| --- | ---: | ---: | ---: | ---: |
| [Bitaxe Ultra](https://github.com/skot/bitaxe) | 135 | 19 → 18 | 7 → 3 | 0 → 0 |
| [Cynthion](https://github.com/greatscottgadgets/cynthion-hardware) | 348 | 31 → 31 | 8 → 2 | 0 → 0 |
| [Easyduino ATmega328P](https://github.com/Hanqaqa/Easyduino) | 38 | 8 → 8 | 0 → 0 | 0 → 0 |
| [Easyduino ESP32-S3](https://github.com/Hanqaqa/Easyduino) | 35 | 6 → 6 | 0 → 0 | 0 → 0 |
| [Easyduino RP2040](https://github.com/Hanqaqa/Easyduino) | 65 | 8 → 8 | 0 → 0 | 0 → 0 |
| [Easyduino STM32F103](https://github.com/Hanqaqa/Easyduino) | 30 | 6 → 6 | 0 → 0 | 0 → 0 |
| [Olimex ESP32-C3-DevKit-Lipo rev D](https://github.com/OLIMEX/ESP32-C3-DevKit-Lipo) | 53 | 14 → 8 | 10 → 0 | 0 → 0 |
| [Olimex ESP32-PoE rev M2](https://github.com/OLIMEX/ESP32-POE) | 137 | 29 → 15 | 22 → 0 | 1 → 0 |
| [Ethersweep 405](https://github.com/Neumi/ethersweep) | 110 | 17 → 17 | 2 → 0 | 1 → 0 |
| [Glasgow rev D1](https://github.com/GlasgowEmbedded/glasgow) | 782 | 87 → 87 | 10 → 1 | 3 → 0 |
| [HackRF One](https://github.com/greatscottgadgets/hackrf) | 418 | 119 → 37 | 19 → 2 | 3 → 0 |
| [Haxophone](https://github.com/cardonabits/haxo-hw) | 82 | 32 → 10 | 25 → 0 | 0 → 0 |
| [Hellen One wideband module](https://github.com/rusefi/hellen-one) | 64 | 8 → 8 | 4 → 1 | 0 → 0 |
| [Jetson Nano baseboard](https://github.com/antmicro/jetson-nano-baseboard) | 373 | 49 → 35 | 25 → 0 | 0 → 0 |
| [Kria K26 devboard](https://github.com/antmicro/kria-k26-devboard) | 654 | 69 → 59 | 34 → 0 | 0 → 0 |
| [Megadesk](https://github.com/gcormier/megadesk) | 28 | 8 → 8 | 0 → 0 | 0 → 0 |
| [OtterCast Audio V2](https://github.com/Ottercast/OtterCastAudioV2) | 218 | 17 → 16 | 6 → 0 | 0 → 0 |
| [Piantor, left half](https://github.com/beekeeb/piantor) | 33 | 23 → 2 | 22 → 0 | 0 → 0 |
| [PicoDVI mini board](https://github.com/Wren6991/PicoDVI) | 37 | 5 → 5 | 0 → 0 | 0 → 0 |
| [Stack-chan M5 pan-tilt](https://github.com/stack-chan/stack-chan) | 33 | 8 → 8 | 0 → 0 | 0 → 0 |
| [Temper](https://github.com/raeedcho/temper) | 41 | 5 → 3 | 3 → 0 | 0 → 0 |
| [Upsy Desky](https://github.com/tjhorner/upsy-desky) | 44 | 6 → 6 | 0 → 0 | 0 → 0 |
| [USB LiDAR VL53L9](https://github.com/RemiFM/USB-LiDAR-VL53L9) | 72 | 13 → 13 | 3 → 0 | 0 → 0 |
| **Total** | **3830** | **587 → 414** | **200 → 9** | **8 → 0** |

The largest netlist, Glasgow, is read in under 0.3 seconds.

Seven more designs were tried and left out. HASwitchPlate, the KCORES CSPS
converter and two Splitflap boards use the schematic format before KiCad 6, which
KiCad 10's command line exports as an empty netlist. OpenRX, Watchy, Avem, the
Ploopy trackball and Antmicro's SDI-MIPI converter have no schematic in their
repositories.

## What was wrong

**Parts asked about that are details.** Most of the 200 were parts whose reference
does not follow the usual letters: Olimex calls an LED `PWR1`, a button `BUT1`, a
FET `FET1`, a solder jumper `BAT_SENS_E1` and a resistor array `RM1`; keyboards
call their switches `K00` or `MX1`; Antmicro numbers spacers `SP1`. The import now
reads these from the symbol (an `LED`, a `Buttons` or `Switch` library, a
`P-MOS` symbol, a `Jumpers` library), whatever the reference.

**Parts drawn as the wrong thing**, about 90 of them:

- The XC6206 regulator, on three boards, was drawn as an FPGA because Xilinx parts start with XC.
- The AP6236 Wi-Fi and Bluetooth module was drawn as a regulator, like the AP62301.
- HackRF's test pads, mounting holes, RF shield frame and ground clip, about 80 parts, were drawn as connectors.
- Oscillators and crystals with the reference `X1` were drawn as connectors.
- FUSB302 Type-C controllers were drawn as USB-UART bridges, because they come from KiCad's `Interface_USB` library.
- A PoE power interface was drawn as an Ethernet PHY.

**False errors.** All 8 errors said that a controller's pin "is used twice, for
SPI CS and SPI CS". In each case one select line ran to a chip and also to a
header, a test pad or a second controller sharing the flash. That is one use of
the pin. A select line that reaches two chips is still reported.

**Two readings of the wiring.**

- A boost converter's switch pin reaches its input through the inductor, so
  Glasgow's boost was drawn as feeding its own input rail. That gave four voltage
  warnings that did not apply.
- On the ESP32-PoE, the RMII lines to the LAN8710 were split into an Ethernet
  link, a serial port (`EMAC_RX_CRS_DV` contains RX) and an SPI clock. An
  Ethernet PHY's MII and RMII pins now settle the bus.

## What is left

- **Nine parts not recognised:** the BM1366 mining ASIC, EMC2101 fan controller and DS4432
  current DAC on the Bitaxe; the DPO2036 Type-C protection on Cynthion; the NAFE71388
  analog front end on Glasgow; the MAX2837 transceiver and MAX5864 front end on HackRF;
  and a sub-module on the Hellen board. Each is drawn as a generic IC, and the window
  asks what it is.
- **A boost converter's output** runs through a diode, which the import leaves out, so
  the rail it makes shows no source.
- **Warnings that a UART or USB port has more than two ends** remain on seven boards. In
  each case a line really does reach a third place, usually a programming header.

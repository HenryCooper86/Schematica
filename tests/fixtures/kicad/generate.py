#!/usr/bin/env python3
"""Writes the KiCad netlist fixtures with KiCad itself.

Each board below is an original design listed as parts and nets. The script
draws it as a schematic, a symbol per part and a label on every used pin, and
has kicad-cli export it, so the fixtures carry the library names, pin names and
pin types a real project has. Needs KiCad 10; see README.md beside this file.

    python3 generate.py --symbols /path/to/KiCad/symbols [--kicad-cli kicad-cli]
"""
import argparse, pathlib, re, subprocess, sys, tempfile, uuid

HERE = pathlib.Path(__file__).resolve().parent
R, C, LED = 'Device:R', 'Device:C', 'Device:LED'


def two(ref, lib, value, a, b, **extra):
    return dict(ref=ref, lib=lib, value=value, pins={'1': a, '2': b}, **extra)


def decoupling(start, rail, count, value='100nF'):
    return [two(f'C{start + i}', C, value, rail, 'GND') for i in range(count)]


# Pins are named as in the symbol library; a key may also be a pin number.
BOARDS = {
    # A battery-less field logger: USB power, one regulator, a controller with
    # two I2C buses, SPI memory, a GPS on a serial port and a CAN interface.
    'field-logger': dict(title='Field logger', parts=[
        dict(ref='J1', lib='Connector:USB_C_Receptacle_USB2.0_16P', pins={
            'VBUS': 'VBUS', 'GND': 'GND', 'SHIELD': 'GND', 'D+': 'USB_CONN_D+', 'D-': 'USB_CONN_D-', 'CC1': 'CC1', 'CC2': 'CC2'}),
        two('R1', R, '5.1k', 'CC1', 'GND'), two('R2', R, '5.1k', 'CC2', 'GND'),
        two('F1', 'Device:Fuse', '500mA', 'VBUS', '+5V'),
        dict(ref='U1', lib='Regulator_Linear:AMS1117-3.3', pins={'VI': '+5V', 'VO': '+3V3', 'GND': 'GND'}),
        *decoupling(1, '+5V', 2, '10uF'), *decoupling(3, '+3V3', 8),
        dict(ref='U2', lib='MCU_Espressif:ESP32-S3', pins={
            'VDD3P3': 'VDD_RF', 'VDD3P3_RTC': '+3V3', 'VDD3P3_CPU': '+3V3', 'VDDA': '+3V3', 'GND': 'GND', 'CHIP_PU': 'EN',
            'GPIO19/USB_D-': 'USB_D-', 'GPIO20/USB_D+': 'USB_D+', 'GPIO8': 'SDA', 'GPIO9': 'SCL', 'GPIO1': 'SENSE_SDA', 'GPIO2': 'SENSE_SCL',
            'GPIO10': 'FLASH_CS', 'GPIO11': 'SPI_MOSI', 'GPIO12': 'SPI_SCK', 'GPIO13': 'SPI_MISO',
            'GPIO17': 'GPS_RX', 'GPIO18': 'GPS_TX', 'GPIO4': 'CAN_TX', 'GPIO5': 'CAN_RX', 'GPIO6': 'IMU_INT', 'GPIO7': 'GPS_PPS',
            'GPIO0': 'BOOT', 'GPIO21': 'STATUS', 'XTAL_P': 'XTAL_P', 'XTAL_N': 'XTAL_N', 'LNA_IN': 'ANT'}),
        two('FB1', 'Device:FerriteBead', '600R', '+3V3', 'VDD_RF'),
        two('R3', R, '22', 'USB_CONN_D+', 'USB_D+'), two('R4', R, '22', 'USB_CONN_D-', 'USB_D-'),
        two('Y1', 'Device:Crystal', '40MHz', 'XTAL_P', 'XTAL_N'),
        two('R5', R, '10k', 'EN', '+3V3'), two('C20', C, '1uF', 'EN', 'GND'),
        two('SW1', 'Switch:SW_Push', 'RESET', 'EN', 'GND'), two('SW2', 'Switch:SW_Push', 'BOOT', 'BOOT', 'GND'),
        dict(ref='U3', lib='Sensor:BME280', pins={'VDD': '+3V3', 'VDDIO': '+3V3', 'GND': 'GND', 'SDI': 'SDA', 'SCK': 'SCL', 'CSB': '+3V3', 'SDO': 'GND'}),
        dict(ref='U4', lib='Timer_RTC:DS3231M', pins={'VCC': '+3V3', 'GND': 'GND', 'SDA': 'SDA', 'SCL': 'SCL', 'VBAT': 'VBACKUP'}),
        two('BT1', 'Device:Battery_Cell', 'CR2032', 'VBACKUP', 'GND'),
        two('R6', R, '4.7k', 'SDA', '+3V3'), two('R7', R, '4.7k', 'SCL', '+3V3'),
        dict(ref='U5', lib='Sensor_Motion:ADXL343', value='ADXL345', pins={
            'Vs': '+3V3', 'Vdd_I/O': '+3V3', 'GND': 'GND', 'SDA/SDI/SDIO': 'SENSE_SDA', 'SCL/SCLK': 'SENSE_SCL', '~{CS}': '+3V3', 'INT1': 'IMU_INT'}),
        two('R8', R, '4.7k', 'SENSE_SDA', '+3V3'), two('R9', R, '4.7k', 'SENSE_SCL', '+3V3'),
        dict(ref='U6', lib='Memory_Flash:W25Q128JVS', pins={
            'VCC': '+3V3', 'GND': 'GND', '~{CS}': 'FLASH_CS', 'CLK': 'SPI_SCK', 'DI/IO_{0}': 'SPI_MOSI', 'DO/IO_{1}': 'SPI_MISO',
            '~{WP}/IO_{2}': '+3V3', '~{HOLD}/~{RESET}/IO_{3}': '+3V3'}),
        dict(ref='U7', lib='RF_GPS:NEO-M8N', pins={'VCC': '+3V3', 'V_BCKP': '+3V3', 'GND': 'GND', 'TXD/SPI_MISO': 'GPS_TX', 'RXD/SPI_MOSI': 'GPS_RX', 'TIMEPULSE': 'GPS_PPS', 'RF_IN': 'GPS_ANT'}),
        dict(ref='J2', lib='Connector:Conn_Coaxial', value='GPS ANT', pins={'1': 'GPS_ANT', '2': 'GND'}),
        dict(ref='U8', lib='Interface_CAN_LIN:SN65HVD230', pins={'VCC': '+3V3', 'GND': 'GND', 'D': 'CAN_TX', 'R': 'CAN_RX', 'CANH': 'CANH', 'CANL': 'CANL', 'Rs': 'GND'}),
        two('R10', R, '120', 'CANH', 'CANL'),
        dict(ref='J3', lib='Connector_Generic:Conn_01x04', value='CAN bus', pins={'1': '+5V', '2': 'GND', '3': 'CANH', '4': 'CANL'}),
        two('R11', R, '1k', 'STATUS', 'LED_A'), dict(ref='D1', lib=LED, value='GREEN', pins={'A': 'LED_A', 'K': 'GND'}),
        dict(ref='H1', lib='Mechanical:MountingHole', pins={}), dict(ref='TP1', lib='Connector:TestPoint', pins={'1': '+3V3'}),
    ]),
    # A 5 V controller wired straight to 3.3 V parts: the mistakes the checks
    # are there to find. Two parts also answer on one serial port.
    'mixed-voltage': dict(title='Mixed voltage', parts=[
        dict(ref='J1', lib='Connector:Barrel_Jack', value='9V IN', pins={'1': 'VIN', '2': 'GND'}),
        dict(ref='U1', lib='Regulator_Linear:L7805', pins={'IN': 'VIN', 'OUT': '+5V', 'GND': 'GND'}),
        dict(ref='U2', lib='Regulator_Linear:AMS1117-3.3', pins={'VI': '+5V', 'VO': '+3V3', 'GND': 'GND'}),
        dict(ref='U3', lib='MCU_Microchip_ATmega:ATmega328P-A', pins={
            'VCC': '+5V', 'AVCC': '+5V', 'GND': 'GND', 'PD0': 'RX', 'PD1': 'TX', 'PB2': 'CS', 'PB3': 'MOSI', 'PB4': 'MISO', 'PB5': 'SCK',
            'PC4': 'SDA', 'PC5': 'SCL', 'PD6': 'FAN_PWM', 'ADC6': 'BATT_SENSE', '~{RESET}/PC6': 'RESET'}),
        dict(ref='U4', lib='Memory_Flash:W25Q128JVS', pins={
            'VCC': '+3V3', 'GND': 'GND', '~{CS}': 'CS', 'CLK': 'SCK', 'DI/IO_{0}': 'MOSI', 'DO/IO_{1}': 'MISO'}),
        dict(ref='U5', lib='Sensor:BME280', pins={'VDD': '+3V3', 'VDDIO': '+3V3', 'GND': 'GND', 'SDI': 'SDA', 'SCK': 'SCL', 'CSB': '+3V3', 'SDO': 'GND'}),
        two('R1', R, '4.7k', 'SDA', '+3V3'), two('R2', R, '4.7k', 'SCL', '+3V3'),
        dict(ref='U6', lib='RF_GPS:NEO-M8N', pins={'VCC': '+3V3', 'GND': 'GND', 'TXD/SPI_MISO': 'RX', 'RXD/SPI_MOSI': 'TX'}),
        dict(ref='J2', lib='Connector_Generic:Conn_01x06', value='Serial', pins={'1': 'GND', '3': '+5V', '4': 'TX', '5': 'RX', '6': 'RESET'}),
        two('R3', R, '10k', 'VIN', 'BATT_SENSE'), two('R4', R, '10k', 'BATT_SENSE', 'GND'),
        two('R5', R, '10k', 'RESET', '+5V'),
        dict(ref='Q1', lib='Transistor_FET:AO3400A', pins={'G': 'FAN_PWM', 'S': 'GND', 'D': 'FAN-'}),
        dict(ref='J3', lib='Connector_Generic:Conn_01x02', value='Fan', pins={'1': '+5V', '2': 'FAN-'}),
        *decoupling(1, '+3V3', 3), *decoupling(4, '+5V', 2), *decoupling(6, 'VIN', 1, '100uF'),
    ]),
    # A radio node on an STM32 with a switching regulator: the rail leaves the
    # chip through an inductor, and a module is found by its part number field.
    'radio-node': dict(title='Radio node', parts=[
        dict(ref='BT1', lib='Device:Battery_Cell', value='18650', pins={'1': '+BATT', '2': 'GND'}),
        dict(ref='U1', lib='Regulator_Switching:TPS62160DSG', pins={'VIN': '+BATT', 'EN': '+BATT', 'SW': 'SW_NODE', 'VOS': '+3V3', 'FB': 'GND', 'AGND': 'GND', 'PGND': 'GND', 'PG': 'PGOOD'}),
        two('L1', 'Device:L', '2.2uH', 'SW_NODE', '+3V3'),
        dict(ref='U2', lib='MCU_ST_STM32F4:STM32F405RGTx', pins={
            'VDD': '+3V3', 'VDDA': '+3V3', 'VBAT': '+3V3', 'VSS': 'GND', 'VSSA': 'GND', 'PA5': 'SPI1_SCK', 'PA6': 'SPI1_MISO', 'PA7': 'SPI1_MOSI', 'PA4': 'RADIO_NSS',
            'PB0': 'RADIO_DIO0', 'PB1': 'RADIO_RST', 'PB13': 'SPI2_SCK', 'PB14': 'SPI2_MISO', 'PB15': 'SPI2_MOSI', 'PB12': 'SD_CS',
            'PA9': 'DEBUG_TX', 'PA10': 'DEBUG_RX', 'PA13': 'SWDIO', 'PA14': 'SWCLK', 'NRST': 'NRST', 'PB6': 'I2C1_SCL', 'PB7': 'I2C1_SDA', 'PB8': 'SERVO_PWM'}),
        dict(ref='U3', lib='RF_Module:RFM95W-868S2', pins={'3.3V': '+3V3', 'GND': 'GND', 'SCK': 'SPI1_SCK', 'MISO': 'SPI1_MISO', 'MOSI': 'SPI1_MOSI', 'NSS': 'RADIO_NSS', 'DIO0': 'RADIO_DIO0', 'RESET': 'RADIO_RST', 'ANT': 'ANT'}),
        dict(ref='AE1', lib='Device:Antenna', value='868 MHz', pins={'1': 'ANT'}),
        dict(ref='J1', lib='Connector:Micro_SD_Card', pins={'VDD': '+3V3', 'VSS': 'GND', 'CLK': 'SPI2_SCK', 'CMD': 'SPI2_MOSI', 'DAT0': 'SPI2_MISO', 'DAT3/CD': 'SD_CS', 'SHIELD': 'GND'}),
        dict(ref='U4', lib='Sensor_Energy:INA219AxD', pins={'VS': '+3V3', 'GND': 'GND', 'SDA': 'I2C1_SDA', 'SCL': 'I2C1_SCL', 'A0': 'GND', 'A1': 'GND', 'IN+': '+BATT', 'IN-': '+BATT'}),
        dict(ref='U5', lib='Connector_Generic:Conn_01x04', value='Pressure sensor', fields={'MPN': 'BNO055'}, pins={'1': '+3V3', '2': 'GND', '3': 'I2C1_SDA', '4': 'I2C1_SCL'}),
        dict(ref='J2', lib='Connector:Conn_ARM_JTAG_SWD_10', value='SWD', pins={'VTref': '+3V3', 'SWDIO/TMS': 'SWDIO', 'SWCLK/TCK': 'SWCLK', '~{RESET}': 'NRST', 'GND': 'GND', 'GNDDetect': 'GND'}),
        dict(ref='J3', lib='Connector_Generic:Conn_01x03', value='Debug UART', pins={'1': 'GND', '2': 'DEBUG_TX', '3': 'DEBUG_RX'}),
        dict(ref='J4', lib='Connector:Conn_01x03_Pin', value='Servo', pins={'1': 'GND', '2': '+BATT', '3': 'SERVO_PWM'}),
        two('R1', R, '4.7k', 'I2C1_SDA', '+3V3'), two('R2', R, '4.7k', 'I2C1_SCL', '+3V3'), *decoupling(1, '+3V3', 6), *decoupling(7, '+BATT', 2, '22uF'),
    ]),
    # What open boards do that the others do not: a boost converter, whose
    # switch pin meets its input through the inductor; Ethernet over RMII with
    # nets named for the controller's MAC; a select line that also runs to a
    # header and a test pad; an oscillator called X1; and references that do
    # not say what a part is (an LED called PWR1, a button BUT1, a FET FET1).
    'ethernet-node': dict(title='Ethernet node', parts=[
        two('BT1', 'Device:Battery_Cell', '3.7V', '+VBAT', 'GND'),
        dict(ref='U1', lib='Regulator_Switching:MT3608', pins={'IN': '+VBAT', 'EN': '+VBAT', 'SW': 'SW_BOOST', 'FB': 'FB_BOOST', 'GND': 'GND'}),
        two('L1', 'Device:L', '22uH', '+VBAT', 'SW_BOOST'),
        dict(ref='D1', lib='Device:D_Schottky', value='SS34', pins={'A': 'SW_BOOST', 'K': '+5V'}),
        two('R1', R, '22k', '+5V', 'FB_BOOST'), two('R2', R, '3k', 'FB_BOOST', 'GND'),
        dict(ref='U2', lib='Regulator_Linear:XC6206PxxxMR', value='XC6206P332MR', pins={'VI': '+5V', 'VO': '+3V3', 'GND': 'GND'}),
        *decoupling(1, '+VBAT', 1, '10uF'), *decoupling(2, '+5V', 1, '22uF'), *decoupling(3, '+3V3', 5),
        dict(ref='U3', lib='RF_Module:ESP32-WROOM-32E', pins={
            'VDD': '+3V3', 'GND': 'GND', 'EN': 'EN', 'IO19': 'EMAC_TXD0', 'IO21': 'EMAC_TX_EN', 'IO22': 'EMAC_TXD1', 'IO25': 'EMAC_RXD0',
            'IO26': 'EMAC_RXD1', 'IO27': 'EMAC_RX_CRS_DV', 'IO23': 'MDC', 'IO18': 'MDIO', 'IO0': 'EMAC_CLK_IN',
            'IO5': 'FLASH_CS', 'IO14': 'SPI_SCK', 'IO13': 'SPI_MOSI', 'IO12': 'SPI_MISO', 'TXD0/IO1': 'U0TXD', 'RXD0/IO3': 'U0RXD',
            'IO2': 'LED_EN', 'IO34': 'VBAT_SENSE'}),
        dict(ref='U4', lib='Interface_Ethernet:LAN8720A', pins={
            'VDDIO': '+3V3', 'VDD1A': '+3V3', 'VDD2A': '+3V3', 'VSS': 'GND', 'TXD0': 'EMAC_TXD0', 'TXD1': 'EMAC_TXD1', 'TXEN': 'EMAC_TX_EN',
            'RXD0/MODE0': 'EMAC_RXD0', 'RXD1/MODE1': 'EMAC_RXD1', 'CRS_DV/MODE2': 'EMAC_RX_CRS_DV', 'MDIO': 'MDIO', 'MDC': 'MDC',
            'XTAL1/CLKIN': 'EMAC_CLK_IN', 'TXP': 'TD+', 'TXN': 'TD-', 'RXP': 'RD+', 'RXN': 'RD-'}),
        dict(ref='X1', lib='Oscillator:ASE-xxxMHz', value='50MHz', pins={'Vdd': '+3V3', 'GND': 'GND', 'EN': '+3V3', 'OUT': 'EMAC_CLK_IN'}),
        dict(ref='J1', lib='Connector:RJ45', pins={'1': 'TD+', '2': 'TD-', '3': 'RD+', '6': 'RD-'}),
        dict(ref='RM1', lib='Device:R_Pack04', value='10k', pins={'R1.1': '+3V3', 'R2.1': '+3V3', 'R3.1': '+3V3', 'R4.1': '+3V3',
            'R1.2': 'MDIO', 'R2.2': 'EMAC_RXD0', 'R3.2': 'EMAC_RXD1', 'R4.2': 'EMAC_RX_CRS_DV'}),
        dict(ref='U5', lib='Memory_Flash:W25Q32JVSS', pins={
            'VCC': '+3V3', 'GND': 'GND', '~{CS}': 'FLASH_CS', 'CLK': 'SPI_SCK', 'DI/IO_{0}': 'SPI_MOSI', 'DO/IO_{1}': 'SPI_MISO'}),
        dict(ref='EXT1', lib='Connector_Generic:Conn_02x05_Odd_Even', value='EXT', pins={
            '1': '+3V3', '2': 'GND', '3': 'U0TXD', '4': 'U0RXD', '5': 'FLASH_CS', '6': 'SPI_SCK', '7': 'SPI_MOSI', '8': 'SPI_MISO', '9': 'EN', '10': '+5V'}),
        dict(ref='P5', lib='Connector_Generic:Conn_01x01', value='FLASH_CS', fields={'Footprint': 'TestPoint:TestPoint_Pad_D1.0mm'}, pins={'1': 'FLASH_CS'}),
        dict(ref='J3', lib='Connector_Generic:Conn_01x01', value='MOUNTING_HOLE', fields={'Footprint': 'MountingHole:MountingHole_3.2mm_M3_Pad'}, pins={'1': 'GND'}),
        two('R3', R, '10k', 'EN', '+3V3'), two('C10', C, '1uF', 'EN', 'GND'),
        dict(ref='BUT1', lib='Switch:SW_Push', value='RESET', pins={'1': 'EN', '2': 'GND'}),
        dict(ref='FET1', lib='Device:Q_PMOS', value='AO3401', pins={'G': 'LED_EN', 'S': '+3V3', 'D': 'LED_SUPPLY'}),
        two('R4', R, '1k', 'LED_SUPPLY', 'LED_A'), dict(ref='PWR1', lib=LED, value='LED/GREEN/0603', pins={'A': 'LED_A', 'K': 'GND'}),
        dict(ref='BAT_SENS_E1', lib='Jumper:SolderJumper_2_Open', value='Opened', pins={'A': '+VBAT', 'B': 'VBAT_DIV'}),
        two('R5', R, '100k', 'VBAT_DIV', 'VBAT_SENSE'), two('R6', R, '100k', 'VBAT_SENSE', 'GND'),
    ]),
}


def tokens(text):
    return re.findall(r'"(?:\\.|[^"\\])*"|[()]|[^\s()]+', text)


def parse(text):
    stack = [[]]
    for token in tokens(text):
        if token == '(':
            stack.append([])
        elif token == ')':
            done = stack.pop()
            stack[-1].append(done)
        else:
            stack[-1].append(token)
    return stack[0][0]


def write(node):
    return node if isinstance(node, str) else '(' + ' '.join(write(x) for x in node) + ')'


quote = lambda s: '"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"'
bare = lambda s: s[1:-1].replace('\\"', '"') if s.startswith('"') else s
named = lambda node, key: [x for x in node if isinstance(x, list) and x and x[0] == key]


class Library:
    def __init__(self, root):
        self.root, self.cache = pathlib.Path(root), {}

    def symbol(self, lib_id):
        lib, name = lib_id.split(':')
        if lib not in self.cache:
            tree = parse((self.root / f'{lib}.kicad_sym').read_text())
            self.cache[lib] = {bare(s[1]): s for s in named(tree, 'symbol')}
        symbols = self.cache[lib]
        if name not in symbols:
            raise SystemExit(f'{lib_id} is not in this KiCad; it has {[n for n in symbols if n[:5] == name[:5]][:12]}')
        symbol = symbols[name]
        parent = named(symbol, 'extends')
        if not parent:
            return symbol
        # A derived symbol shares its parent's drawing and pins, under its own
        # name and properties, as KiCad stores it in a schematic.
        base = symbols[bare(parent[0][1])]
        own = {bare(p[1]): p for p in named(symbol, 'property')}
        flat = ['symbol', quote(name)]
        for part in base[2:]:
            if part[0] == 'property':
                part = own.get(bare(part[1]), part)
            elif part[0] == 'symbol':
                part = ['symbol', quote(bare(part[1]).replace(bare(base[1]), name, 1)), *part[2:]]
            flat.append(part)
        return flat


def pins_of(symbol):
    for unit in named(symbol, 'symbol'):
        number = int(bare(unit[1]).rsplit('_', 2)[1])
        for pin in named(unit, 'pin'):
            x, y = map(float, named(pin, 'at')[0][1:3])
            yield number, bare(named(pin, 'number')[0][1]), bare(named(pin, 'name')[0][1]), x, y


def schematic(name, board, library):
    identity = lambda key: str(uuid.uuid5(uuid.NAMESPACE_URL, f'schematica-fixture/{name}/{key}'))
    root, used, placed, labels = identity('root'), {}, [], []
    for index, part in enumerate(board['parts']):
        symbol = library.symbol(part['lib'])
        used[part['lib']] = ['symbol', quote(part['lib']), *symbol[2:]]
        pins = list(pins_of(symbol))
        ox, oy = 101.6 + (index % 8) * 101.6, 101.6 + (index // 8) * 152.4
        names = {n for _, n, _, _, _ in pins} | {n for _, _, n, _, _ in pins}
        unknown = set(part['pins']) - names
        if unknown:
            raise SystemExit(f"{part['ref']} {part['lib']}: no pin {sorted(unknown)}; it has {sorted(names)}")
        properties = {bare(p[1]): bare(p[2]) for p in named(symbol, 'property')}
        values = {'Reference': part['ref'], 'Value': part.get('value', properties.get('Value', '')), 'Footprint': properties.get('Footprint', ''),
                  'Datasheet': properties.get('Datasheet', ''), 'Description': properties.get('Description', ''), **part.get('fields', {})}
        for unit in sorted({u for u, *_ in pins if u} or {1}):
            y0 = oy + (unit - 1) * 76.2
            placed.append(['symbol', ['lib_id', quote(part['lib'])], ['at', f'{ox:g}', f'{y0:g}', '0'], ['unit', str(unit)], ['in_bom', 'yes'], ['on_board', 'yes'], ['dnp', 'no'],
                ['uuid', quote(identity(f"{part['ref']}/{unit}"))],
                *[['property', quote(k), quote(v), ['at', f'{ox:g}', f'{y0:g}', '0'], ['effects', ['font', ['size', '1.27', '1.27']]]] for k, v in values.items()],
                ['instances', ['project', quote(name), ['path', quote(f'/{root}'), ['reference', quote(part['ref'])], ['unit', str(unit)]]]]])
        seen = set()
        for unit, number, pin, x, y in pins:
            net = part['pins'].get(number, part['pins'].get(pin))
            spot = (ox + x, oy + (max(unit, 1) - 1) * 76.2 - y)
            if net and spot not in seen:
                seen.add(spot)
                labels.append(['global_label', quote(net), ['shape', 'passive'], ['at', f'{spot[0]:g}', f'{spot[1]:g}', '0'], ['effects', ['font', ['size', '1.27', '1.27']]],
                    ['uuid', quote(identity(f"{part['ref']}/{number}/label"))]])
    return write(['kicad_sch', ['version', '20250114'], ['generator', '"schematica-fixtures"'], ['generator_version', '"9.0"'], ['uuid', quote(root)], ['paper', '"A0"'],
        ['title_block', ['title', quote(board['title'])]], ['lib_symbols', *used.values()], *labels, *placed, ['sheet_instances', ['path', '"/"', ['page', '"1"']]]])


def clean(text):
    # The export records where and when it was made; neither belongs in a repository.
    text = re.sub(r'(<source>)[^<]*?([^/<]+</source>)', r'\1/boards/\2', text)
    text = re.sub(r'(\(source ")[^"]*?([^/"]+"\))', r'\1/boards/\2', text)
    text = re.sub(r'"[^"]*/([^"/]+\.kicad_sch")', r'"\1', re.sub(r'\(source "/boards/', '(source "@', text)).replace('(source "@', '(source "/boards/')
    text = re.sub(r'<date>[^<]*</date>', '<date>2026-12-14T00:00:00+0000</date>', text)
    text = re.sub(r'\(date "[^"]*"\)', '(date "2026-12-14T00:00:00+0000")', text)
    text = re.sub(r'(<library logical="[^"]*">\s*<uri>)[^<]*(</uri>)', r'\1\2', text)
    return re.sub(r'(\(uri ")[^"]*("\))', r'\1\2', text)


def main():
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument('--symbols', required=True, help="KiCad's symbols folder")
    options.add_argument('--kicad-cli', default='kicad-cli')
    args = options.parse_args()
    library = Library(args.symbols)
    with tempfile.TemporaryDirectory() as folder:
        for name, board in BOARDS.items():
            sheet = pathlib.Path(folder) / f'{name}.kicad_sch'
            sheet.write_text(schematic(name, board, library))
            for form, suffix in (('kicadxml', 'xml'), ('kicadsexpr', 'net')):
                out = pathlib.Path(folder) / f'{name}.{suffix}'
                subprocess.run([args.kicad_cli, 'sch', 'export', 'netlist', '--format', form, '--output', str(out), str(sheet)], check=True, stdout=subprocess.DEVNULL)
                # The second format is kept for one board: it carries the same facts.
                if suffix == 'xml' or name == 'field-logger':
                    (HERE / out.name).write_text(clean(out.read_text()))
                    print('wrote', out.name)


if __name__ == '__main__':
    sys.exit(main())

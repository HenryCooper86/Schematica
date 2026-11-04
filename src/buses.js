// Bus types: the label chip on a wire shows `short`; `flows` says whether the
// traffic animation applies (ground carries no signal). Every bus draws with
// the same net_draw slate stroke — the chip is what tells them apart.
// Topology: a `shared` bus is multi-drop, so one port carries any number of
// wires; `untyped` buses (process flow, relationships) connect anything; the
// rest are point-to-point for the assistant's edits. `exclusive` marks the
// links whose physical layer has exactly two ends (a UART pair, a USB or
// camera link), where the design rules warn about a second wire on a port -
// Ethernet and SPI stay quiet because diagrams draw a switch port or a chip
// select bank as one port.
export const BUSES = {
  power: { name: 'Power', short: 'PWR', flows: true, shared: true },
  gnd:   { name: 'Ground', short: 'GND', flows: false, shared: true },
  i2c:   { name: 'I2C', short: 'I2C', flows: true, shared: true },
  spi:   { name: 'SPI', short: 'SPI', flows: true },
  uart:  { name: 'UART', short: 'UART', flows: true, exclusive: true },
  can:   { name: 'CAN', short: 'CAN', flows: true, shared: true },
  usb:   { name: 'USB', short: 'USB', flows: true, exclusive: true },
  eth:   { name: 'Ethernet', short: 'ETH', flows: true },
  gpio:  { name: 'GPIO', short: 'GPIO', flows: true },
  pwm:   { name: 'PWM', short: 'PWM', flows: true },
  adc:   { name: 'ADC / analog', short: 'ADC', flows: true },
  rf:    { name: 'RF', short: 'RF', flows: true },
  // Camera links, vehicle networks, and serial servo buses.
  mipi:  { name: 'MIPI CSI-2', short: 'CSI', flows: true, exclusive: true },
  gmsl:  { name: 'GMSL / FPD-Link', short: 'GMSL', flows: true, exclusive: true },
  canfd: { name: 'CAN FD', short: 'CAN FD', flows: true, shared: true },
  t1:    { name: 'Automotive Ethernet (T1)', short: 'T1', flows: true, exclusive: true },
  rs485: { name: 'RS-485 / serial servo', short: 'RS485', flows: true, shared: true },
  // Untyped connections for process-flow steps and threat / network relationships.
  // `silent`: an unlabeled wire shows no pill (the code would say nothing).
  flow:  { name: 'Flow', short: 'FLOW', flows: true, silent: true, untyped: true },
  link:  { name: 'Link / relationship', short: 'LINK', flows: true, silent: true, untyped: true },
};

export const BUS_ORDER = [
  'power', 'gnd', 'i2c', 'spi', 'uart', 'can', 'canfd', 'usb', 'eth', 't1', 'gpio', 'pwm', 'adc', 'rf',
  'mipi', 'gmsl', 'rs485', 'flow', 'link',
];

export const DEFAULT_BUS = 'gpio';

const busesWhere = (flag) => new Set(Object.keys(BUSES).filter((id) => BUSES[id][flag]));
export const SHARED_BUSES = busesWhere('shared');
export const UNTYPED_BUSES = busesWhere('untyped');
export const EXCLUSIVE_BUSES = busesWhere('exclusive');

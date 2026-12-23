// A board from text: a Mermaid flowchart or mind map, or an indented list.
// The text names things and says nothing about pins, so each name is matched
// to a catalogue part and each line to a bus, and whatever had to be guessed
// is reported with the board for a person to correct before it is added.
// Pure: no DOM. src/ui/text-import-ui.js shows the proposal.
import { parseMermaid, looksLikeMermaid, labelLines } from './mermaid.js';
import { PARTS } from './palette.js';
import { BUSES, UNTYPED_BUSES } from './buses.js';
import { nodePart } from './rdk/profiles.js';
import { recognise } from './kicad-parts.js';
import { facePorts } from './ai/ops.js';
import { proposeTidy } from './tidy.js';
import { newDoc, uid } from './state.js';
import { MAX_TEXT } from './serialize.js';
import { nodeSize, contentBounds, snap } from './geometry.js';
import { ZONE_PAD } from './ai/layout.js';
import { tr, trd } from './i18n.js';

export const MAX_SOURCE = 200_000;
export const MAX_ITEMS = 400;
export const FALLBACK = 'generic';
// Parts with no port cannot take the connection a text asks for.
export const TEXT_KINDS = Object.values(PARTS).filter((p) => p.ports.length && p.kind !== 'rdksoftware').map((p) => p.kind);

// ---- Names ----

// What people call things in a diagram. The first match wins, so a product
// stands before the plain word it would otherwise be read as ("API gateway"
// before "API", "load balancer" before "server").
const NAMES = [
  ['threatactor', /\b(attacker|adversary|threat actor|hacker)\b|攻击者/i], ['apigateway', /\bapi[ -]?(gateway|gw)\b|\bkong\b|API ?网关/i],
  ['loadbalancer', /\bload[ -]?balancer\b|\b(alb|nlb|elb|haproxy)\b|负载均衡/i], ['waf', /\bwaf\b/i], ['firewall', /\bfirewall\b|\bngfw\b|防火墙/i],
  ['vpn', /\bvpn\b|\bwireguard\b/i], ['cdn', /\bcdn\b|\bcloudflare\b|\bcloudfront\b|\bakamai\b/i], ['siem', /\bsiem\b|\bsplunk\b/i], ['idsips', /\b(ids|ips)\b|\bsuricata\b/i],
  ['cache', /\bcache\b|\bredis\b|\bmemcached\b|缓存/i], ['queue', /\b(queue|kafka|rabbitmq|sqs|nats|message bus|event bus)\b|消息队列/i],
  ['database', /\b(database|db|postgres(ql)?|mysql|mariadb|mongo(db)?|sqlite|dynamodb|elasticsearch|influxdb|sql|rds)\b|数据库/i],
  ['secretstore', /\b(vault|secrets?( store| manager)?)\b/i], ['kubernetes', /\b(kubernetes|k8s)\b/i], ['container', /\b(docker|container)\b|容器/i],
  ['mailserver', /\b(mail|smtp) ?server\b/i], ['dnsserver', /\bdns\b/i], ['backupserver', /\bbackup\b/i],
  ['webserver', /\b(web ?server|nginx|apache|front[ -]?end|website|web ?app)\b|前端/i], ['appserver', /\b(app(lication)? ?server|back[ -]?end|api|micro ?service)\b|后端/i],
  ['proxy', /\bproxy\b|代理/i], ['cloud', /\b(cloud|aws|azure|gcp|mqtt|broker)\b|云/i], ['internet', /\binternet\b|互联网/i],
  ['accesspoint', /\baccess point\b|\bwi-?fi ap\b/i], ['router', /\brouter\b|路由器/i], ['switch', /\b(network|ethernet|core|l[23]) switch\b|^switch$|交换机/i],
  ['mobile', /\b(mobile|phone|ios|android) ?app\b|手机应用/i], ['phone', /\b(smart)?phone\b|手机/i], ['laptop', /\blaptop\b/i], ['workstation', /\bworkstation\b/i], ['hostpc', /\b(pc|desktop|host computer)\b/i],
  ['mcu', /\b(mcu|microcontroller|arduino|micro:bit)\b|单片机|微控制器/i], ['sbc', /\b(raspberry ?pi|jetson|beaglebone|sbc|single[ -]board)\b/i], ['fpga', /\bfpga\b/i],
  ['mipicam', /\b(mipi|csi) camera\b/i], ['depthcam', /\bdepth camera\b/i], ['cctv', /\b(ip camera|cctv)\b/i], ['camera', /\bcamera\b|摄像头/i],
  ['temp', /\b(temp(erature)?|humidity)( sensor)?\b|温度|湿度/i], ['imu', /\b(imu|accelerometer|gyro(scope)?)\b/i], ['gps', /\b(gps|gnss)\b/i], ['lidar', /\blidar\b/i], ['radar', /\bradar\b/i], ['ultrasonic', /\bultrasonic\b/i], ['tof', /\b(tof|time[ -]of[ -]flight)\b/i],
  ['stepper', /\bstepper\b/i], ['servo', /\bservo\b/i], ['motor', /\bmotor\b|电机/i], ['relay', /\brelay\b|继电器/i], ['display', /\b(display|oled|lcd|screen)\b|显示屏/i], ['buzzer', /\b(buzzer|speaker)\b/i], ['led', /\bleds?\b/i],
  ['charger', /\bcharger\b/i], ['battery', /\b(battery|li-?po|18650)\b|电池/i], ['regulator', /\b(regulator|ldo|buck|boost|dc[-/ ]?dc)\b|稳压/i], ['solar', /\bsolar\b/i], ['jack', /\b(power jack|dc in)\b/i],
  ['lora', /\blora(wan)?\b/i], ['cellular', /\b(lte|4g|5g|cellular|modem)\b/i], ['cantrx', /\bcan (transceiver|phy)\b/i], ['ethphy', /\bethernet phy\b/i], ['wifi', /\b(wi-?fi|ble|bluetooth)\b/i], ['usbport', /\busb([ -]?c)? ?(port|connector|socket)\b/i], ['antenna', /\bantenna\b|天线/i],
  ['eeprom', /\b(eeprom|flash)\b/i], ['sdcard', /\b(micro ?)?sd ?card\b/i], ['rtc', /\brtc\b/i], ['gateway', /\bgateway\b|网关/i], ['sensor', /\bsensors?\b|传感器/i],
  ['person', /\b(users?|customers?|admins?|operators?|people|person|clients?)\b|用户/i], ['server', /\bservers?\b|\bhost\b|服务器/i], ['daemon', /\b(service|daemon|worker|scheduler)\b|服务/i],
];
const SHAPED = { store: 'database', choice: 'decision', pill: 'startend', io: 'dataio', sub: 'predefined', hex: 'preparation', round: 'connector', doc: 'document', manual: 'manualinput' };
const VAGUE = new Set(['flow', 'threats']);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A catalogue name inside the label, the longest one: "Edge gateway 2".
function byCatalogue(label) {
  let best = null, size = 2;
  for (const kind of TEXT_KINDS) {
    const part = PARTS[kind];
    if (VAGUE.has(part.category)) continue;
    for (const name of new Set([part.name, trd(part.name)])) {
      const hit = /[^\x00-\x7f]/.test(name) ? label.includes(name) : name.length > size && new RegExp(`(^|\\W)${escapeRe(name)}(\\W|$)`, 'i').test(label);
      if (hit && name.length >= size) { best = kind; size = name.length; }
    }
  }
  return best;
}
// A part number says what a chip is; a short word such as "EC2" does not.
function byNumber(lines) {
  for (const token of lines.join(' ').split(/[\s,;()/]+/)) {
    if (token.length < 5 || !/\d/.test(token) || !/^[A-Za-z]/.test(token)) continue;
    const found = recognise({ ref: 'U1', value: token });
    if (found.role === 'block' && (found.why === 'number' || found.why === 'datasheet') && TEXT_KINDS.includes(found.kind)) return { kind: found.kind, number: token };
  }
  return null;
}

// { kind, why, number? }: `why` is 'number', 'name', 'shape' or 'unknown'.
export function matchPart(lines, shape = 'box') {
  const number = byNumber(lines);
  if (number) return { ...number, why: 'number' };
  for (const line of lines) {
    const kind = NAMES.find(([, pattern]) => pattern.test(line))?.[0] || byCatalogue(line);
    if (kind) return { kind, why: 'name' };
  }
  return SHAPED[shape] ? { kind: SHAPED[shape], why: 'shape' } : { kind: FALLBACK, why: 'unknown' };
}

// ---- Connections ----

const BUS_WORDS = [
  ['i2c', /\bI[2²]C\b/i], ['spi', /\bQ?SPI\b/i], ['uart', /\b(UART|RS-?232|serial|TXD?\/RXD?)\b/i], ['canfd', /\bCAN[ -]?FD\b/i], ['can', /\bCAN( bus)?\b/], ['usb', /\bUSB\b/i], ['rs485', /\b(RS-?485|modbus rtu)\b/i],
  ['gmsl', /\b(GMSL|FPD-?Link)\b/i], ['mipi', /\b(MIPI|CSI(-2)?)\b/i], ['t1', /\b100(0)?BASE-T1\b/i], ['pwm', /\bPWM\b/i], ['adc', /\b(ADC|analog(ue)?)\b/i], ['gnd', /\b(GND|ground)\b/i],
  ['power', /\b(power|supply|VCC|VDD|VBUS|VBAT|PWR|\d+(\.\d+)?\s?V|\d+V\d+)\b/i], ['gpio', /\b(GPIO|interrupt|IRQ)\b/i], ['rf', /\b(RF|BLE|bluetooth|LoRa(WAN)?|wi-?fi|antenna)\b/i],
  ['eth', /\b(ethernet|ETH|LAN|HTTPS?|TCP|UDP|TLS|REST|gRPC|SQL|MQTTS?|AMQP|SSH|SMTP|IMAP|DNS|RTSP|websockets?|IP)\b/i],
];
const SUPPLIES = new Set(['power', 'gnd']);

// The bus of a connection and, when more than one would do, the choice left
// to a person. A plain link joins anything and claims nothing.
function busFor(a, b, label, related) {
  const pa = nodePart(a), pb = nodePart(b), on = (part, bus) => part.ports.some((p) => p.bus === bus && !p.unsupported);
  const shared = Object.keys(BUSES).filter((bus) => on(pa, bus) && on(pb, bus));
  const signals = shared.filter((bus) => !SUPPLIES.has(bus) && !UNTYPED_BUSES.has(bus));
  const options = [...signals, ...shared.filter((bus) => SUPPLIES.has(bus))];
  const said = BUS_WORDS.filter(([, pattern]) => pattern.test(label)).map(([bus]) => bus);
  const named = said.find((bus) => shared.includes(bus));
  if (named) return { bus: named, options, clear: true };
  const flow = pa.category === 'flow' && pb.category === 'flow';
  if (flow || shared.includes('link')) return { bus: flow ? 'flow' : 'link', options, clear: true };
  // A branch of a mind map relates two things, and a box nobody has named yet
  // has no bus of its own to go by.
  if (related || a.kind === FALLBACK || b.kind === FALLBACK) return { bus: 'link', options, clear: true };
  // The words name a bus these two parts do not both have.
  if (said.length) return { bus: 'link', options, clear: !signals.length };
  if ((pa.category === 'power' || pb.category === 'power') && shared.includes('power')) return { bus: 'power', options, clear: true };
  if (signals.length === 1) return { bus: signals[0], options, clear: true };
  return { bus: 'link', options, clear: !signals.length };
}

// A free pin of the bus, or one already used when there is no other: a text
// often draws several lines to a server's one network port.
function portFor(node, bus, used) {
  const all = nodePart(node).ports.filter((p) => !p.unsupported), ports = all.filter((p) => p.bus === bus);
  const pick = ports.find((p) => !used.has(`${node.id} ${p.id}`)) || ports[0] || all.find((p) => p.side === 'right') || all[0];
  used.add(`${node.id} ${pick.id}`);
  return pick.id;
}

// ---- Reading ----

const ARROW = /\s*(<-{1,2}>|<=>|↔|-{1,2}>|=>|→|⟶)\s*/;
const plain = (text) => text.replace(/^(\*\*|__)([\s\S]*)\1$/, '$2').replace(/\\([\\`*_[\]<>#|~])/g, '$1').trim();

// An indented or bulleted list. A line with an arrow connects two names:
// "MCU -> Sensor: I2C". Under a part, "I2C → Sensor" (the way the outline is
// copied) connects that part.
function readList(text) {
  let title = '';
  const rows = [], links = [], open = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim() || /^\s*(```|~~~|---+\s*$)/.test(line)) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading && !title && !rows.length) { title = plain(heading[1]); continue; }
    const m = /^(\s*)(?:[-*+•]\s+|\d+[.)]\s+)?([\s\S]*?)\s*$/.exec(heading ? heading[1] : line);
    const depth = m[1].replace(/\t/g, '    ').length;
    const arrow = ARROW.exec(m[2]);
    while (open.length && open.at(-1).depth >= depth) open.pop();
    if (arrow) {
      const left = plain(m[2].slice(0, arrow.index)), [, right, label = ''] = /^([\s\S]*?)(?:\s*[:：]\s*([\s\S]*))?$/.exec(m[2].slice(arrow.index + arrow[0].length));
      const both = arrow[1].startsWith('<') || arrow[1] === '↔';
      links.push({ left, right: plain(right), label: plain(label), arrow: both ? 'both' : 'fwd', owner: open.at(-1) || null });
      continue;
    }
    const detail = /^([\s\S]*\S)\s*\(([^()]*)\)$/.exec(m[2]);
    const row = { depth, lines: labelLines(plain(detail ? detail[1] : m[2])) };
    if (detail) row.detail = plain(detail[2]);
    if (!row.lines.length) continue;
    rows.push(row); open.push(row);
  }
  return { title, tree: true, rows, links, edges: [], unread: [], toGroup: 0 };
}

// Rows of a list as groups, nodes and edges. `nesting` says what indentation
// means: 'zones' puts the inner items inside the outer one, 'links' connects
// them, as a mind map does.
function growTree(read, nesting) {
  const groups = [], nodes = [], edges = [], stack = [];
  read.rows.forEach((row, i) => {
    while (stack.length && stack.at(-1).depth >= row.depth) stack.pop();
    const parent = stack.at(-1) || null, holds = nesting === 'zones' && read.rows[i + 1]?.depth > row.depth;
    const own = { depth: row.depth, id: `${holds ? 'g' : 'n'}${i}`, holds };
    if (holds) groups.push({ id: own.id, label: row.lines.join(' '), parent: parent?.id || null });
    else {
      nodes.push({ id: own.id, lines: row.detail ? [...row.lines, row.detail] : row.lines, shape: 'box', group: parent?.holds ? parent.id : null });
      if (parent && !parent.holds) edges.push({ from: parent.id, to: own.id, label: '', arrow: null, dashed: false, branch: true });
    }
    row.id = holds ? null : own.id;
    stack.push(own);
  });
  const key = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim(), named = new Map();
  for (const n of nodes) for (const name of [n.lines[0], n.lines.length > 1 ? `${n.lines[0]} (${n.lines[1]})` : n.lines[0]]) if (!named.has(key(name))) named.set(key(name), n.id);
  const find = (text) => {
    const k = key(text);
    if (!named.has(k)) { const id = `n+${named.size}`; nodes.push({ id, lines: labelLines(text), shape: 'box', group: null }); named.set(k, id); }
    return named.get(k);
  };
  const seen = new Set();
  let toGroup = 0;
  for (const link of read.links || []) {
    if (!link.right) continue;
    // "I2C → Sensor" under a part, or a line that starts with its arrow.
    const outlined = link.owner?.id && (!link.left || (!named.has(key(link.left)) && BUS_WORDS.some(([, p]) => p.test(link.left)) || Object.values(BUSES).some((b) => link.left.startsWith(b.short))));
    if ((!link.left && !outlined) || [link.left, link.right].some((t) => t && !named.has(key(t)) && groups.some((g) => key(g.label) === key(t)))) { toGroup++; continue; }
    const from = outlined ? link.owner.id : find(link.left), to = find(link.right);
    if (outlined) {
      // The outline lists each connection under both of its parts.
      const pair = [from, to].sort().join(' ') + ' ' + key(link.left);
      if (seen.has(pair)) { seen.delete(pair); continue; }
      seen.add(pair);
    }
    edges.push({ from, to, label: link.label || (outlined ? link.left : ''), arrow: outlined ? null : link.arrow, dashed: false });
  }
  return { ...read, groups, nodes, edges, toGroup };
}

export const readText = (text) => (looksLikeMermaid(text) || /^\s*(```|~~~)\s*mermaid/.test(text) || /^\s*(sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|gitGraph|C4\w+|architecture-beta|block-beta|timeline|quadrantChart|sankey-beta)\b/.test(text)
  ? parseMermaid(text) : readList(text));

// ---- The proposal ----

// Zones are frames around their parts, so the first placing only has to put
// every part inside the right frames; tidying then lays the board out.
function place(doc, groups, homes) {
  const children = new Map([[null, []]]);
  for (const g of groups) children.set(g.id, []);
  for (const node of doc.nodes) children.get(homes.get(node.id) ?? null).push({ node });
  for (const g of groups) children.get(g.parent).push({ group: g });
  const lay = (id, x, y) => {
    let right = x + 160, bottom = y;
    for (const child of children.get(id)) {
      let size;
      if (child.node) { child.node.x = snap(x); child.node.y = snap(y); size = nodeSize(child.node); }
      else {
        const zone = child.group.zone, inner = lay(child.group.id, x + ZONE_PAD, y + ZONE_PAD + 8);
        zone.x = snap(x) - 4; zone.y = snap(y) - 4;
        zone.w = Math.ceil((inner.right + ZONE_PAD - zone.x) / 8) * 8; zone.h = Math.ceil((inner.bottom + ZONE_PAD - zone.y) / 8) * 8;
        size = zone;
      }
      right = Math.max(right, x + size.w); bottom = y + size.h; y += size.h + 72;
    }
    return { right, bottom: Math.max(bottom, y - 72) };
  };
  lay(null, 40, 40);
}

// { doc, parts: [{ id, name, kind, why }], connections: [{ key, wire, from,
//   to, label, bus, options, clear }], notes, tree }
// `kinds` and `buses` hold a person's corrections, by part and connection key.
export function proposeText(text, { nesting = null, kinds = new Map(), buses = new Map() } = {}) {
  if (text.length > MAX_SOURCE) throw new Error(tr('The text is too long: the limit is {n} characters.', { n: MAX_SOURCE }));
  let read = readText(text);
  const tree = read.tree;
  if (tree) read = growTree(read, nesting || (read.links ? 'zones' : 'links'));
  if (!read.nodes.length) throw new Error(tr('No parts were found in the text.'));
  if (read.nodes.length > MAX_ITEMS || read.groups.length > MAX_ITEMS || read.edges.length > MAX_ITEMS * 3) throw new Error(tr('The text describes too much for one board: the limit is {n} parts.', { n: MAX_ITEMS }));

  const doc = newDoc((read.title || '').slice(0, 200)), nodes = new Map(), homes = new Map(), parts = [], notes = [];
  for (const g of read.groups) {
    g.zone = { id: uid('z'), x: 0, y: 0, w: 0, h: 0, label: g.label.slice(0, MAX_TEXT), color: '#4a90d9' };
    doc.zones.push(g.zone);
  }
  const matched = read.nodes.map((n) => { const lines = n.lines.length ? n.lines : [n.id]; return { n, lines, ...matchPart(lines, n.shape) }; });
  // A flowchart is steps, not equipment: its plain boxes are processes, and a
  // word such as "user" in one does not make it a person.
  const steps = matched.some((m) => m.n.shape === 'choice') && !matched.some((m) => m.why === 'number');
  for (const m of matched) {
    if (steps && m.n.shape !== 'store') { m.kind = SHAPED[m.n.shape] || 'process'; m.why = 'shape'; }
    const chosen = kinds.get(m.n.id);
    if (chosen && TEXT_KINDS.includes(chosen)) { m.kind = chosen; m.why = 'chosen'; }
    const [label, ...more] = m.lines, id = uid('n');
    const node = { id, kind: m.kind, x: 0, y: 0, label: label.slice(0, MAX_TEXT), sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [] };
    // The second line of a label is a part number when it reads as one.
    if (more.length) { if (m.number || more.join(' ').length <= 40) node.sublabel = more.join(' '); else node.notes = more.join('\n').slice(0, MAX_TEXT); }
    else if (m.number) node.sublabel = m.number;
    doc.nodes.push(node); nodes.set(m.n.id, node); homes.set(id, m.n.group);
    parts.push({ key: m.n.id, id, name: label, kind: m.kind, why: m.why });
  }

  const used = new Set(), connections = [];
  let selves = 0;
  read.edges.forEach((e, i) => {
    const a = nodes.get(e.from), b = nodes.get(e.to);
    if (a === b) { selves++; return; }
    const found = busFor(a, b, e.label, tree && e.branch), key = `${e.from} ${e.to} ${i}`, chosen = buses.get(key);
    const bus = chosen && (found.options.includes(chosen) || chosen === 'link') ? chosen : found.bus;
    const word = e.label.trim(), only = [BUSES[bus].short, BUSES[bus].name, bus].some((name) => name.toLowerCase() === word.toLowerCase());
    // "I2C 0x76" beside an I2C pill needs its bus only once.
    const label = only ? '' : word.toUpperCase().startsWith(`${BUSES[bus].short} `) ? word.slice(BUSES[bus].short.length + 1) : word;
    const wire = { id: uid('w'), bus, from: { node: a.id, port: portFor(a, bus, used) }, to: { node: b.id, port: portFor(b, bus, used) },
      label: label.slice(0, MAX_TEXT), arrow: e.arrow, style: e.dashed ? 'dashed' : null, flow: null };
    doc.wires.push(wire);
    connections.push({ key, wire: wire.id, from: a.label, to: b.label, label: word, bus, options: found.options, clear: found.clear, chosen: chosen !== undefined });
  });
  if (selves) notes.push(tr('Lines from a part to itself were left out: {n}.', { n: selves }));
  if (read.toGroup) notes.push(tr('Lines to or from a whole group were left out, because a connection needs a part at each end: {n}.', { n: read.toGroup }));
  if (read.unread.length) notes.push(tr('Lines that could not be read: {list}', { list: read.unread.slice(0, 5).join(' · ') + (read.unread.length > 5 ? ' …' : '') }));

  place(doc, read.groups, homes);
  const laid = proposeTidy(doc).doc || doc;
  facePorts(laid, laid.wires.map((w) => w.id));
  return { doc: laid, parts, connections, notes, tree, nesting: tree ? nesting || (read.links ? 'zones' : 'links') : null };
}

// Adds the proposal beside what the board holds, as one undo step, and
// returns the new items. An untitled empty board takes the text's title.
export function addProposal(store, proposal) {
  const added = structuredClone(proposal.doc), items = [...added.zones, ...added.nodes];
  store.apply((doc) => {
    const empty = !doc.nodes.length && !doc.zones.length && !doc.notes.length;
    if (!empty) {
      const here = contentBounds(doc), there = contentBounds(added);
      const dx = snap(here.x - there.x), dy = snap(here.y + here.h + 96 - there.y);
      for (const item of items) { item.x += dx; item.y += dy; }
    } else if (added.title) doc.title = added.title;
    doc.zones.push(...added.zones); doc.nodes.push(...added.nodes); doc.wires.push(...added.wires);
  });
  return items.map((i) => i.id);
}

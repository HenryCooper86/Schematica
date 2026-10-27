// CVE explainer example boards: published vulnerabilities drawn as attack
// chains, each one a different shape so the gallery shows the range of what
// the CVE explainer feature (src/cve-explainer.js) produces. All are
// illustrations of published, already-patched records, not assessments of a
// real system; nothing in them was run or tested. Each board carries a
// `threatactor` (adversary) and at least one `victim`, a `vulnerability`
// card with the CVE/CVSS/affected fields, impact cards, a fix note, and a
// four-chapter guided story (stops live in src/example-stories.js).
export const CVE_EXAMPLES = [
  {
    id: 'cve-heartbleed',
    name: 'CVE Explainer: Heartbleed (CVE-2014-0160)',
    group: 'Security',
    doc: {
      schema: 4, title: 'Heartbleed on a TLS Service',
      nodes: [
        { id: 'atk', kind: 'threatactor', x: 60, y: 150, label: 'Remote attacker', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { type: 'unknown', origin: '198.51.100.9', severity: 'high' }, disposition: 'adversary' },
        { id: 'req', kind: 'payload', x: 270, y: 150, label: 'Malformed heartbeat', sublabel: 'claims 64 KB, sends 1 byte', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { delivery: 'TLS heartbeat', content: 'length field » payload' } },
        { id: 'srv', kind: 'server', x: 660, y: 150, label: 'HTTPS server', sublabel: 'OpenSSL 1.0.1f', color: null, addr: '', rail: '', notes: 'The heartbeat handler trusts the client-supplied length and copies that many bytes back.', status: null, flags: [], disposition: 'victim' },
        { id: 'mem', kind: 'memorydump', x: 660, y: 450, label: 'Adjacent process memory', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { content: 'whatever sat next to the heartbeat buffer' } },
        { id: 'vuln', kind: 'vulnerability', x: 420, y: 470, label: 'Heartbleed', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { cve: 'CVE-2014-0160', cvss: '7.5', affected: 'OpenSSL 1.0.1 to 1.0.1f', severity: 'high' } },
        { id: 'leak', kind: 'dataleak', x: 960, y: 440, label: 'Private keys & session cookies', sublabel: 'confidentiality', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { channel: 'TLS heartbeat reply', data: 'keys, credentials, cookies', severity: 'high' } },
      ],
      wires: [
        { id: 'w1', bus: 'link', from: { node: 'atk', port: 'e' }, to: { node: 'req', port: 'w' }, label: 'sends', arrow: 'fwd', style: null, flow: null },
        { id: 'w2', bus: 'link', from: { node: 'req', port: 'e' }, to: { node: 'srv', port: 'net' }, label: 'oversized length', arrow: 'fwd', style: null, flow: null },
        { id: 'w3', bus: 'link', from: { node: 'srv', port: 'net' }, to: { node: 'mem', port: 'n' }, label: 'reads past the buffer', arrow: 'fwd', style: null, flow: null },
        { id: 'w4', bus: 'link', from: { node: 'mem', port: 'e' }, to: { node: 'leak', port: 'w' }, label: 'contains', arrow: 'fwd', style: null, flow: null },
        { id: 'w5', bus: 'link', from: { node: 'leak', port: 'n' }, to: { node: 'atk', port: 'e' }, label: 'returned to the attacker', arrow: 'fwd', style: null, flow: null },
        { id: 'w6', bus: 'link', from: { node: 'vuln', port: 'n' }, to: { node: 'srv', port: 'net' }, label: 'affects', arrow: null, style: 'dashed', flow: null },
      ],
      zones: [
        { id: 'z1', x: 30, y: 90, w: 470, h: 210, label: 'Internet (attacker controlled)', color: '#f87171' },
        { id: 'z2', x: 600, y: 90, w: 540, h: 510, label: 'TLS service', color: '#38bdf8' },
      ],
      notes: [
        { id: 't1', x: 30, y: 470, text: 'Fix: upgrade to OpenSSL 1.0.1g or later, then revoke and reissue the certificate and rotate every session and password that was live. An illustration of a published CVE, not an assessment of a real system; nothing was run or tested.' },
      ],
      journey: [
        { id: 'j1', label: 'Crafted heartbeat', view: { cx: 300, cy: 190, zoom: 1.05 }, caption: 'An attacker sends a TLS heartbeat whose length field claims far more data than the request actually carries.' },
        { id: 'j2', label: 'The over-read', view: { cx: 560, cy: 320, zoom: 0.85 }, caption: 'OpenSSL trusts the length and copies that many bytes from memory next to the request buffer.' },
        { id: 'j3', label: 'What leaks', view: { cx: 800, cy: 440, zoom: 0.9 }, caption: 'The reply hands back whatever was in that memory: private keys, session cookies, passwords.' },
        { id: 'j4', label: 'Fix', view: { cx: 500, cy: 470, zoom: 0.9 }, caption: 'Patching stops the over-read, but anything exposed must be treated as compromised: reissue keys, rotate sessions.' },
      ],
    },
  },
  {
    id: 'cve-spring4shell',
    name: 'CVE Explainer: Spring4Shell (CVE-2022-22965)',
    group: 'Security',
    doc: {
      schema: 4, title: 'Spring4Shell on a Web App',
      nodes: [
        { id: 'atk', kind: 'threatactor', x: 60, y: 150, label: 'Remote attacker', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { type: 'unknown', origin: '198.51.100.23', severity: 'critical' }, disposition: 'adversary' },
        { id: 'req', kind: 'httprequest', x: 250, y: 146, label: 'Crafted data-binding request', sublabel: 'class.module.classLoader...', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { method: 'POST', path: '/handler' } },
        { id: 'app', kind: 'webserver', x: 700, y: 150, label: 'Spring MVC on Tomcat', sublabel: 'Spring 5.3.17 · JDK 11', color: null, addr: '', rail: '', notes: 'Binds request parameters straight onto a Java bean, reaching the class loader.', status: null, flags: [], disposition: 'victim' },
        { id: 'shell', kind: 'payload', x: 680, y: 430, label: 'JSP web shell', sublabel: 'written to the webroot', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { delivery: 'AccessLogValve rewrite', content: 'one-line JSP that runs a request parameter' } },
        { id: 'rce', kind: 'codeexec', x: 980, y: 430, label: 'Commands run in Tomcat', sublabel: 'as the app user', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { precondition: 'JDK 9+, deployed as a WAR on Tomcat', severity: 'critical' } },
        { id: 'vuln', kind: 'vulnerability', x: 430, y: 470, label: 'Spring4Shell', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { cve: 'CVE-2022-22965', cvss: '9.8', affected: 'Spring MVC/WebFlux, JDK 9+, Tomcat', severity: 'critical' } },
      ],
      wires: [
        { id: 'w1', bus: 'link', from: { node: 'atk', port: 'e' }, to: { node: 'req', port: 'w' }, label: 'sends', arrow: 'fwd', style: null, flow: null },
        { id: 'w2', bus: 'link', from: { node: 'req', port: 'e' }, to: { node: 'app', port: 'w' }, label: 'binds onto a bean', arrow: 'fwd', style: null, flow: null },
        { id: 'w3', bus: 'link', from: { node: 'app', port: 's' }, to: { node: 'shell', port: 'n' }, label: 'writes JSP to webroot', arrow: 'fwd', style: null, flow: null },
        { id: 'w4', bus: 'link', from: { node: 'shell', port: 'e' }, to: { node: 'rce', port: 'w' }, label: 'invoked, runs commands', arrow: 'fwd', style: null, flow: null },
        { id: 'w5', bus: 'link', from: { node: 'vuln', port: 'n' }, to: { node: 'app', port: 'w' }, label: 'affects', arrow: null, style: 'dashed', flow: null },
      ],
      zones: [
        { id: 'z1', x: 30, y: 86, w: 470, h: 214, label: 'Internet (attacker controlled)', color: '#f87171' },
        { id: 'z2', x: 620, y: 90, w: 540, h: 510, label: 'App server', color: '#38bdf8' },
      ],
      notes: [
        { id: 't1', x: 30, y: 470, text: 'Fix: upgrade to Spring Framework 5.3.18 or 5.2.20 and keep Tomcat current. An illustration of a published CVE, not an assessment of a real system; nothing was run or tested.' },
      ],
      journey: [
        { id: 'j1', label: 'Crafted request', view: { cx: 300, cy: 190, zoom: 1.0 }, caption: 'An attacker posts parameters that walk the bean\'s class loader instead of ordinary form fields.' },
        { id: 'j2', label: 'Class loader abused', view: { cx: 560, cy: 300, zoom: 0.85 }, caption: 'Spring binds them straight onto the object, letting the request reach Tomcat\'s access-log valve.' },
        { id: 'j3', label: 'Web shell runs', view: { cx: 840, cy: 440, zoom: 0.9 }, caption: 'The valve is rewritten to drop a JSP web shell in the webroot; requesting it runs commands as the app.' },
        { id: 'j4', label: 'Fix', view: { cx: 500, cy: 470, zoom: 0.9 }, caption: 'Spring 5.3.18 / 5.2.20 closes the class-loader path; patch the framework, not just the symptom.' },
      ],
    },
  },
  {
    id: 'cve-follina',
    name: 'CVE Explainer: Follina (CVE-2022-30190)',
    group: 'Security',
    doc: {
      schema: 4, title: 'Follina in an Office Document',
      nodes: [
        { id: 'atk', kind: 'threatactor', x: 60, y: 150, label: 'Remote attacker', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { type: 'unknown', origin: '203.0.113.44', severity: 'high' }, disposition: 'adversary' },
        { id: 'lure', kind: 'phishing', x: 270, y: 150, label: 'Office document lure', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { campaign: 'invoice', email: 'ap@examp1e-billing.net', severity: 'high' } },
        { id: 'c2', kind: 'c2', x: 470, y: 150, label: 'Attacker web server', sublabel: 'remote HTML', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { dns: 'cdn.examp1e-billing.net', severity: 'high' } },
        { id: 'user', kind: 'person', x: 700, y: 150, label: 'A user', sublabel: 'must open the document', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { role: 'Accounts payable', org: 'Corp' }, disposition: 'victim' },
        { id: 'host', kind: 'windows', x: 700, y: 380, label: 'Windows host', sublabel: 'Office + MSDT', color: null, addr: '', rail: '', notes: 'Word loads a remote template over the ms-msdt: URL scheme.', status: null, flags: [], fields: { ip: '10.0.14.7', dns: 'ws-ap-02.corp.local', version: '21H2' }, disposition: 'victim' },
        { id: 'rce', kind: 'codeexec', x: 1050, y: 362, label: 'Code runs as the user', sublabel: 'no macros needed', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { precondition: 'Office fetches the remote template; MSDT URL handler enabled', severity: 'high' } },
        { id: 'vuln', kind: 'vulnerability', x: 420, y: 430, label: 'Follina (ms-msdt)', sublabel: '', color: null, addr: '', rail: '', notes: '', status: null, flags: [], fields: { cve: 'CVE-2022-30190', cvss: '7.8', affected: 'Windows MSDT via Office', severity: 'high' } },
      ],
      wires: [
        { id: 'w1', bus: 'link', from: { node: 'atk', port: 'e' }, to: { node: 'lure', port: 'w' }, label: 'crafts', arrow: 'fwd', style: null, flow: null },
        { id: 'w2', bus: 'link', from: { node: 'lure', port: 'e' }, to: { node: 'user', port: 'w' }, label: 'emailed to', arrow: 'fwd', style: null, flow: null },
        { id: 'w3', bus: 'link', from: { node: 'user', port: 's' }, to: { node: 'host', port: 'n' }, label: 'opens the document', arrow: 'fwd', style: null, flow: null },
        { id: 'w4', bus: 'link', from: { node: 'host', port: 'w' }, to: { node: 'c2', port: 's' }, label: 'fetches the remote template', arrow: 'fwd', style: null, flow: null },
        { id: 'w5', bus: 'link', from: { node: 'host', port: 'e' }, to: { node: 'rce', port: 'w' }, label: 'MSDT runs the payload', arrow: 'fwd', style: null, flow: null },
        { id: 'w6', bus: 'link', from: { node: 'vuln', port: 'e' }, to: { node: 'host', port: 'w' }, label: 'affects', arrow: null, style: 'dashed', flow: null },
      ],
      zones: [
        { id: 'z1', x: 30, y: 90, w: 600, h: 210, label: 'Internet (attacker controlled)', color: '#f87171' },
        { id: 'z2', x: 660, y: 90, w: 580, h: 470, label: 'Corporate host', color: '#38bdf8' },
      ],
      notes: [
        { id: 't1', x: 30, y: 470, text: 'Fix: apply the June 2022 Windows update that removes the MSDT URL handler; until it is installed, use Microsoft\'s May 2022 workaround and unregister the ms-msdt handler. An illustration of a published CVE, not an assessment of a real system; nothing was run or tested.' },
      ],
      journey: [
        { id: 'j1', label: 'The lure', view: { cx: 360, cy: 200, zoom: 1.0 }, caption: 'An attacker emails an Office document; opening it is all the victim has to do.' },
        { id: 'j2', label: 'The remote template', view: { cx: 590, cy: 280, zoom: 0.85 }, caption: 'Word reaches out to the attacker\'s server for a template and gets back an ms-msdt: URL.' },
        { id: 'j3', label: 'MSDT executes', view: { cx: 900, cy: 380, zoom: 0.9 }, caption: 'The URL scheme launches MSDT, which runs the attacker\'s command as the user — no macro, no prompt.' },
        { id: 'j4', label: 'Fix', view: { cx: 430, cy: 430, zoom: 0.9 }, caption: 'The June 2022 update removes the MSDT URL handler; until then, use the May 2022 workaround and unregister the handler.' },
      ],
    },
  },
];

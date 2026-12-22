// Incident-replay example boards. Each one is produced by feeding an
// authored incident log (timestamped actions, trust boundaries, stages)
// through reconstructIncident (src/incident-replay.js) and then tidied for
// reading the way robot-fleet-incident is: ids renamed to stable names,
// the per-phase guided stops lifted into src/example-stories.js, the layout
// spread out. The incident data is fictional teaching material; the steps
// are what the log recorded, not independent proof of execution.
export const INCIDENT_EXAMPLES = [
  {
    id: "cloud-key-incident",
    name: "Incident Replay: Cloud Data Breach (from a log)",
    group: 'Security',
    doc: {
      schema: 4, title: "Cloud Data Breach (from a log)",
      nodes: [
        {"id":"atk","kind":"threatactor","x":60,"y":430,"label":"Attacker","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"type":"criminal","motivation":"personal-gain","severity":"high"},"disposition":"adversary"},
        {"id":"repo","kind":"package","x":380,"y":150,"label":"Public code repo","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
        {"id":"key","kind":"credential","x":380,"y":300,"label":"Leaked access key","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"type":"access key","severity":"high"}},
        {"id":"api","kind":"apigateway","x":380,"y":470,"label":"Cloud API","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
        {"id":"bucket","kind":"database","x":380,"y":620,"label":"Customer data bucket","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"disposition":"victim"},
        {"id":"audit","kind":"siem","x":380,"y":780,"label":"Audit log","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
      ],
      wires: [
        {"id":"w1","bus":"link","from":{"node":"atk","port":"n"},"to":{"node":"repo","port":"w"},"label":"scrapes public commits","arrow":"fwd","style":null,"flow":null},
        {"id":"w2","bus":"link","from":{"node":"atk","port":"e"},"to":{"node":"key","port":"w"},"label":"recovers the access key","arrow":"fwd","style":null,"flow":null},
        {"id":"w3","bus":"link","from":{"node":"atk","port":"e"},"to":{"node":"api","port":"w"},"label":"authenticates with the key","arrow":"fwd","style":null,"flow":null},
        {"id":"w4","bus":"link","from":{"node":"atk","port":"s"},"to":{"node":"bucket","port":"net"},"label":"downloads the export bucket","arrow":"fwd","style":null,"flow":null},
        {"id":"w5","bus":"link","from":{"node":"atk","port":"s"},"to":{"node":"audit","port":"n"},"label":"deletes the trail","arrow":"fwd","style":null,"flow":null},
      ],
      zones: [
        {"id":"z1","x":350,"y":110,"w":199.60000000000002,"h":306.5,"label":"Internet","color":"#f59e0b"},
        {"id":"z2","x":350,"y":430,"w":220,"h":454,"label":"Cloud account","color":"#f59e0b"},
      ],
      notes: [
        {"id":"t1","x":40,"y":150,"text":"Reconstructed from a log. Steps are what the log recorded, not independent proof of execution. IR-2026-07 (fictional teaching log)"},
      ],
      journey: [
        {"id":"j1","label":"Phase: Initial access","caption":"Initial access — 2 logged action(s).","view":{"cx":449.8,"cy":268.25,"zoom":1.5},"targets":{"nodes":["repo","key"],"wires":[]}},
        {"id":"j2","label":"Phase: Access","caption":"Access — 1 logged action(s).","view":{"cx":432,"cy":507,"zoom":1.5},"targets":{"nodes":["api"],"wires":[]}},
        {"id":"j3","label":"Phase: Discovery","caption":"Discovery — 2 logged action(s).","view":{"cx":432,"cy":507,"zoom":1.5},"targets":{"nodes":["api"],"wires":[]}},
        {"id":"j4","label":"Phase: Exfiltration","caption":"Exfiltration — 1 logged action(s).","view":{"cx":460,"cy":657,"zoom":1.5},"targets":{"nodes":["bucket"],"wires":[]}},
        {"id":"j5","label":"Phase: Defense evasion","caption":"Defense evasion — 1 logged action(s).","view":{"cx":432,"cy":817,"zoom":1.5},"targets":{"nodes":["audit"],"wires":[]}},
      ],
      incident: {
        title: "IR-2026-07 (fictional teaching log)", blast: "one customer-export bucket, 180k records",
        stages: [{"name":"Getting in"},{"name":"Taking the data"}],
        phases: [{"name":"Initial access"},{"name":"Access"},{"name":"Discovery"},{"name":"Exfiltration"},{"name":"Defense evasion"}],
        events: [
          {"ts":1783563000000,"last":1783563000000,"phase":"Initial access","actor":"Attacker","target":"Public code repo","action":"scrapes public commits","count":1,"stage":"Getting in","command":"trufflehog git https://github.com/examplecorp/app","evidence":"AKIA… key found in a three-year-old commit","nodes":["atk","repo"],"wires":["w1"]},
          {"ts":1783564800000,"last":1783564800000,"phase":"Initial access","actor":"Attacker","target":"Leaked access key","action":"recovers the access key","count":1,"stage":"Getting in","command":"git show 4f1c2a:config/.env","evidence":"long-lived key, never rotated","nodes":["atk","key"],"wires":["w2"]},
          {"ts":1783567800000,"last":1783567800000,"phase":"Access","actor":"Attacker","target":"Cloud API","action":"authenticates with the key","count":1,"stage":"Getting in","command":"aws sts get-caller-identity","evidence":"valid: a developer role with broad read access","nodes":["atk","api"],"wires":["w3"]},
          {"ts":1783569300000,"last":1783569300000,"phase":"Discovery","actor":"Attacker","target":"Cloud API","action":"enumerates storage","count":1,"stage":"Getting in","command":"aws s3 ls","evidence":"47 buckets; one named customer-exports","nodes":["atk","api"],"wires":["w3"]},
          {"ts":1783570800000,"last":1783570800000,"phase":"Discovery","actor":"Attacker","target":"Cloud API","action":"enumerates storage","count":1,"stage":"Getting in","command":"aws s3api get-bucket-policy --bucket customer-exports","evidence":"no deny rules; readable by the role","nodes":["atk","api"],"wires":["w3"]},
          {"ts":1783574100000,"last":1783574100000,"phase":"Exfiltration","actor":"Attacker","target":"Customer data bucket","action":"downloads the export bucket","count":1,"stage":"Taking the data","command":"aws s3 sync s3://customer-exports .","evidence":"2.3 GB, 180k records","condition":"exfil","nodes":["atk","bucket"],"wires":["w4"]},
          {"ts":1783702800000,"last":1783702800000,"phase":"Defense evasion","actor":"Attacker","target":"Audit log","action":"deletes the trail","count":1,"stage":"Taking the data","command":"aws cloudtrail delete-trail --name org-audit","evidence":"trail 'org-audit' removed","nodes":["atk","audit"],"wires":["w5"]},
        ],
      },
    },
  },
  {
    id: "plant-intrusion-incident",
    name: "Incident Replay: Plant Intrusion (from a log)",
    group: 'Security',
    doc: {
      schema: 4, title: "Plant Intrusion (from a log)",
      nodes: [
        {"id":"atk","kind":"threatactor","x":40,"y":200,"label":"Attacker","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"type":"criminal","motivation":"sabotage","severity":"high"},"disposition":"adversary"},
        {"id":"ws","kind":"workstation","x":364,"y":200,"label":"Engineering workstation","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
        {"id":"fw","kind":"firewall","x":764,"y":200,"label":"IT/OT firewall","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
        {"id":"hist","kind":"server","x":1104,"y":200,"label":"Historian","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
        {"id":"hmi","kind":"ot","x":1428,"y":200,"label":"Line HMI","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
        {"id":"plc","kind":"ot","x":1752,"y":200,"label":"Filler PLC","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"disposition":"victim"},
        {"id":"safety","kind":"ot","x":2076,"y":200,"label":"Safety controller","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"disposition":"friendly"},
      ],
      wires: [
        {"id":"w1","bus":"link","from":{"node":"atk","port":"e"},"to":{"node":"ws","port":"w"},"label":"phishing email","arrow":"fwd","style":null,"flow":null},
        {"id":"w2","bus":"eth","from":{"node":"ws","port":"e"},"to":{"node":"fw","port":"w"},"label":"reuses the engineering rule","arrow":"fwd","style":null,"flow":null},
        {"id":"w3","bus":"eth","from":{"node":"fw","port":"e"},"to":{"node":"hist","port":"net"},"label":"reaches the historian","arrow":"fwd","style":null,"flow":null},
        {"id":"w4","bus":"eth","from":{"node":"hist","port":"db"},"to":{"node":"hmi","port":"w"},"label":"opens the operator console","arrow":"fwd","style":null,"flow":null},
        {"id":"w5","bus":"eth","from":{"node":"hmi","port":"e"},"to":{"node":"plc","port":"w"},"label":"downloads new ladder logic","arrow":"fwd","style":null,"flow":null},
        {"id":"w6","bus":"eth","from":{"node":"plc","port":"e"},"to":{"node":"safety","port":"w"},"label":"trips the line to a safe state","arrow":"fwd","style":null,"flow":null},
      ],
      zones: [
        {"id":"z1","x":336,"y":164,"w":236.39999999999998,"h":138,"label":"IT network","color":"#f59e0b"},
        {"id":"z2","x":736,"y":164,"w":500,"h":138,"label":"OT DMZ","color":"#f59e0b"},
        {"id":"z3","x":1400,"y":164,"w":843.5999999999999,"h":138,"label":"Plant floor","color":"#f59e0b"},
      ],
      notes: [
        {"id":"t1","x":40,"y":-72,"text":"Reconstructed from a log. Steps are what the log recorded, not independent proof of execution. IR-2026-09 (fictional teaching log)"},
      ],
      journey: [
        {"id":"j1","label":"Phase: Initial access","caption":"Initial access — 2 logged action(s).","view":{"cx":454.2,"cy":237,"zoom":1.5},"targets":{"nodes":["ws"],"wires":[]}},
        {"id":"j2","label":"Phase: Pivot to OT","caption":"Pivot to OT — 2 logged action(s).","view":{"cx":986,"cy":237,"zoom":1.5},"targets":{"nodes":["fw","hist"],"wires":[]}},
        {"id":"j3","label":"Phase: Discovery","caption":"Discovery — 1 logged action(s).","view":{"cx":1480,"cy":237,"zoom":1.5},"targets":{"nodes":["hmi"],"wires":[]}},
        {"id":"j4","label":"Phase: Impact","caption":"Impact — 2 logged action(s).","view":{"cx":1983.8,"cy":237,"zoom":1.5},"targets":{"nodes":["plc","safety"],"wires":[]}},
      ],
      incident: {
        title: "IR-2026-09 (fictional teaching log)", blast: "one bottling line, held in a safe state",
        stages: [{"name":"Into IT"},{"name":"Into OT"}],
        phases: [{"name":"Initial access"},{"name":"Pivot to OT"},{"name":"Discovery"},{"name":"Impact"}],
        events: [
          {"ts":1789374600000,"last":1789374600000,"phase":"Initial access","actor":"Attacker","target":"Engineering workstation","action":"phishing email","count":1,"stage":"Into IT","command":"send maintenance-brief.docx","evidence":"macro drops a remote-access tool","nodes":["atk","ws"],"wires":["w1"]},
          {"ts":1789376700000,"last":1789376700000,"phase":"Initial access","actor":"Attacker","target":"Engineering workstation","action":"steals engineering credentials","count":1,"stage":"Into IT","command":"mimikatz sekurlsa::logonpasswords","evidence":"VPN and HMI logins cached on the box","nodes":["atk","ws"],"wires":["w1"]},
          {"ts":1789384800000,"last":1789384800000,"phase":"Pivot to OT","actor":"Engineering workstation","target":"IT/OT firewall","action":"reuses the engineering rule","count":1,"stage":"Into OT","command":"rdp 10.20.0.10","evidence":"a broad allow rule for engineering still in place","nodes":["ws","fw"],"wires":["w2"]},
          {"ts":1789386300000,"last":1789386300000,"phase":"Pivot to OT","actor":"IT/OT firewall","target":"Historian","action":"reaches the historian","count":1,"stage":"Into OT","command":"connect historian:1433","evidence":"read-only account, but network path now open","nodes":["fw","hist"],"wires":["w3"]},
          {"ts":1789387800000,"last":1789387800000,"phase":"Discovery","actor":"Historian","target":"Line HMI","action":"opens the operator console","count":1,"stage":"Into OT","command":"mstsc hmi-line3","evidence":"console left logged in on the night shift","nodes":["hist","hmi"],"wires":["w4"]},
          {"ts":1789389600000,"last":1789389600000,"phase":"Impact","actor":"Line HMI","target":"Filler PLC","action":"downloads new ladder logic","count":1,"stage":"Into OT","command":"download project FILL_v7.acd","evidence":"fill setpoint raised past the vent limit","condition":"compromised","nodes":["hmi","plc"],"wires":["w5"]},
          {"ts":1789389660000,"last":1789389660000,"phase":"Impact","actor":"Filler PLC","target":"Safety controller","action":"trips the line to a safe state","count":1,"stage":"Into OT","command":"SIS interlock 4 fires","evidence":"line halted before overfill; no release","condition":"outage","nodes":["plc","safety"],"wires":["w6"]},
        ],
      },
    },
  },
];

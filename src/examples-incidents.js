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
        {"id":"w1","bus":"link","from":{"node":"atk","port":"n"},"to":{"node":"repo","port":"n"},"label":"scrapes public commits","arrow":"fwd","style":null,"flow":null},
        {"id":"w2","bus":"link","from":{"node":"atk","port":"n"},"to":{"node":"key","port":"n"},"label":"recovers the access key","arrow":"fwd","style":null,"flow":null},
        {"id":"w3","bus":"link","from":{"node":"atk","port":"n"},"to":{"node":"api","port":"e"},"label":"authenticates with the key","arrow":"fwd","style":null,"flow":null},
        {"id":"w4","bus":"link","from":{"node":"atk","port":"n"},"to":{"node":"bucket","port":"net"},"label":"downloads the export bucket","arrow":"fwd","style":null,"flow":null},
        {"id":"w5","bus":"link","from":{"node":"atk","port":"n"},"to":{"node":"audit","port":"e"},"label":"deletes the trail","arrow":"fwd","style":null,"flow":null},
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
];

// Network-topology example boards: clean reference architectures that show
// the IT / network / security palette arranged in tier zones, with a normal
// request or data flow and a caption-only guided tour. No attacker, no
// incident, no conditions — they complement the mid-incident Security boards
// by showing what a healthy design looks like. Illustrative only.
export const TOPOLOGY_EXAMPLES = [
  {
    id: 'dmz-web-topology',
    name: 'Network Topology: Three-Tier Web App (DMZ)',
    group: 'Security',
    doc: {
      schema: 4, title: "Three-Tier Web App (DMZ)",
      nodes: [
        {"id":"net","kind":"internet","x":80,"y":380,"label":"Internet users","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[]},
        {"id":"fw","kind":"firewall","x":320,"y":180,"label":"Edge firewall","sublabel":"NGFW","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"203.0.113.1","dns":"fw.corp.example"}},
        {"id":"lb","kind":"loadbalancer","x":320,"y":380,"label":"Load balancer","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"203.0.113.10","dns":"www.corp.example"}},
        {"id":"waf","kind":"waf","x":320,"y":580,"label":"Web app firewall","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.1.0.5","dns":"waf.corp.local"}},
        {"id":"web1","kind":"webserver","x":560,"y":280,"label":"Web server 1","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.1.1.11","dns":"web1.corp.local"}},
        {"id":"web2","kind":"webserver","x":560,"y":480,"label":"Web server 2","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.1.1.12","dns":"web2.corp.local"}},
        {"id":"api","kind":"apigateway","x":860,"y":180,"label":"API gateway","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.2.1.5","dns":"api.corp.local"}},
        {"id":"app1","kind":"appserver","x":860,"y":380,"label":"App server 1","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.2.1.11","dns":"app1.corp.local"}},
        {"id":"app2","kind":"appserver","x":860,"y":580,"label":"App server 2","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.2.1.12","dns":"app2.corp.local"}},
        {"id":"cache","kind":"cache","x":1100,"y":480,"label":"Redis cache","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.2.2.20","dns":"cache.corp.local"}},
        {"id":"db","kind":"database","x":1360,"y":280,"label":"Primary database","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.3.1.10","dns":"db.corp.local"}},
        {"id":"bak","kind":"backupserver","x":1360,"y":480,"label":"Backup server","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.3.1.20","dns":"backup.corp.local"}},
        {"id":"vpn","kind":"vpn","x":360,"y":800,"label":"Admin VPN","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"203.0.113.9","dns":"vpn.corp.example"}},
        {"id":"bastion","kind":"hostpc","x":620,"y":800,"label":"Bastion host","sublabel":"jump box","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.2.9.5","dns":"bastion.corp.local"}},
        {"id":"siem","kind":"siem","x":880,"y":800,"label":"SIEM","sublabel":"","color":null,"addr":"","rail":"","notes":"","status":null,"flags":[],"fields":{"ip":"10.4.1.5","dns":"siem.corp.local"}},
      ],
      wires: [
        {"id":"w1","bus":"eth","from":{"node":"net","port":"e"},"to":{"node":"fw","port":"w"},"label":"HTTPS","arrow":"fwd","style":null,"flow":null},
        {"id":"w2","bus":"eth","from":{"node":"fw","port":"s"},"to":{"node":"lb","port":"n"},"label":"","arrow":null,"style":null,"flow":null},
        {"id":"w3","bus":"eth","from":{"node":"lb","port":"s"},"to":{"node":"waf","port":"n"},"label":"","arrow":null,"style":null,"flow":null},
        {"id":"w4","bus":"eth","from":{"node":"waf","port":"e"},"to":{"node":"web1","port":"w"},"label":"","arrow":"fwd","style":null,"flow":null},
        {"id":"w5","bus":"eth","from":{"node":"waf","port":"e"},"to":{"node":"web2","port":"w"},"label":"","arrow":"fwd","style":null,"flow":null},
        {"id":"w6","bus":"eth","from":{"node":"web1","port":"e"},"to":{"node":"api","port":"w"},"label":"","arrow":"fwd","style":null,"flow":null},
        {"id":"w7","bus":"eth","from":{"node":"web2","port":"e"},"to":{"node":"api","port":"w"},"label":"","arrow":"fwd","style":null,"flow":null},
        {"id":"w8","bus":"eth","from":{"node":"api","port":"s"},"to":{"node":"app1","port":"n"},"label":"","arrow":"fwd","style":null,"flow":null},
        {"id":"w9","bus":"eth","from":{"node":"app1","port":"s"},"to":{"node":"app2","port":"n"},"label":"","arrow":null,"style":null,"flow":null},
        {"id":"w10","bus":"eth","from":{"node":"app1","port":"e"},"to":{"node":"cache","port":"w"},"label":"","arrow":"fwd","style":null,"flow":null},
        {"id":"w11","bus":"eth","from":{"node":"app2","port":"e"},"to":{"node":"cache","port":"w"},"label":"","arrow":"fwd","style":null,"flow":null},
        {"id":"w12","bus":"eth","from":{"node":"app1","port":"e"},"to":{"node":"db","port":"net"},"label":"SQL","arrow":"fwd","style":null,"flow":null},
        {"id":"w13","bus":"eth","from":{"node":"app2","port":"e"},"to":{"node":"db","port":"net"},"label":"SQL","arrow":"fwd","style":null,"flow":null},
        {"id":"w14","bus":"eth","from":{"node":"db","port":"net"},"to":{"node":"bak","port":"n"},"label":"nightly","arrow":"fwd","style":null,"flow":null},
        {"id":"w15","bus":"eth","from":{"node":"vpn","port":"e"},"to":{"node":"bastion","port":"eth"},"label":"admin","arrow":"fwd","style":null,"flow":null},
        {"id":"w16","bus":"eth","from":{"node":"bastion","port":"eth"},"to":{"node":"app1","port":"s"},"label":"SSH","arrow":"fwd","style":"dashed","flow":null},
        {"id":"w17","bus":"eth","from":{"node":"siem","port":"n"},"to":{"node":"app2","port":"s"},"label":"logs","arrow":null,"style":"dashed","flow":null},
      ],
      zones: [
        {"id":"z1","x":40,"y":120,"w":200,"h":540,"label":"Internet","color":"#f87171"},
        {"id":"z2","x":270,"y":120,"w":450,"h":540,"label":"DMZ","color":"#38bdf8"},
        {"id":"z3","x":760,"y":120,"w":480,"h":540,"label":"Application tier","color":"#34d399"},
        {"id":"z4","x":1280,"y":120,"w":260,"h":540,"label":"Data tier","color":"#fbbf24"},
        {"id":"z5","x":300,"y":740,"w":720,"h":180,"label":"Management","color":"#a78bfa"},
      ],
      notes: [
        {"id":"t1","x":1280,"y":740,"text":"A reference architecture: a normal request flows Internet → DMZ → application tier → data tier. No incident is shown. Illustrative only."},
      ],
      journey: [
        {"id":"j1","label":"Edge & DMZ","view":{"cx":430,"cy":380,"zoom":0.8},"caption":"Public traffic terminates at the edge firewall, spreads across the load balancer, and passes the web application firewall before reaching the web servers."},
        {"id":"j2","label":"Application tier","view":{"cx":980,"cy":380,"zoom":0.85},"caption":"The web servers call the API gateway, which fans requests to the stateless app servers; a shared cache sits beside them."},
        {"id":"j3","label":"Data tier","view":{"cx":1360,"cy":380,"zoom":0.95},"caption":"Only the app servers reach the primary database; a backup server takes a nightly copy."},
        {"id":"j4","label":"Admin & monitoring","view":{"cx":660,"cy":800,"zoom":0.85},"caption":"Admins reach the app tier only through a VPN and a bastion host; the firewall and app servers ship logs to the SIEM."},
      ],
    },
  },
];

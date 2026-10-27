// Simplified Chinese overlays for the network-topology example boards. Only
// text translates: card labels, zone labels, note text, journey labels and
// captions, and the word-like wire labels. Ids, geometry, fields and
// code-like wire labels (protocol/bus codes such as HTTPS, SQL, SSH) never
// appear here.
export default {
  'dmz-web-topology': {
    name: '网络拓扑：三层 Web 应用（DMZ）',
    title: '三层 Web 应用（DMZ）',
    nodes: {
      net: { label: '互联网用户' },
      fw: { label: '边界防火墙' },
      lb: { label: '负载均衡器' },
      waf: { label: 'Web 应用防火墙' },
      web1: { label: 'Web 服务器 1' },
      web2: { label: 'Web 服务器 2' },
      api: { label: 'API 网关' },
      app1: { label: '应用服务器 1' },
      app2: { label: '应用服务器 2' },
      cache: { label: 'Redis 缓存' },
      db: { label: '主数据库' },
      bak: { label: '备份服务器' },
      vpn: { label: '管理 VPN' },
      bastion: { label: '堡垒机' },
      siem: { label: '安全信息与事件管理（SIEM）' },
    },
    wires: { w14: '每夜备份', w15: '管理访问', w17: '日志' },
    zones: {
      z1: { label: '互联网' },
      z2: { label: '隔离区（DMZ）' },
      z3: { label: '应用层' },
      z4: { label: '数据层' },
      z5: { label: '管理' },
    },
    notes: {
      t1: '一个参考架构：正常请求沿 互联网 → DMZ → 应用层 → 数据层 流动。图中不展示任何攻击事件。仅作示意。',
    },
    journey: {
      j1: { label: '边界与 DMZ', caption: '公网流量先到达边界防火墙，经负载均衡器分发，再通过 Web 应用防火墙，最后到达 Web 服务器。' },
      j2: { label: '应用层', caption: 'Web 服务器调用 API 网关，网关将请求分发到无状态的应用服务器；一旁是共享缓存。' },
      j3: { label: '数据层', caption: '只有应用服务器才能访问主数据库；备份服务器每夜复制一份。' },
      j4: { label: '管理与监控', caption: '管理员只能通过 VPN 和堡垒机访问应用层；防火墙与应用服务器将日志发送到 SIEM。' },
    },
  },
  'cloud-vpc-topology': {
    name: '网络拓扑：云 VPC',
    title: '云 VPC',
    nodes: {
      net: { label: '互联网' },
      cdn: { label: '内容分发网络（CDN）' },
      waf: { label: 'Web 应用防火墙' },
      lb: { label: '公网负载均衡器' },
      bastion: { label: '堡垒机' },
      api: { label: 'API 网关' },
      k8s: { label: '应用集群' },
      svcA: { label: '订单服务' },
      svcB: { label: '账户服务' },
      dbp: { label: '托管数据库（主）' },
      dbs: { label: '托管数据库（备）' },
      obj: { label: '对象存储' },
      vpn: { label: '管理 VPN' },
      siem: { label: '监控' },
    },
    wires: { w10: '复制', w13: '管理访问', w15: '日志' },
    zones: {
      z1: { label: '互联网' },
      z2: { label: '公有子网' },
      z3: { label: '私有子网（应用）' },
      z4: { label: '私有子网（数据）' },
      z5: { label: '管理' },
    },
    notes: {
      t1: '一个参考云 VPC：公有子网负责终结流量，私有应用子网运行各项服务，私有数据子网存放仅能从应用子网访问的托管数据存储。图中不展示任何攻击事件。仅作示意。',
    },
    journey: {
      j1: { label: '公网边界', caption: '互联网流量经 CDN 和 Web 应用防火墙进入，最终在公网负载均衡器处终结。' },
      j2: { label: '应用子网', caption: '负载均衡器到达 API 网关和 Kubernetes 集群，由集群运行无状态服务。' },
      j3: { label: '数据子网', caption: '只有服务才能访问托管数据库和对象存储；主数据库复制到备库。' },
      j4: { label: '管理访问', caption: '运维人员只能通过 VPN 和堡垒机访问集群；集群将日志发送到监控系统。' },
    },
  },
};

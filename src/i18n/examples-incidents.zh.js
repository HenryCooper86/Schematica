// Simplified Chinese overlays for the incident-replay example boards. Only
// text translates: card labels, zone labels, note text, journey labels and
// captions, the word-like wire (action) labels, and the replay dock's words
// (`incident`: title, reach note, and the phase and stage names, keyed by
// their English names). Ids, geometry, fields, timestamps and the logged
// events themselves (commands, evidence, actors, actions) never appear here;
// the guided-stop captions are translated in src/example-stories.js.
export default {
  'cloud-key-incident': {
    name: '事件回放：云数据泄露（基于日志）',
    title: '云数据泄露（基于日志）',
    incident: {
      title: 'IR-2026-07（虚构教学日志）',
      blast: '一个客户导出数据桶，18 万条记录',
      phases: { 'Initial access': '初始访问', 'Access': '访问', 'Discovery': '探查', 'Exfiltration': '数据外泄', 'Defense evasion': '防御规避' },
      stages: { 'Getting in': '突破入口', 'Taking the data': '窃取数据' },
    },
    nodes: {
      atk: { label: '攻击者' },
      repo: { label: '公共代码仓库' },
      key: { label: '泄露的访问密钥' },
      api: { label: '云 API' },
      bucket: { label: '客户数据桶' },
      audit: { label: '审计日志' },
    },
    wires: { w1: '爬取公开提交', w2: '取得访问密钥', w3: '使用该密钥认证', w4: '下载导出桶', w5: '删除审计记录' },
    zones: {
      z1: { label: '互联网' },
      z2: { label: '云账户' },
    },
    notes: {
      t1: '基于日志重建。步骤是日志所记录的内容，并非执行的独立证明。IR-2026-07（虚构教学日志）',
    },
    journey: {
      j1: { label: '阶段：初始访问', caption: '初始访问 — 2 条日志记录。' },
      j2: { label: '阶段：访问', caption: '访问 — 1 条日志记录。' },
      j3: { label: '阶段：探查', caption: '探查 — 2 条日志记录。' },
      j4: { label: '阶段：数据外泄', caption: '数据外泄 — 1 条日志记录。' },
      j5: { label: '阶段：防御规避', caption: '防御规避 — 1 条日志记录。' },
    },
  },
  'plant-intrusion-incident': {
    name: '事件回放：工厂入侵（基于日志）',
    title: '工厂入侵（基于日志）',
    incident: {
      title: 'IR-2026-09（虚构教学日志）',
      blast: '一条灌装线，已保持在安全状态',
      phases: { 'Initial access': '初始访问', 'Pivot to OT': '向 OT 横向移动', 'Discovery': '探查', 'Impact': '影响' },
      stages: { 'Into IT': '进入 IT 网络', 'Into OT': '进入 OT 网络' },
    },
    nodes: {
      atk: { label: '攻击者' },
      ws: { label: '工程师工作站' },
      fw: { label: 'IT/OT 防火墙' },
      hist: { label: '历史数据库' },
      hmi: { label: '产线 HMI' },
      plc: { label: '灌装 PLC' },
      safety: { label: '安全控制器' },
    },
    wires: { w1: '钓鱼邮件', w2: '复用工程放行规则', w3: '触达历史数据库', w4: '打开操作员控制台', w5: '下载新的梯形图逻辑', w6: '使产线进入安全停机状态' },
    zones: {
      z1: { label: 'IT 网络' },
      z2: { label: 'OT 隔离区' },
      z3: { label: '工厂车间' },
    },
    notes: {
      t1: '基于日志重建。步骤是日志所记录的内容，并非执行的独立证明。IR-2026-09（虚构教学日志）',
    },
    journey: {
      j1: { label: '阶段：初始访问', caption: '初始访问 — 2 条日志记录。' },
      j2: { label: '阶段：向 OT 横向移动', caption: '向 OT 横向移动 — 2 条日志记录。' },
      j3: { label: '阶段：探查', caption: '探查 — 1 条日志记录。' },
      j4: { label: '阶段：影响', caption: '影响 — 2 条日志记录。' },
    },
  },
};

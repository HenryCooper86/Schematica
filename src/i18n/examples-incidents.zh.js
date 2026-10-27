// Simplified Chinese overlays for the incident-replay example boards. Only
// text translates: card labels, zone labels, note text, journey labels and
// captions, and the word-like wire (action) labels. Ids, geometry, fields,
// timestamps and the incident timeline never appear here; the guided-stop
// captions are translated in src/example-stories.js.
export default {
  'cloud-key-incident': {
    name: '事件回放：云数据泄露（基于日志）',
    title: '云数据泄露（基于日志）',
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
};

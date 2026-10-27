// Simplified Chinese overlays for the CVE explainer example boards. Only
// text translates: card labels and notes, zone labels, note text, journey
// labels and captions, and the word-like wire labels. Part numbers, fields,
// ids, geometry and code-like wire labels never appear here.
export default {
  'cve-heartbleed': {
    name: 'CVE 讲解：Heartbleed（CVE-2014-0160）',
    title: 'TLS 服务上的 Heartbleed 漏洞',
    nodes: {
      atk: { label: '远程攻击者' },
      req: { label: '畸形心跳请求' },
      srv: { label: 'HTTPS 服务器', notes: '心跳处理程序信任客户端提供的长度，并据此复制相应字节数回传。' },
      mem: { label: '相邻的进程内存' },
      vuln: { label: 'Heartbleed 漏洞' },
      leak: { label: '私钥与会话 Cookie' },
    },
    wires: { w1: '发送', w2: '超长长度', w3: '越界读取', w4: '回传给攻击者', w5: '包含', w6: '影响' },
    zones: {
      z1: { label: '互联网（攻击者控制）' },
      z2: { label: 'TLS 服务' },
    },
    notes: {
      t1: '修复：升级到 OpenSSL 1.0.1g 或更高版本，然后吊销并重新签发证书，轮换当时在用的所有会话和密码。本图说明一个已公开的 CVE，并非对真实系统的评估；未运行或测试任何内容。',
    },
    journey: {
      j1: { label: '构造心跳请求', caption: '攻击者发送一个心跳请求，其长度字段声称的数据量远大于请求实际携带的数据。' },
      j2: { label: '越界读取', caption: 'OpenSSL 信任该长度，从请求缓冲区旁边的内存中复制相应字节数。' },
      j3: { label: '泄露了什么', caption: '回复把那段内存中的内容原样返回：私钥、会话 Cookie 和密码。' },
      j4: { label: '修复', caption: '打补丁可消除越界读取，但任何暴露过的内容都必须视为已失陷：重新签发密钥、轮换会话。' },
    },
  },
  'cve-spring4shell': {
    name: 'CVE 讲解：Spring4Shell（CVE-2022-22965）',
    title: 'Web 应用上的 Spring4Shell 漏洞',
    nodes: {
      atk: { label: '远程攻击者' },
      req: { label: '构造的数据绑定请求' },
      app: { label: 'Tomcat 上的 Spring MVC', notes: '直接将请求参数绑定到 Java 对象上，从而触达类加载器。' },
      shell: { label: 'JSP 网页后门' },
      rce: { label: '命令在 Tomcat 中执行' },
      vuln: { label: 'Spring4Shell 漏洞' },
    },
    wires: { w1: '发送', w2: '绑定到对象', w3: '向网站根目录写入 JSP', w4: '被调用，执行命令', w5: '影响' },
    zones: {
      z1: { label: '互联网（攻击者控制）' },
      z2: { label: '应用服务器' },
    },
    notes: {
      t1: '修复：升级到 Spring Framework 5.3.18 或 5.2.20，并保持 Tomcat 为最新版本。本图说明一个已公开的 CVE，并非对真实系统的评估；未运行或测试任何内容。',
    },
    journey: {
      j1: { label: '构造请求', caption: '攻击者提交的参数会沿着对象的类加载器游走，而不是普通的表单字段。' },
      j2: { label: '滥用类加载器', caption: 'Spring 将这些参数直接绑定到对象上，使请求可触达 Tomcat 的访问日志阀门。' },
      j3: { label: 'Web Shell 运行', caption: '该阀门被改写，在网站根目录写入一个 JSP Web Shell；访问它即可以应用身份执行命令。' },
      j4: { label: '修复', caption: 'Spring 5.3.18 / 5.2.20 封堵了类加载器路径；应修补框架本身，而非仅处理表象。' },
    },
  },
  'cve-follina': {
    name: 'CVE 讲解：Follina（CVE-2022-30190）',
    title: 'Office 文档中的 Follina 漏洞',
    nodes: {
      atk: { label: '远程攻击者' },
      lure: { label: 'Office 文档诱饵' },
      c2: { label: '攻击者 Web 服务器' },
      user: { label: '某用户' },
      host: { label: 'Windows 主机', notes: 'Word 通过 ms-msdt: URL 协议加载远程模板。' },
      rce: { label: '代码以用户身份运行' },
      vuln: { label: 'Follina 漏洞（ms-msdt）' },
    },
    wires: { w1: '构造', w2: '通过邮件发送给', w3: '打开该文档', w4: '获取远程模板', w5: 'MSDT 运行载荷', w6: '影响' },
    zones: {
      z1: { label: '互联网（攻击者控制）' },
      z2: { label: '企业主机' },
    },
    notes: {
      t1: '修复：安装 2022 年 6 月移除 MSDT URL 处理程序的 Windows 更新；在安装之前，采用微软 2022 年 5 月的缓解措施，手动注销 ms-msdt 处理程序。本图说明一个已公开的 CVE，并非对真实系统的评估；未运行或测试任何内容。',
    },
    journey: {
      j1: { label: '诱饵', caption: '攻击者通过邮件发送一份 Office 文档；受害者只需打开它即可。' },
      j2: { label: '远程模板', caption: 'Word 向攻击者的服务器请求模板，返回的是一个 ms-msdt: 链接。' },
      j3: { label: 'MSDT 执行', caption: '该协议启动 MSDT，以用户身份运行攻击者的命令——无需宏，也无提示。' },
      j4: { label: '修复', caption: '2022 年 6 月的更新移除了 MSDT URL 处理程序；在此之前，可采用 2022 年 5 月的缓解措施注销该处理程序。' },
    },
  },
};

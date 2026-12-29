# 12sign-bazi-mcp · Claude 八字排盘 MCP

> 让 Claude / DeepSeek / Cursor / Cherry Studio 等 AI 客户端**精准排八字**:四柱干支、藏干、十神、五行、纳音、大运流年,本地计算,零网络请求。
> 口径对齐 [占星网 12sign.top](https://www.12sign.top) —— 节气定月柱 · 真太阳时校正 · 晚子时可切换 · 阳男阴女顺排三天折一年。

[![12sign-bazi-mcp on Glama](https://glama.ai/mcp/servers/liuyilook/12sign-bazi-mcp/badges/score.svg)](https://glama.ai/mcp/servers/liuyilook/12sign-bazi-mcp)

## 为什么需要它

AI 直接排八字经常**排错盘**:大语言模型没有星历与历法引擎,靠记忆推干支,常见错误包括月柱不看节气交接、时柱不做真太阳时校正、大运起运岁数算错——**盘一错,解读全错**。

本 MCP 把「算得准」交给历法引擎,把「讲得好」交给 AI:

| AI 裸算(常见错误) | 12sign-bazi-mcp |
| --- | --- |
| 月柱按农历月份推 | 按节气交接时刻划分月柱 |
| 钟表时间直接用时辰 | 经度差 + 均时差真太阳时校正 |
| 起运岁数靠估算 | 按节气间隔三天折一年精确折算 |
| 干支口算可能串位 | 历法库精确计算并交叉验证 |

## 功能

- **四柱**:年/月/日/时干支、藏干、纳音、旬空
- **十神**:天干十神 + 藏干十神(与历法库双实现交叉验证)
- **五行**:八字五行统计、日主属性
- **大运**:起运岁数与时间、顺排/逆排、逐步大运干支与年份区间
- **流年**:指定年份干支及相对日主的十神(按立春分界)
- **命宫 / 胎元 / 身宫**
- **真太阳时**:提供出生地经度即自动校正(经度差 + 均时差)
- **农历输入**:只记得农历生日?`calendar: 'lunar'` 直接排
- **晚子时规则**:23:00 后日柱「算当天 / 算次日」可切换
- **隐私**:本地 npx 方式全部在本机计算,出生数据不出机器(魔搭托管模式由魔搭服务器计算,见下方「魔搭托管版」)

## 在 Glama 上先看一眼再装

[Glama 收录页](https://glama.ai/mcp/servers/liuyilook/12sign-bazi-mcp) 上可以:

- 浏览服务暴露的工具和参数,查看质量评分
- 用 [MCP Inspector](https://glama.ai/mcp/inspector) 在线试用,不用本地安装

## 快速开始

### 方式一:魔搭托管版(免安装,在线试用)

已上架 [魔搭 MCP 广场](https://modelscope.cn/mcp/servers/Tequila111/12sign-bazi-mcp),并通过官方托管检测(Hosted)。打开页面 →「服务配置 → Remote」点「连接」,即可获得 Streamable HTTP 地址,填进任意支持远程 MCP 的客户端就能用,不需要安装 Node。

> 托管模式下排盘请求在魔搭服务器上计算;希望出生数据完全不出本机,请用下面的本地 npx 方式(功能完全相同)。

### 方式二:本地运行(stdio)

#### Claude Desktop

编辑配置文件(macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`,Windows: `%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "12sign-bazi": {
      "command": "npx",
      "args": ["-y", "12sign-bazi-mcp@latest"]
    }
  }
}
```

重启 Claude Desktop,即可直接问:

> 帮我排一下八字:1990年6月15日上午10点半出生,男,出生地北京,顺便看看2026流年。

#### Claude Code

```bash
claude mcp add 12sign-bazi -- npx -y 12sign-bazi-mcp@latest
```

#### Cursor / Cherry Studio / 其他 MCP 客户端

任何支持 stdio MCP 的客户端,按下表填写即可:

| 字段 | 值 |
| --- | --- |
| 命令 (command) | `npx` |
| 参数 (args) | `-y` `12sign-bazi-mcp@latest` |

#### 从源码运行

```bash
git clone https://github.com/liuyilook/12sign-bazi-mcp.git
cd 12sign-bazi-mcp && npm install
node index.js   # 即为 stdio MCP 服务器
```

## 参数说明(工具 `bazi_chart`)

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `year` / `month` / `day` / `hour` | int | ✓ | 出生时间(默认公历,24 小时制) |
| `minute` | int | | 出生分,缺省 0 |
| `gender` | `male` \| `female` | ✓ | 性别(决定大运顺逆排) |
| `longitude` | number | | 出生地经度(东经为正)。提供即自动真太阳时校正 |
| `calendar` | `solar` \| `lunar` | | 输入历法,默认公历 |
| `is_leap_month` | bool | | 农历且生日在闰月时传 `true` |
| `late_zi_next_day` | bool | | 晚子时(23:00 后)日柱算次日,默认 `false`(算当天) |
| `target_year` | int | | 要查看的流年,返回该年干支与十神 |

**常用城市经度**:北京 116.4 · 上海 121.5 · 广州 113.3 · 深圳 114.1 · 成都 104.1 · 重庆 106.5 · 西安 108.9 · 昆明 102.7 · 乌鲁木齐 87.6 · 拉萨 91.1 · 哈尔滨 126.6

## 计算口径

- **月柱**:按节气交接时刻划分(太阳历,与农历初一无关)
- **真太阳时** = 钟表时间 + 经度差(每差 1° 约 4 分钟) + 均时差(全年约 -14 ~ +16 分钟,简化公式精度约 ±0.5 分钟)
- **晚子时**:23:00–24:00 出生日柱按当天或次日,可切换,时辰交界者建议两种各排一次对照
- **大运**:阳男阴女顺排、阴男阳女逆排;起运按出生与节气间隔三天折一年
- **流年**:干支按立春分界

与 [占星网在线八字排盘](https://www.12sign.top/pages/plante/bazi) 同一套规则,结果可互相对照;口径详解见[计算口径说明页](https://www.12sign.top/compare/methodology/)。

## 提问模板

```
帮我排八字:公历 1995-08-12 早上 6 点,女,出生地成都(经度 104.1),看 2026 流年运势。
```

```
用农历排:农历 1988 年冬月廿五 晚 23:30,男,出生地乌鲁木齐,23 点后按次日算,排盘并列出大运。
```

## 开发与测试

```bash
npm install
node test/smoke.mjs   # stdio 全链路冒烟测试:握手 → 工具列表 → 排盘 → 口径断言
```

## 相关链接

- [占星网 12sign.top](https://www.12sign.top) —— 在线八字/星盘/紫微/合盘/塔罗等 20+ 命理工具
- [在线八字排盘(可视化)](https://www.12sign.top/pages/plante/bazi)
- [Claude 八字 MCP 教程页](https://www.12sign.top/compare/claude-bazi/)
- [魔搭 MCP 广场条目](https://modelscope.cn/mcp/servers/Tequila111/12sign-bazi-mcp) —— 托管版(Hosted),免安装在线试用

## License

MIT

## 免责声明

本项目输出仅供娱乐与文化研究参考,不构成任何人生决策依据。

/**
 * Starter document shown the first time the panel opens.
 *
 * Copied verbatim from the reference editor (defaultMarkdown.js) so a fresh
 * install demonstrates every capability the renderer supports: headings,
 * lists, tables, code, math and diagrams.
 */
export const DEFAULT_MARKDOWN = `# Markdown 编辑器快速上手

> 这是一份用于演示语法的默认示例文档。你可以直接修改它，实时看到右侧预览效果。

## 目录
- [基础语法](#基础语法)
- [列表与任务](#列表与任务)
- [引用与分割线](#引用与分割线)
- [链接与图片](#链接与图片)
- [表格](#表格)
- [代码块](#代码块)
- [数学公式](#数学公式)
- [Mermaid 图表](#mermaid-图表)
- [PlantUML 示例](#plantuml-示例)
- [引用标记](#引用标记)

## 基础语法
这是普通文本。支持 **粗体**、*斜体*、~~删除线~~、\`行内代码\`、<u>下划线</u>。

### 标题层级
# H1 标题
## H2 标题
### H3 标题
#### H4 标题

## 列表与任务
### 无序列表
- 苹果
- 香蕉
  - 子项 A
  - 子项 B

### 有序列表
1. 第一步
2. 第二步
3. 第三步

### 任务列表
- [x] 已完成任务
- [ ] 待处理任务

## 引用与分割线
> 这是引用块。
> 可用于注释、说明、总结结论。

---

## 链接与图片
- 外链示例：[NebulaCoder](https://nebulacoder.dev.zte.com.cn/)
- npm 示例：[markstream-vue](https://www.npmjs.com/package/markstream-vue)

点击下面图片可打开预览弹窗（支持放大、缩小、拖拽）：

![风景图 1](https://picsum.photos/960/420)
![风景图 2](https://picsum.photos/900/380?grayscale)

GIF 动图示例（点击可放大预览）：

![GIF 动图示例](https://media.giphy.com/media/v1.Y2lkPTc5MGI3NjExbndzcGJoNzVhazdoanc4c3o3cjdqajYxYjNyd2E5NXg4OHdheml2ZCZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9Zw/l0HlNaQ6g5fllSDOE/giphy.gif)

## 表格
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | string | 唯一标识 |
| name | string | 名称 |
| score | number | 得分 |

## 代码块
\`\`\`javascript
function greet(name) {
  return \`Hello, \${name}!\`;
}
console.log(greet('Markdown'));
\`\`\`

\`\`\`json
{
  "comprehensiveness": [
    {
      "criterion": "覆盖范围",
      "explanation": "从输入到输出全链路验证"
    }
  ],
  "insight": [
    {
      "criterion": "机制解释",
      "explanation": "解释结果背后的原因"
    }
  ]
}
\`\`\`

## 数学公式
行内公式：一个标准 MDP 通常表示为 $(S, A, P, R, \\gamma)$。

块级公式：
$$
V^{\\pi}(s)=\\mathbb{E}_{\\pi}\\left[\\sum_{t=0}^{\\infty}\\gamma^t r_t \\mid s_0=s\\right]
$$

## Mermaid 图表
\`\`\`mermaid
flowchart TD
  A[用户输入 Markdown] --> B[编辑区]
  B --> C[实时渲染]
  C --> D[预览区展示]
  D --> E[交互增强]
\`\`\`

## PlantUML 示例
\`\`\`plantuml
@startuml
actor User
participant Editor
participant Preview
User -> Editor: 输入 markdown
Editor -> Preview: 实时渲染
Preview --> User: 展示结果
@enduml
\`\`\`

## 引用标记
这是一个引用来源示例 [citation:1]，这是第二个来源 [citation:2]。

---

你可以直接删改这份文档，或者通过命令加载本地文件：

\`\`\`bash
python3 scripts/open_editor.py --file '/path/to/your.md'
\`\`\`
`

/**
 * The previous starter document, kept only so an already-saved copy of the old
 * default can be recognised and upgraded to the current one (see EditorPanel).
 */
export const LEGACY_DEFAULT_MARKDOWN = DEFAULT_MARKDOWN.replace(
  'python3 scripts/open_editor.py',
  'python3 your_exporter.py',
)


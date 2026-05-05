# AI会员报价解析器

一个纯前端、本地可直接打开的小工具。

你只要把从网页、商家介绍、聊天记录、表格里复制出来的文本贴进去，它会尽量提取：

- 站点 / 网站
- 产品名称
- 套餐名称
- 标价
- 周期
- 折合月价

当前重点识别：

- ChatGPT
- Claude
- Grok
- Gemini

## 使用方式

1. 打开文件 [index.html](/Users/chudeng/Documents/New project/ai-membership-parser/index.html)
2. 粘贴你复制来的原始文本
3. 点击“开始解析”
4. 查看按月价排序的结果
5. 需要留档时可以导出 CSV

## 适合的文本例子

```text
站点：https://cheap-ai.vip
ChatGPT Plus 月付 145 元
Claude Pro 30天 129 元
Gemini Advanced 3个月 249 元

商家：cloudhub.top
Grok SuperGrok 年卡 1999 元
ChatGPT Pro ￥1688 / 12个月
```

## 已做的处理

- 识别 URL / 域名 作为站点
- 尝试识别月卡、30天、季度、年卡等周期
- 自动把季度、年卡等价格折算成月价
- 把结果按月价从低到高排序

## 当前限制

- 不会自动访问网页，只解析你粘贴进来的文本
- 如果原文没有写清楚周期，结果会保留但无法折算月价
- 如果同一段文本写法特别随意，可能会漏掉少量报价
- 多币种会一起展示，但不会自动换算汇率

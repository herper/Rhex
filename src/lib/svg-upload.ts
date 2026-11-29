const DISALLOWED_SVG_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /<\s*script\b|<\s*\/\s*script\s*>/i, reason: "不允许使用 script 元素" },
  { pattern: /<\s*foreignObject\b/i, reason: "不允许使用 foreignObject 元素" },
  { pattern: /<\s*(?:iframe|object|embed|use|image|style|animate|animateTransform|set|handler)\b/i, reason: "不允许使用外链或动态元素" },
  { pattern: /(?:[\s/])on[a-z]+\s*=/i, reason: "不允许使用事件处理器属性" },
  { pattern: /attributeName\s*=\s*["']?\s*on[a-z]+/i, reason: "不允许动态设置事件处理器属性" },
  { pattern: /j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:/i, reason: "不允许使用 javascript: URI" },
  { pattern: /d\s*a\s*t\s*a\s*:/i, reason: "不允许使用 data: URI" },
  { pattern: /(?:xlink:)?href\s*=\s*["']?\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i, reason: "不允许使用外部链接" },
  { pattern: /url\(\s*["']?\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i, reason: "不允许引用外部资源" },
  { pattern: /@import\b/i, reason: "不允许引用外部样式表" },
  { pattern: /<!DOCTYPE\b|<!ENTITY\b/i, reason: "不允许使用 DOCTYPE 或实体声明" },
  { pattern: /<\?xml-stylesheet\b/i, reason: "不允许引用外部样式表" },
]

function decodeSvgInspectionEntities(markup: string) {
  return markup
    .replace(/&#0*58;/gi, ":")
    .replace(/&#x0*3a;/gi, ":")
    .replace(/&colon;/gi, ":")
    .replace(/&#0*(?:9|10|32);|&#x0*(?:9|a|20);/gi, " ")
    .replace(/&(?:Tab|NewLine);/gi, " ")
}

export function findDisallowedSvgReason(markup: string): string | null {
  const decoded = decodeSvgInspectionEntities(markup)
  return DISALLOWED_SVG_PATTERNS.find(({ pattern }) => pattern.test(decoded))?.reason ?? null
}

export function isSafeSvgUploadMarkup(markup: string): boolean {
  return findDisallowedSvgReason(markup) === null
}

export function assertSafeSvgUploadMarkup(markup: string): void {
  const reason = findDisallowedSvgReason(markup)
  if (reason) {
    throw new Error(`SVG 上传内容不安全：${reason}`)
  }
}

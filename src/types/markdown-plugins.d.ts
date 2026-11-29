declare module "markdown-it-abbr" {
  import type MarkdownIt from "markdown-it"

  const plugin: (md: MarkdownIt) => void
  export default plugin
}

declare module "markdown-it-container" {
  import type MarkdownIt from "markdown-it"

  interface ContainerToken {
    info: string
    nesting: number
  }

  interface ContainerOptions {
    validate?: (params: string) => boolean
    render?: (tokens: ContainerToken[], index: number, options: unknown, env: unknown, self: unknown) => string
  }

  const plugin: (md: MarkdownIt, type: string, options?: ContainerOptions) => void
  export default plugin
}

declare module "markdown-it-deflist" {
  import type MarkdownIt from "markdown-it"

  const plugin: (md: MarkdownIt) => void
  export default plugin
}

declare module "markdown-it-footnote" {
  import type MarkdownIt from "markdown-it"

  const plugin: (md: MarkdownIt) => void
  export default plugin
}

declare module "markdown-it-ins" {
  import type MarkdownIt from "markdown-it"

  const plugin: (md: MarkdownIt) => void
  export default plugin
}

declare module "markdown-it-mark" {
  import type MarkdownIt from "markdown-it"

  const plugin: (md: MarkdownIt) => void
  export default plugin
}

declare module "markdown-it-sub" {
  import type MarkdownIt from "markdown-it"

  const plugin: (md: MarkdownIt) => void
  export default plugin
}

declare module "markdown-it-sup" {
  import type MarkdownIt from "markdown-it"

  const plugin: (md: MarkdownIt) => void
  export default plugin
}

declare module "markdown-it-task-lists" {
  import type MarkdownIt from "markdown-it"

  interface TaskListsOptions {
    enabled?: boolean
    label?: boolean
    labelAfter?: boolean
  }

  const plugin: (md: MarkdownIt, options?: TaskListsOptions) => void
  export default plugin
}

declare module "@traptitech/markdown-it-katex" {
  import type MarkdownIt from "markdown-it"

  interface KatexOptions {
    throwOnError?: boolean
    strict?: string | boolean
    [key: string]: unknown
  }

  const plugin: (md: MarkdownIt, options?: KatexOptions) => void
  export default plugin
}

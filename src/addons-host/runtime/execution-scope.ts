import "server-only"

import { AsyncLocalStorage } from "node:async_hooks"
import http from "node:http"
import https from "node:https"

import type { LoadedAddonRuntime } from "@/addons-host/types"
import {
  ADDON_RUNTIME_LOG_DEDUPE_WINDOW_MS,
  createAddonLifecycleLog,
} from "@/db/addon-registry-queries"
import { addonHasPermission } from "@/addons-host/runtime/permissions"

interface AddonExecutionScopeState {
  addon: LoadedAddonRuntime
  action: string
  permissions: ReadonlySet<string>
  requestOrigin: string | null
}

const addonExecutionScopeStorage = new AsyncLocalStorage<AddonExecutionScopeState>()
const originalFetch = globalThis.fetch.bind(globalThis)
let addonFetchGuardInstalled = false
let addonNativeHttpGuardInstalled = false

function normalizeRequestOrigin(request?: Request) {
  if (!request) {
    return null
  }

  try {
    return new URL(request.url).origin
  } catch {
    return null
  }
}

function resolveFetchUrl(input: RequestInfo | URL) {
  if (input instanceof URL) {
    return input
  }

  if (typeof input === "string") {
    try {
      return new URL(input)
    } catch {
      return null
    }
  }

  if ("url" in input && typeof input.url === "string") {
    try {
      return new URL(input.url)
    } catch {
      return null
    }
  }

  return null
}

function isRelativeRequest(input: RequestInfo | URL) {
  return typeof input === "string" && !/^[a-z][a-z0-9+.-]*:/i.test(input)
}

function shouldAllowNetworkUrl(scope: AddonExecutionScopeState, url: URL | null) {
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
    return false
  }

  if (scope.requestOrigin && url.origin === scope.requestOrigin) {
    return true
  }

  return addonHasPermission(scope.permissions, "network:external")
}

function shouldAllowNetworkRequest(
  scope: AddonExecutionScopeState,
  input: RequestInfo | URL,
) {
  if (isRelativeRequest(input)) {
    return true
  }

  const resolvedUrl = resolveFetchUrl(input)
  if (!resolvedUrl) {
    return true
  }

  if (
    resolvedUrl.protocol !== "http:"
    && resolvedUrl.protocol !== "https:"
  ) {
    return true
  }

  return shouldAllowNetworkUrl(scope, resolvedUrl)
}

function resolveNodeRequestTarget(input: unknown, defaultProtocol: "http:" | "https:") {
  try {
    if (input instanceof URL) {
      return input
    }

    if (typeof input === "string") {
      return new URL(input)
    }

    if (input && typeof input === "object") {
      const options = input as { hostname?: string; host?: string; port?: string | number; protocol?: string }
      const host = options.hostname ?? options.host
      if (!host) {
        return null
      }

      const port = options.port ? `:${options.port}` : ""
      const protocol = options.protocol ?? defaultProtocol
      return new URL(`${protocol}//${host}${port}`)
    }
  } catch {
    return null
  }

  return null
}

function logNetworkDenied(scope: AddonExecutionScopeState, url: URL | null, transport: string) {
  const addonId = scope.addon.manifest.id
  return createAddonLifecycleLog({
    addonId,
    action: "NETWORK_DENIED",
    status: "FAILED",
    message: `addon "${addonId}" is not allowed to access external network resources`,
    dedupeWindowMs: ADDON_RUNTIME_LOG_DEDUPE_WINDOW_MS,
    metadataJson: {
      action: scope.action,
      url: url?.toString() ?? null,
      transport,
    },
  })
}

export function installAddonFetchGuard() {
  if (addonFetchGuardInstalled) {
    return
  }

  addonFetchGuardInstalled = true

  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    const scope = addonExecutionScopeStorage.getStore()

    if (
      scope
      && !shouldAllowNetworkRequest(scope, input)
    ) {
      await logNetworkDenied(scope, resolveFetchUrl(input), "fetch")
      throw new Error(
        `addon "${scope.addon.manifest.id}" is not allowed to access external network resources`,
      )
    }

    return originalFetch(input, init)
  }) as typeof globalThis.fetch
}

function installAddonNativeHttpGuard() {
  if (addonNativeHttpGuardInstalled) {
    return
  }

  addonNativeHttpGuardInstalled = true
  const originalHttpRequest = http.request.bind(http)
  const originalHttpsRequest = https.request.bind(https)

  Object.assign(http, {
    request: ((...args: Parameters<typeof http.request>) => {
      const scope = addonExecutionScopeStorage.getStore()
      const target = resolveNodeRequestTarget(args[0], "http:")

      if (scope && !shouldAllowNetworkUrl(scope, target)) {
        void logNetworkDenied(scope, target, "node:http")
        throw new Error(
          `addon "${scope.addon.manifest.id}" is not allowed to access external network resources`,
        )
      }

      return originalHttpRequest(...args)
    }) as typeof http.request,
  })

  Object.assign(https, {
    request: ((...args: Parameters<typeof https.request>) => {
      const scope = addonExecutionScopeStorage.getStore()
      const target = resolveNodeRequestTarget(args[0], "https:")

      if (scope && !shouldAllowNetworkUrl(scope, target)) {
        void logNetworkDenied(scope, target, "node:https")
        throw new Error(
          `addon "${scope.addon.manifest.id}" is not allowed to access external network resources`,
        )
      }

      return originalHttpsRequest(...args)
    }) as typeof https.request,
  })
}

export function runWithAddonExecutionScope<T>(
  addon: LoadedAddonRuntime,
  input: {
    action: string
    request?: Request
  },
  task: () => Promise<T>,
) {
  installAddonFetchGuard()
  installAddonNativeHttpGuard()

  return addonExecutionScopeStorage.run({
    addon,
    action: input.action,
    permissions: addon.permissionSet,
    requestOrigin: normalizeRequestOrigin(input.request),
  }, task)
}

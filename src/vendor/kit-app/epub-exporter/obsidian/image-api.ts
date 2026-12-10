// vendored from obsidian-kit@0.142.0, src/apps/epub-exporter/obsidian/image-api.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { type ImageApi, SUPPORTED_IMAGE_API_VERSION } from "../core/image-api";
import { readPluginApi } from "../../../kit-obsidian/plugin-api";

const PLUGIN_ID = "local-image-generator";

/** Shape, not just presence: the version number is a claim the object makes about itself, and a half-initialised one makes it just as loudly. */
function isImageApi(x: unknown): x is ImageApi {
  const api = x as Partial<ImageApi> | null | undefined;
  if (!api || api.apiVersion !== SUPPORTED_IMAGE_API_VERSION) return false;
  return typeof api.status === "function" && typeof api.generate === "function";
}

/**
 * Reads local-image-generator's own provider API (v1, `status`/`generate`/`recheck`) out of the plugin registry (`readPluginApi`: read on EVERY use,
 * since the neighbouring plugin can be enabled or disabled while Obsidian runs, and a missing link yields null instead of throwing in the middle of a user's export).
 * The kit contract `pure/image-gen-provider` (one method, prompt to a vault path) is a different face of the same object and carries neither readiness nor sizes nor progress.
 *
 * `recheck()` is deliberately NOT required: it arrived in LIG 0.10.0 as an
 * additive change, so a 0.7.0 installation reports the same `apiVersion` and
 * generates perfectly well. Callers that want it test for it themselves.
 */
export function readImageApi(app: unknown): ImageApi | null {
  return readPluginApi(app, PLUGIN_ID, isImageApi);
}

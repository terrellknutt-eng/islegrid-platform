// Versioned postMessage & embed security protocol shared by the SDK,
// <islegrid-venue-map> web component, and optional iframe embed.
// Framework-independent: zero DOM/React/MapLibre dependencies.

import {
  MAP_LAYER_KEYS,
  type MapLayerKey,
  type MapTheme,
  type ThemeName,
} from './mapping';
import type {
  VenueInfoPoint,
  VenuePluginError,
  VenuePluginStatus,
  VenueViewerMode,
} from './venue-3d';

export const ISLEGRID_EMBED_PROTOCOL_VERSION = 'islegrid.embed.v1' as const;

export const FORBIDDEN_URL_SECRET_PARAMS = [
  'api_key',
  'apikey',
  'x-api-key',
  'x_api_key',
  'token',
  'embed_token',
  'access_token',
  'authorization',
  'secret',
] as const;

/**
 * Throws if a URL contains any secret-bearing query parameter or hash fragment.
 * API keys and embed tokens must never appear in URLs.
 */
export function assertNoUrlSecrets(rawUrl: string): void {
  if (!rawUrl) return;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, 'https://islegrid.invalid');
  } catch {
    return;
  }
  const forbidden = new Set<string>(FORBIDDEN_URL_SECRET_PARAMS);
  for (const key of parsed.searchParams.keys()) {
    if (forbidden.has(key.toLowerCase())) {
      throw new Error(
        `Forbidden secret parameter "${key}" in URL. Pass scoped embed tokens via Authorization header or validated postMessage only.`,
      );
    }
  }
  if (parsed.hash) {
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    for (const key of hashParams.keys()) {
      if (forbidden.has(key.toLowerCase())) {
        throw new Error(
          `Forbidden secret parameter "${key}" in URL hash. Never place tokens or API keys in URLs.`,
        );
      }
    }
  }
}

/** Normalize an explicit http(s) origin (scheme + host + optional port). Rejects wildcards. */
export function normalizeEmbedOrigin(
  raw: string | null | undefined,
): string | null {
  if (!raw || raw.trim() === '*' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

/** Validate a postMessage event origin against an explicit allowlist (never '*'). */
export function isAllowedEmbedOrigin(
  origin: string,
  allowlist: readonly string[],
): boolean {
  const normalized = normalizeEmbedOrigin(origin);
  if (!normalized || allowlist.length === 0) return false;
  return allowlist.some(
    (allowed) => normalizeEmbedOrigin(allowed) === normalized,
  );
}

export interface EmbedConfigurePayload {
  venueId?: string;
  eventId?: string;
  layoutVersion?: string;
  theme?: ThemeName | Partial<MapTheme>;
  height?: number | string;
  language?: string;
  permittedLayers?: readonly MapLayerKey[];
  mode?: VenueViewerMode;
}

export type HostToEmbedMessage =
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:configure';
      payload: EmbedConfigurePayload;
    }
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:set-token';
      payload: { token: string };
    }
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:revoke-token';
      payload?: Record<string, never>;
    };

export type EmbedToHostMessage =
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:ready';
      payload: { venueId?: string; mode: VenueViewerMode };
    }
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:status';
      payload: { status: VenuePluginStatus };
    }
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:mode';
      payload: { mode: VenueViewerMode };
    }
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:select';
      payload: { feature: VenueInfoPoint | null };
    }
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:resize';
      payload: { height: number };
    }
  | {
      protocol: typeof ISLEGRID_EMBED_PROTOCOL_VERSION;
      type: 'islegrid:error';
      payload: VenuePluginError;
    };

export type EmbedProtocolMessage = HostToEmbedMessage | EmbedToHostMessage;

const VALID_MODES = new Set<string>(['2d', '3d', 'map']);
const VALID_STATUSES = new Set<string>([
  'loading',
  'ready',
  'unavailable',
  'restricted',
  'error',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Strictly validates an incoming postMessage payload against `islegrid.embed.v1`.
 * Returns `null` for any unknown, malformed, or out-of-schema message.
 */
export function parseEmbedMessage(data: unknown): EmbedProtocolMessage | null {
  if (!isRecord(data)) return null;
  if (data.protocol !== ISLEGRID_EMBED_PROTOCOL_VERSION) return null;
  const { type, payload } = data;
  if (typeof type !== 'string') return null;

  switch (type) {
    case 'islegrid:configure': {
      if (!isRecord(payload)) return null;
      const clean: EmbedConfigurePayload = {};
      if (typeof payload.venueId === 'string') clean.venueId = payload.venueId;
      if (typeof payload.eventId === 'string') clean.eventId = payload.eventId;
      if (typeof payload.layoutVersion === 'string') {
        clean.layoutVersion = payload.layoutVersion;
      }
      if (typeof payload.language === 'string')
        clean.language = payload.language;
      if (
        typeof payload.height === 'number' ||
        typeof payload.height === 'string'
      ) {
        clean.height = payload.height;
      }
      if (typeof payload.mode === 'string' && VALID_MODES.has(payload.mode)) {
        clean.mode = payload.mode as VenueViewerMode;
      }
      if (typeof payload.theme === 'string' || isRecord(payload.theme)) {
        clean.theme = payload.theme as ThemeName | Partial<MapTheme>;
      }
      if (Array.isArray(payload.permittedLayers)) {
        clean.permittedLayers = payload.permittedLayers.filter(
          (l): l is MapLayerKey =>
            typeof l === 'string' &&
            (MAP_LAYER_KEYS as readonly string[]).includes(l),
        );
      }
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: clean,
      };
    }
    case 'islegrid:set-token': {
      if (!isRecord(payload) || typeof payload.token !== 'string') return null;
      const trimmed = payload.token.trim();
      if (!trimmed || trimmed.length > 4096) return null;
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: { token: trimmed },
      };
    }
    case 'islegrid:revoke-token':
      return { protocol: ISLEGRID_EMBED_PROTOCOL_VERSION, type };
    case 'islegrid:ready': {
      if (!isRecord(payload) || typeof payload.mode !== 'string') return null;
      if (!VALID_MODES.has(payload.mode)) return null;
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: {
          venueId:
            typeof payload.venueId === 'string' ? payload.venueId : undefined,
          mode: payload.mode as VenueViewerMode,
        },
      };
    }
    case 'islegrid:status': {
      if (!isRecord(payload) || typeof payload.status !== 'string') return null;
      if (!VALID_STATUSES.has(payload.status)) return null;
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: { status: payload.status as VenuePluginStatus },
      };
    }
    case 'islegrid:mode': {
      if (!isRecord(payload) || typeof payload.mode !== 'string') return null;
      if (!VALID_MODES.has(payload.mode)) return null;
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: { mode: payload.mode as VenueViewerMode },
      };
    }
    case 'islegrid:select': {
      if (!isRecord(payload) || !('feature' in payload)) return null;
      const f = payload.feature;
      if (f !== null && (!isRecord(f) || typeof f.id !== 'string')) return null;
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: { feature: f as VenueInfoPoint | null },
      };
    }
    case 'islegrid:resize': {
      if (
        !isRecord(payload) ||
        typeof payload.height !== 'number' ||
        !Number.isFinite(payload.height) ||
        payload.height < 120 ||
        payload.height > 4000
      ) {
        return null;
      }
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: { height: Math.round(payload.height) },
      };
    }
    case 'islegrid:error': {
      if (
        !isRecord(payload) ||
        typeof payload.code !== 'string' ||
        typeof payload.message !== 'string'
      ) {
        return null;
      }
      return {
        protocol: ISLEGRID_EMBED_PROTOCOL_VERSION,
        type,
        payload: { code: payload.code, message: payload.message },
      };
    }
    default:
      return null;
  }
}

export interface EmbedTokenRequest {
  allowedOrigins: readonly string[];
  scopes?: readonly string[];
  allowedVenueIds?: readonly string[];
  allowedEventIds?: readonly string[];
  allowedLayers?: readonly MapLayerKey[];
  ttlSeconds?: number;
}

export interface EmbedTokenResponse {
  token: string;
  token_type: 'Bearer';
  jti: string;
  tenant_id: string;
  expires_in: number;
  expires_at: number;
  scopes: string[];
  allowed_origins: string[];
  allowed_venue_ids?: string[] | null;
  allowed_event_ids?: string[] | null;
  allowed_layers?: string[] | null;
}

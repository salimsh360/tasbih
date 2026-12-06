/**
 * Moving the ledger between devices without any account: a backup file, or a
 * text code to copy and paste. Importing always MERGES (never replaces), so
 * importing the same file twice changes nothing.
 */
import { sanitizeLedger, type Ledger } from '../core/ledger';

export const FILE_FORMAT = 1;

export interface ExportFile {
  app: 'tasbih';
  format: number;
  exportedAt: string;
  ledger: Ledger;
}

export function toExportFile(ledger: Ledger, at: number): string {
  const file: ExportFile = { app: 'tasbih', format: FILE_FORMAT, exportedAt: new Date(at).toISOString(), ledger };
  return JSON.stringify(file);
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** "TASBIH1." + gzip + base64url when the browser can compress, else "TASBIH0." + base64url. */
export async function encodeCode(ledger: Ledger): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(ledger));
  if (typeof CompressionStream === 'function') {
    try {
      return `TASBIH1.${toBase64Url(await pipe(raw, new CompressionStream('gzip')))}`;
    } catch {
      /* fall through */
    }
  }
  return `TASBIH0.${toBase64Url(raw)}`;
}

/** Accepts a code, an exported file, or a bare ledger. Returns null if nothing valid is found. */
export async function decodeAny(text: string): Promise<Ledger | null> {
  const trimmed = text.trim().replace(/\s+/g, '');
  try {
    if (trimmed.startsWith('TASBIH1.') || trimmed.startsWith('TASBIH0.')) {
      let bytes = fromBase64Url(trimmed.slice(8));
      if (trimmed.startsWith('TASBIH1.')) {
        if (typeof DecompressionStream !== 'function') return null;
        bytes = await pipe(bytes, new DecompressionStream('gzip'));
      }
      return sanitizeLedger(JSON.parse(new TextDecoder().decode(bytes)));
    }
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && (parsed as { app?: unknown }).app === 'tasbih') {
      return sanitizeLedger((parsed as { ledger?: unknown }).ledger);
    }
    return sanitizeLedger(parsed);
  } catch {
    return null;
  }
}

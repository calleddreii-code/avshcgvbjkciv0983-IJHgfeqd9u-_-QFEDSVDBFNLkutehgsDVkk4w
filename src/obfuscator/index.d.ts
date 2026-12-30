import type { AssetMap, MagicOffsets, PipelineResult } from "./types";

export const FIXED_WATERMARK: string;
export const SAMPLES: Record<string, string>;
export const PROTECTED_LAYERS: Array<{ name: string; detail: string }>;

export const Pack: {
  lzEncode(data: Uint8Array | string): Uint8Array;
  lzDecode(data: Uint8Array | string, maxOut?: number): Uint8Array;
  a85Encode(data: Uint8Array | string): string;
  a85Decode(str: string): Uint8Array;
  makeBlob(data: Uint8Array | string): string;
  unmakeBlob(blob: string): Uint8Array;
};

export const BC: {
  parse(data: Uint8Array | string): unknown;
  disassemble(parsed: unknown): string;
};

export function buildDefaultAssets(): AssetMap;
export function exportAssetsAsJsModule(assets: AssetMap): string;
export function bytesToHex(bytes: Uint8Array, sep?: string): string;
export function hexToBytes(hex: string): Uint8Array;
export function latin1ToBytes(str: string): Uint8Array;
export function bytesToLatin1(bytes: Uint8Array): string;
export function extractCfsBlobs(source: string): string[];
export function formatHeaderWatermark(raw: string): string;
export function stripLeadingLuaComments(source: string): string;
export function sha256Hex(input: string | Uint8Array): string;

export function generateRandomSeed(): number;

export function runProtectedPipeline(params: {
  inputSource: string;
  inputType?: "source" | "bytecode";
  compilerMode?: "auto" | "bytecode" | "sourcebox";
  seed?: number;
  uploadedBc?: Uint8Array | null;
  assets: AssetMap;
}): PipelineResult;

export function verifyBuildRoundtrip(params: {
  assets: AssetMap;
  lastOutput?: string;
  lastContainer?: Uint8Array | null;
  lastMagic?: MagicOffsets;
  lastVmSource?: string;
  lastVmHash?: string;
  lastCrossHash?: string;
  lastMarker?: string;
  lastHashSeeds?: { seed1: number; seed2: number; seed3: number; seed4: number };
  lastOpcodeMap?: Record<number, number>;
}): { ok: boolean; summary: string };

export function inspectContainerBytes(containerBytes: Uint8Array, magic: MagicOffsets): string;

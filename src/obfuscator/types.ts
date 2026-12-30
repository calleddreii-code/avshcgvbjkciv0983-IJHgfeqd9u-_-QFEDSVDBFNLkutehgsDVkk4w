export interface MagicOffsets {
  const: number;
  proto: number;
  instr: number;
}

export interface PipelineStage {
  title: string;
  sub: string;
  content: string;
}

export interface PipelineLog {
  level: "ok" | "warn" | "info" | "err";
  tag: string;
  msg: string;
}

export interface PipelineResult {
  output: string;
  stages: PipelineStage[];
  logs: PipelineLog[];
  containerBytes: Uint8Array;
  magic: MagicOffsets;
  seed?: number;
  manifest?: {
    version: number;
    buildId: string;
    encodedVmLength: number;
    encodedContainerLength: number;
    maxOutVm: number;
    maxOutContainer: number;
    maxOpsVm: number;
    maxOpsContainer: number;
    sha256Blob1: string;
    sha256Blob2: string;
    sha256Manifest: string;
    sha256Vm: string;
    sha256Container: string;
  };
  opcodeMap?: Record<number, number>;
  opcodeCount?: number;
  bcHash: string;
  vmHash: string;
  crossHash?: string;
  marker?: string;
  hashSeeds?: { seed1: number; seed2: number; seed3: number; seed4: number };
  watermark?: string;
  vmSource: string;
  inputLength: number;
  vmLength: number;
}

export type AssetMap = Record<string, string | Uint8Array>;

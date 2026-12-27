export type EngineStatus = "passed" | "warning" | "failed" | "error";
export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";

export interface Finding {
  severity: Severity;
  category: string;
  title: string;
  description: string;
  suggestion?: string;
}

export interface EngineInput {
  siteId: string;
  runId: string;
  config: { url: string };
}

export interface EngineResult {
  engine: "health";
  status: EngineStatus;
  score?: number;
  findings: Finding[];
  durationMs: number;
}

export interface Engine {
  name: "health";
  run(input: EngineInput): Promise<EngineResult>;
}

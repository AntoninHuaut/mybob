export const FORBIDDEN_LAYER_EDGES: Set<string>;
export const KNOWN_LAYER_EXCEPTIONS: string[];
export const KNOWN_CYCLE_EDGES: string[];

export function extractRuntimeImports(source: string): string[];
export function buildRuntimeImportGraph(directory: string): Promise<Map<string, string[]>>;
export function findStronglyConnectedComponents(graph: Map<string, string[]>): string[][];

export interface ArchitectureCheckOptions {
  forbiddenLayerEdges?: Set<string>;
  knownLayerExceptions?: string[];
  knownCycleEdges?: string[];
}

export interface ArchitectureCheckSummary {
  fileCount: number;
  layerViolations: string[];
  cycleEdges: string[];
  components: string[][];
}

export function verifyArchitecture(
  directory?: string,
  options?: ArchitectureCheckOptions,
): Promise<ArchitectureCheckSummary>;

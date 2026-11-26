import type { GitRef } from "../../../packages/theme-sdk/src/index.js";
import type { OperationSummary, Value } from "./spec.js";
export interface ApiData {
  title: string;
  description: string;
  version: string;
  openapi: string;
  basePath: string;
  repositoryId: string;
  commit: string;
  refs: GitRef[];
  ref: GitRef;
  specPath: string;
  rawUrl: string;
  operations: OperationSummary[];
  schemaCount: number;
  source?: Value;
  notFound?: boolean;
  selected: OperationSummary & {
    descriptionHtml: string;
    parameters: Value[];
    requestBody?: Value;
    responses: Array<{
      code: string;
      description: string;
      example: any;
      properties: Value[];
    }>;
    security: Value[];
    servers: string[];
    externalUrl?: string;
  };
}

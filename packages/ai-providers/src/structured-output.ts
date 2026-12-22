import Value from "typebox/value";
import type { Static, TSchema } from "typebox";

import type { GenerationResult } from "./types.js";

export type StructuredOutputErrorCode =
  "CANCELLED" | "OUTPUT_TOO_LARGE" | "RETRY_EXHAUSTED";

export interface StructuredOutputIssue {
  path: string;
  code: string;
  message: string;
}

export class StructuredOutputError extends Error {
  readonly code: StructuredOutputErrorCode;
  readonly schemaVersion: string;
  readonly attempts: number;
  readonly issues: readonly StructuredOutputIssue[];

  constructor(options: {
    code: StructuredOutputErrorCode;
    schemaVersion: string;
    attempts: number;
    issues?: readonly StructuredOutputIssue[];
  }) {
    super(
      options.code === "CANCELLED"
        ? "Structured output generation was cancelled."
        : options.code === "OUTPUT_TOO_LARGE"
          ? "The model output exceeded the configured size limit."
          : "The model output did not satisfy the requested schema within the attempt limit.",
    );
    this.name = "StructuredOutputError";
    this.code = options.code;
    this.schemaVersion = options.schemaVersion;
    this.attempts = options.attempts;
    this.issues = options.issues ?? [];
  }
}

export interface StructuredOutputGenerationContext {
  attempt: number;
  maxAttempts: number;
  previousOutput?: string;
  previousIssues?: readonly StructuredOutputIssue[];
  signal?: AbortSignal;
}

export interface StructuredOutputAttemptMetadata {
  requestId: string;
  providerId: string;
  modelId: string;
  completedAt: string;
  usage?: GenerationResult["usage"];
}

export interface StructuredOutputResult<TSchemaType extends TSchema> {
  value: Static<TSchemaType>;
  schemaVersion: string;
  attemptCount: number;
  generations: readonly StructuredOutputAttemptMetadata[];
}

export interface StructuredOutputOptions<TSchemaType extends TSchema> {
  schema: TSchemaType;
  schemaVersion: string;
  generate: (
    context: StructuredOutputGenerationContext,
  ) => Promise<GenerationResult>;
  maxAttempts?: number;
  maxOutputCharacters?: number;
  signal?: AbortSignal;
}

const DEFAULT_MAX_ATTEMPTS = 2;
const MAX_ALLOWED_ATTEMPTS = 3;
const DEFAULT_MAX_OUTPUT_CHARACTERS = 200_000;
const MAX_ALLOWED_OUTPUT_CHARACTERS = 2_000_000;
const MAX_VALIDATION_ISSUES = 50;

function validateOptions<TSchemaType extends TSchema>(
  options: StructuredOutputOptions<TSchemaType>,
): { maxAttempts: number; maxOutputCharacters: number } {
  if (
    typeof options.schemaVersion !== "string" ||
    options.schemaVersion.trim().length === 0 ||
    options.schemaVersion.length > 64 ||
    options.schemaVersion !== options.schemaVersion.trim()
  ) {
    throw new Error("schemaVersion must contain 1-64 non-padded characters.");
  }

  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  if (
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1 ||
    maxAttempts > MAX_ALLOWED_ATTEMPTS
  ) {
    throw new Error(
      `maxAttempts must be an integer between 1 and ${MAX_ALLOWED_ATTEMPTS}.`,
    );
  }

  const maxOutputCharacters =
    options.maxOutputCharacters ?? DEFAULT_MAX_OUTPUT_CHARACTERS;
  if (
    !Number.isInteger(maxOutputCharacters) ||
    maxOutputCharacters < 1 ||
    maxOutputCharacters > MAX_ALLOWED_OUTPUT_CHARACTERS
  ) {
    throw new Error(
      `maxOutputCharacters must be an integer between 1 and ${MAX_ALLOWED_OUTPUT_CHARACTERS}.`,
    );
  }

  return { maxAttempts, maxOutputCharacters };
}

function toValidationIssues(
  schema: TSchema,
  value: unknown,
): StructuredOutputIssue[] {
  const errors = Value.Errors(schema, value) as unknown as Array<{
    keyword?: unknown;
    instancePath?: unknown;
    params?: unknown;
    message?: unknown;
  }>;
  const issues: StructuredOutputIssue[] = [];

  const appendPath = (basePath: string, property: string): string => {
    const base = basePath === "/" ? "" : basePath;
    const escaped = property.split("~").join("~0").split("/").join("~1");
    return `${base}/${escaped}`;
  };

  for (const error of errors) {
    if (issues.length >= MAX_VALIDATION_ISSUES) break;

    const keyword =
      typeof error.keyword === "string"
        ? error.keyword
        : "SCHEMA_VALIDATION_FAILED";
    const instancePath =
      typeof error.instancePath === "string" && error.instancePath
        ? error.instancePath
        : "/";
    const params =
      typeof error.params === "object" && error.params !== null
        ? (error.params as Record<string, unknown>)
        : {};
    const message =
      typeof error.message === "string"
        ? error.message
        : "The model response does not satisfy the requested schema.";

    if (keyword === "required" && Array.isArray(params["requiredProperties"])) {
      for (const property of params["requiredProperties"] as unknown[]) {
        if (issues.length >= MAX_VALIDATION_ISSUES) break;

        if (typeof property === "string") {
          issues.push({
            path: appendPath(instancePath, property),
            code: keyword,
            message,
          });
        }
      }
      continue;
    }

    if (keyword === "additionalProperties") {
      // TypeBox 1.x reports all unexpected keys as params.additionalProperties;
      // Ajv-compatible producers may report one key as params.additionalProperty.
      const unexpectedProperties = Array.isArray(params["additionalProperties"])
        ? params["additionalProperties"].filter(
            (property): property is string => typeof property === "string",
          )
        : typeof params["additionalProperty"] === "string"
          ? [params["additionalProperty"]]
          : [];

      if (unexpectedProperties.length > 0) {
        for (const property of unexpectedProperties) {
          if (issues.length >= MAX_VALIDATION_ISSUES) break;
          issues.push({
            path: appendPath(instancePath, property),
            code: keyword,
            message,
          });
        }
        continue;
      }
    }

    issues.push({ path: instancePath, code: keyword, message });

    if (issues.length >= MAX_VALIDATION_ISSUES) break;
  }

  return issues.slice(0, MAX_VALIDATION_ISSUES);
}

/**
 * Parse and validate a model response without coercing values or retaining raw
 * model text in the returned result or thrown validation errors.
 *
 * The caller controls provider invocation and any repair prompt. On a failed
 * validation, the next attempt receives the previous response and machine-
 * readable issues in memory only. Provider/network errors are propagated and
 * are not retried here.
 */
export async function generateStructuredOutput<TSchemaType extends TSchema>(
  options: StructuredOutputOptions<TSchemaType>,
): Promise<StructuredOutputResult<TSchemaType>> {
  const { maxAttempts, maxOutputCharacters } = validateOptions(options);
  const generations: StructuredOutputAttemptMetadata[] = [];
  let previousOutput: string | undefined;
  let previousIssues: StructuredOutputIssue[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) {
      throw new StructuredOutputError({
        code: "CANCELLED",
        schemaVersion: options.schemaVersion,
        attempts: generations.length,
      });
    }

    let generated: GenerationResult;
    try {
      generated = await options.generate({
        attempt,
        maxAttempts,
        ...(previousOutput !== undefined ? { previousOutput } : {}),
        ...(previousIssues.length > 0 ? { previousIssues } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      });
    } catch (error) {
      // Providers normally reject an in-flight request when its AbortSignal fires.
      // Normalize that path too, while preserving genuine provider failures.
      if (options.signal?.aborted) {
        throw new StructuredOutputError({
          code: "CANCELLED",
          schemaVersion: options.schemaVersion,
          attempts: attempt,
        });
      }
      throw error;
    }

    if (options.signal?.aborted) {
      throw new StructuredOutputError({
        code: "CANCELLED",
        schemaVersion: options.schemaVersion,
        attempts: attempt,
      });
    }

    generations.push({
      requestId: generated.requestId,
      providerId: generated.providerId,
      modelId: generated.modelId,
      completedAt: generated.completedAt,
      ...(generated.usage ? { usage: generated.usage } : {}),
    });

    if (generated.text.length > maxOutputCharacters) {
      throw new StructuredOutputError({
        code: "OUTPUT_TOO_LARGE",
        schemaVersion: options.schemaVersion,
        attempts: generations.length,
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(generated.text);
    } catch {
      previousOutput = generated.text;
      previousIssues = [
        {
          path: "/",
          code: "INVALID_JSON",
          message: "The model response is not valid JSON.",
        },
      ];
      continue;
    }

    if (!Value.Check(options.schema, parsed)) {
      previousOutput = generated.text;
      previousIssues = toValidationIssues(options.schema, parsed);
      if (previousIssues.length === 0) {
        previousIssues = [
          {
            path: "/",
            code: "SCHEMA_VALIDATION_FAILED",
            message:
              "The model response does not satisfy the requested schema.",
          },
        ];
      }
      continue;
    }

    return {
      value: parsed as Static<TSchemaType>,
      schemaVersion: options.schemaVersion,
      attemptCount: generations.length,
      generations,
    };
  }

  throw new StructuredOutputError({
    code: "RETRY_EXHAUSTED",
    schemaVersion: options.schemaVersion,
    attempts: generations.length,
    issues: previousIssues,
  });
}

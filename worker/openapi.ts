const properties = {
  id: { type: "string" },
  token: { type: "string" },
  filename: { type: "string" },
  contentType: { type: "string" },
  size: { type: "integer", minimum: 1, maximum: 10485760 },
  createdAt: { type: "string", format: "date-time" },
  expiresAt: { type: "string", format: "date-time" },
  description: { type: "string" },
  previewKind: {
    type: "string",
    enum: [
      "image",
      "audio",
      "video",
      "text",
      "code",
      "document",
      "archive",
      "binary",
    ],
  },
  previewUrl: { type: "string", format: "uri" },
  rawUrl: { type: "string", format: "uri" },
  markdown: { type: "string" },
  aiPrompt: { type: "string" },
  aiPrompts: {
    type: "object",
    properties: {
      inspect: { type: "string" },
      debug: { type: "string" },
      review: { type: "string" },
    },
  },
};
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: unknown, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const err = (description: string) => json(ref("Error"), description);
const token = {
  name: "token",
  in: "path",
  required: true,
  schema: { type: "string" },
  description: "Authenticated share token, not the file ID.",
};
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Posthook API",
    version: "1.0.0",
    description:
      "Anonymous binary uploads up to 10 MiB. Raw links redirect to private R2 S3 presigned GET URLs. Recipient tools must follow redirects and support the file format. All timestamps are UTC ISO 8601. No API keys or rate limits.",
  },
  servers: [{ url: "https://posthook.dev" }],
  components: {
    securitySchemes: {
      DeletionCapability: {
        type: "http",
        scheme: "bearer",
        description: "Private deleteCapability returned only at upload.",
      },
    },
    schemas: {
      Share: { type: "object", required: Object.keys(properties), properties },
      UploadResult: {
        type: "object",
        required: [...Object.keys(properties), "deleteCapability"],
        properties: {
          ...properties,
          deleteCapability: {
            type: "string",
            description:
              "Private deletion capability; never include in public links.",
          },
        },
      },
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
            },
          },
        },
      },
    },
  },
  paths: {
    "/api/upload": {
      post: {
        operationId: "upload",
        parameters: [
          {
            name: "filename",
            in: "query",
            required: true,
            schema: { type: "string" },
            description:
              "Original filename; URL encode UTF-8, at most 240 bytes after normalization.",
          },
          {
            name: "ttl",
            in: "query",
            schema: {
              type: "string",
              enum: ["15m", "1h", "6h", "1d", "3d", "7d"],
              default: "1h",
            },
          },
          {
            name: "X-Posthook-Description",
            in: "header",
            schema: { type: "string" },
            description:
              "Percent-encoded description; decoded length at most 512 UTF-8 bytes.",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/octet-stream": {
              schema: {
                type: "string",
                format: "binary",
                description:
                  "Raw file bytes. Other Content-Type values are accepted but independently validated. No multipart wrapper or Base64.",
              },
            },
          },
        },
        responses: {
          "201": json(
            ref("UploadResult"),
            "File stored and cleanup registered.",
          ),
          "400": err(
            "Invalid metadata, unsupported TTL, empty or interrupted upload.",
          ),
          "413": err("File exceeds 10 MiB."),
          "503": err(
            "Storage or configuration failure. No successful share is returned.",
          ),
        },
      },
    },
    "/api/shares/{token}": {
      get: {
        operationId: "getShare",
        parameters: [token],
        responses: {
          "200": json(ref("Share"), "Validated metadata."),
          "404": err("Invalid, expired, or deleted share."),
          "503": err("Storage temporarily unavailable."),
        },
      },
      delete: {
        operationId: "deleteShare",
        parameters: [token],
        security: [{ DeletionCapability: [] }],
        responses: {
          "204": {
            description:
              "File deleted; repeated authorized deletion is idempotent while the token remains valid. Cleanup registration removal may retry asynchronously.",
          },
          "403": err("Missing or incorrect deletion capability."),
          "404": err("Invalid or expired token."),
          "503": err("File deletion failed; retry safely."),
        },
      },
    },
    "/f/{token}": {
      get: {
        operationId: "getFile",
        parameters: [
          token,
          {
            name: "download",
            in: "query",
            schema: { type: "string", enum: ["1"] },
            description: "Force attachment download.",
          },
        ],
        responses: {
          "302": {
            description:
              "Follow Location to the official R2 S3 endpoint. Signature never outlives the original share.",
            headers: {
              Location: { schema: { type: "string", format: "uri" } },
              "Cache-Control": { schema: { type: "string" } },
            },
          },
          "404": err("Share unavailable."),
          "503": err("Storage unavailable."),
        },
      },
      head: {
        operationId: "headFile",
        parameters: [token],
        responses: {
          "200": {
            description: "Validated object status; no response body.",
            headers: {
              "Content-Length": { schema: { type: "integer" } },
              "Content-Type": { schema: { type: "string" } },
              "X-Posthook-Expires-At": {
                schema: { type: "string", format: "date-time" },
              },
            },
          },
          "404": { description: "Share unavailable; no body." },
          "503": { description: "Storage unavailable; no body." },
        },
      },
    },
    "/api/health": {
      get: {
        operationId: "health",
        responses: {
          "200": json(
            {
              type: "object",
              properties: {
                status: { type: "string" },
                version: { type: "string" },
              },
            },
            "Service configured; does not check storage health.",
          ),
          "503": err("Missing configuration."),
        },
      },
    },
    "/api/openapi.json": {
      get: {
        operationId: "openapi",
        responses: {
          "200": json({ type: "object" }, "This OpenAPI specification."),
        },
      },
    },
  },
};

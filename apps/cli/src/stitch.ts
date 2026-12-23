/**
 * Minimal client for the Google Stitch MCP server (Streamable HTTP). The
 * official SDK is not used because its HTML parser pulls in packages with
 * known vulnerabilities; only two tool calls are needed here.
 */
const ENDPOINT = "https://stitch.googleapis.com/mcp";
const PROTOCOL_VERSION = "2025-06-18";
const MAX_IMAGE_BYTES = 15_000_000;
const MAX_HTML_BYTES = 5_000_000;
const DOWNLOAD_HOST = /(^|\.)(googleapis|googleusercontent|google)\.com$/;

export interface GeneratedScreen {
  projectId: string;
  remoteScreenId: string;
  image: Uint8Array;
  html: string;
}

export interface ScreenDesigner {
  generate(input: {
    title: string;
    prompt: string;
    projectId?: string;
  }): Promise<GeneratedScreen>;
}

interface RpcReply {
  id?: number;
  result?: {
    isError?: boolean;
    structuredContent?: unknown;
    content?: { type: string; text?: string }[];
  };
  error?: { message?: string };
}

interface StitchScreen {
  id?: string;
  name?: string;
  htmlCode?: { downloadUrl?: string };
  screenshot?: { downloadUrl?: string };
}

const lastSegment = (name: string | undefined) => name?.split("/").at(-1);

/** Recognises raster pictures by content, never by the declared type. */
export function imageType(bytes: Uint8Array): string | undefined {
  const head = Buffer.from(bytes.subarray(0, 12)).toString("latin1");
  if (head.startsWith("\x89PNG")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("RIFF") && head.endsWith("WEBP")) return "image/webp";
  return undefined;
}

/** Finds the reply to a request in a JSON or server-sent-events body. */
function parseReply(body: string, contentType: string, id: number): RpcReply {
  const messages = contentType.includes("text/event-stream")
    ? body
        .split(/\r?\n\r?\n/)
        .map((event) =>
          event
            .split(/\r?\n/)
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5))
            .join("\n"),
        )
        .filter((data) => data.trim())
    : [body];
  for (const message of messages) {
    const reply = JSON.parse(message) as RpcReply;
    if (reply.id === id) return reply;
  }
  throw new Error("Google Stitch did not answer the request.");
}

export function createScreenDesigner(options: {
  apiKey: string;
  fetcher?: typeof fetch;
}): ScreenDesigner {
  const fetcher = options.fetcher ?? fetch;

  async function openSession() {
    let sessionId: string | null = null;
    let nextId = 1;

    async function send(method: string, params: unknown, notification = false) {
      const id = nextId++;
      let response: Response;
      try {
        response = await fetcher(ENDPOINT, {
          method: "POST",
          redirect: "error",
          headers: {
            accept: "application/json, text/event-stream",
            "content-type": "application/json",
            "mcp-protocol-version": PROTOCOL_VERSION,
            "x-goog-api-key": options.apiKey,
            ...(sessionId ? { "mcp-session-id": sessionId } : {}),
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            method,
            params,
            ...(notification ? {} : { id }),
          }),
          signal: AbortSignal.timeout(600_000),
        });
      } catch (error) {
        throw new Error("Google Stitch could not be reached.", {
          cause: error,
        });
      }
      if (!response.ok) {
        throw new Error(
          `Google Stitch replied with HTTP ${response.status}.${
            [401, 403].includes(response.status) ? " Check STITCH_API_KEY." : ""
          }`,
        );
      }
      sessionId = response.headers.get("mcp-session-id") ?? sessionId;
      const body = await response.text();
      if (notification) return undefined;
      const reply = parseReply(
        body,
        response.headers.get("content-type") ?? "",
        id,
      );
      if (reply.error) {
        throw new Error(`Google Stitch: ${reply.error.message ?? "error"}`);
      }
      return reply.result;
    }

    await send("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: {
        name: "product-engineering-intelligence",
        version: "0.1.0",
      },
    });
    await send("notifications/initialized", {}, true);

    return async <T>(name: string, input: unknown): Promise<T> => {
      const result = await send("tools/call", { name, arguments: input });
      const text = result?.content?.find((item) => item.type === "text")?.text;
      if (result?.isError) {
        throw new Error(`Google Stitch: ${text ?? "the request failed."}`);
      }
      return (result?.structuredContent ?? JSON.parse(text ?? "{}")) as T;
    };
  }

  async function download(
    url: string | undefined,
    limit: number,
  ): Promise<Uint8Array> {
    if (!url) throw new Error("Google Stitch returned an incomplete screen.");
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || !DOWNLOAD_HOST.test(hostname)) {
      throw new Error("Google Stitch returned an unexpected download address.");
    }
    // The API key is not sent: the address is already signed.
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      throw new Error(
        `The screen download failed with HTTP ${response.status}.`,
      );
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > limit)
      throw new Error("The generated file is too large.");
    return bytes;
  }

  return {
    async generate({ title, prompt, projectId }) {
      const call = await openSession();
      const project =
        projectId ??
        lastSegment(
          (await call<{ name?: string }>("create_project", { title })).name,
        );
      if (!project) throw new Error("Google Stitch did not return a project.");
      const { outputComponents = [] } = await call<{
        outputComponents?: {
          text?: string;
          design?: { screens?: StitchScreen[] };
        }[];
      }>("generate_screen_from_text", {
        projectId: project,
        prompt,
        deviceType: "MOBILE",
      });
      const screen = outputComponents
        .flatMap((component) => component.design?.screens ?? [])
        .at(0);
      const id = screen?.id ?? lastSegment(screen?.name);
      if (!screen || !id) {
        const question = outputComponents.find((item) => item.text)?.text;
        throw new Error(
          question
            ? `Google Stitch asked instead of drawing: ${question}`
            : "Google Stitch returned no screen.",
        );
      }
      const image = await download(
        screen.screenshot?.downloadUrl,
        MAX_IMAGE_BYTES,
      );
      if (!imageType(image)) {
        throw new Error("Google Stitch did not return a picture.");
      }
      const html = await download(screen.htmlCode?.downloadUrl, MAX_HTML_BYTES);
      return {
        projectId: project,
        remoteScreenId: id,
        image,
        html: Buffer.from(html).toString("utf8"),
      };
    },
  };
}

export function createScreenDesignerFromEnvironment(
  environment: NodeJS.ProcessEnv,
): ScreenDesigner {
  const apiKey = environment["STITCH_API_KEY"]?.trim();
  if (!apiKey) throw new Error("Set STITCH_API_KEY to use Google Stitch.");
  return createScreenDesigner({ apiKey });
}

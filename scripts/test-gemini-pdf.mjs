import { readFile } from "node:fs/promises";
import { inspect } from "node:util";
import nextEnv from "@next/env";
import { google } from "@ai-sdk/google";
import { generateObject } from "ai";
import { z } from "zod";

nextEnv.loadEnvConfig(process.cwd());

const filename = process.argv[2] ?? "/mnt/user-data/demo transcript.pdf";

try {
  const data = new Uint8Array(await readFile(filename));
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is not set.");
  }

  const result = await generateObject({
    model: google("gemini-3.8-flash"),
    schema: z.object({ text: z.string() }),
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "Read this PDF and return a short line of text." },
          { type: "file", data, mediaType: "application/pdf" },
        ],
      },
    ],
    temperature: 0,
  });

  console.log(result.object.text);
} catch (error) {
  console.error("Gemini PDF smoke test failed:");
  console.error(inspect(error, { depth: 8, colors: false }));
  process.exitCode = 1;
}

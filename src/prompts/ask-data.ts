import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function registerAskDataPrompt(server: McpServer) {
  server.registerPrompt(
    "ask_data",
    {
      title: "Ask a question about the data",
      description: "Answer a business question by exploring the database step by step.",
      argsSchema: { question: z.string().describe("What you want to know") },
    },
    ({ question }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Answer this question using the database tools: ${question}\n\n` +
              "1. Call list_tables, then describe_table for relevant tables.\n" +
              "2. Write the smallest SELECT that answers it (use aggregates).\n" +
              "3. Reply with the answer, then show the SQL you used.",
          },
        },
      ],
    })
  );
}

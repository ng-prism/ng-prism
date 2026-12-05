import type { createServer } from '@ng-prism/mcp';

/** The server the tools are registered on: the one of `@ng-prism/mcp`, with its catalog tools. */
export type McpServer = ReturnType<typeof createServer>;

/** What a tool of the package answers: one text, and the structured content of a tool that shows something in the view. */
export interface ToolResult {
    [key: string]: unknown;
    content: [{ type: 'text'; text: string }];
    structuredContent?: Record<string, unknown>;
    isError?: true;
}

/** An answer of `text` that is an error: a result, not an exception, so that the model reads why. */
export function failure(text: string): ToolResult {
    return { content: [{ type: 'text', text }], isError: true };
}

export function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
